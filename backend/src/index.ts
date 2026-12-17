import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import dotenv from 'dotenv';
import path from 'path';
import authRoutes from './routes/auth.routes';
import beneficiariosRoutes from './routes/beneficiarios.routes';
import entregasRoutes from './routes/entregas.routes';
import programacionesRoutes from './routes/programaciones.routes';
import dashboardRoutes from './routes/dashboard.routes';
import cisternasRoutes from './routes/cisternas.routes';
import personalRoutes from './routes/personal.routes';
import syncRoutes from './routes/sync.routes';
import valesRoutes from './routes/vales.routes';
import sectoresRoutes from './routes/sectores.routes';
import calidadRoutes from './routes/calidad.routes';
import informesRoutes from './routes/informes.routes';
import balanceRoutes from './routes/balance.routes';
import configuracionRoutes from './routes/configuracion.routes';
import usuariosRoutes from './routes/usuarios.routes';
import presupuestoRoutes from './routes/presupuesto.routes';
import { bootstrapSuperAdmin } from './controllers/usuarios.controller';
import { bootstrapSchema } from './db/bootstrapSchema';
import { volvoConnectService } from './services/VolvoConnectService';
import { pool } from './db';
import fs from 'fs';
import sharp from 'sharp';
import { migrateExistingImagesToWebp } from './utils/migrateImagesToWebp';

dotenv.config();

const app = express();
const port = process.env.PORT || 3000;

// Configuración segura de CORS (evita wildcard '*' con credentials: true)
const defaultOrigins = [
  'https://aguatrack.com',
  'https://www.aguatrack.com',
  'http://localhost:5173',
  'http://localhost:3000',
  'http://127.0.0.1:5173',
];
const configuredOrigins = process.env.CORS_ORIGIN
  ? process.env.CORS_ORIGIN.split(',').map((o) => o.trim()).filter(Boolean)
  : defaultOrigins;

app.set('trust proxy', 1);

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: false, // Frontend SPA y mapas Leaflet servidos por Nginx
  })
);

app.use(
  cors({
    origin: (origin, callback) => {
      // Permitir apps móviles / herramientas sin Origin o orígenes en lista blanca
      if (!origin || configuredOrigins.includes('*') || configuredOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    credentials: true,
  })
);

// Rate limiting contra fuerza bruta en autenticación y abuso de API
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Demasiados intentos de autenticación. Intente nuevamente en 15 minutos.' },
});

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 600,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Límite de peticiones excedido. Intente nuevamente en unos minutos.' },
});

// HTTP Security Headers complementarios
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

app.use(express.json({ limit: '20mb' }));
app.use(express.urlencoded({ extended: true, limit: '20mb' }));

// Serve static uploads con protección anti Path-Traversal y resolución inteligente a WEBP
const uploadsDir = path.resolve(process.cwd(), 'uploads');
const ALLOWED_UPLOAD_EXT = /\.(webp|jpe?g|png|gif|pdf)$/i;

app.use('/uploads', (req, res, next) => {
  let reqCleanPath = '';
  try {
    reqCleanPath = decodeURIComponent(req.path.split('?')[0]);
  } catch {
    return res.status(400).send('Ruta inválida');
  }

  // Bloquear Path Traversal y archivos peligrosos (.html, .svg, .js, etc.)
  const diskPath = path.resolve(uploadsDir, `.${reqCleanPath.startsWith('/') ? reqCleanPath : `/${reqCleanPath}`}`);
  if (!diskPath.startsWith(uploadsDir + path.sep) && diskPath !== uploadsDir) {
    return res.status(403).send('Acceso denegado');
  }
  if (!ALLOWED_UPLOAD_EXT.test(diskPath)) {
    return res.status(403).send('Tipo de archivo no permitido');
  }

  // Si se solicita un archivo con extensión .jpg, .jpeg o .png
  if (/\.(jpe?g|png)$/i.test(reqCleanPath)) {
    const webpPath = diskPath.replace(/\.(jpe?g|png)$/i, '.webp');

    // 1. Si existe la versión .webp en disco, servirla de inmediato con cabecera correcta
    if (fs.existsSync(webpPath)) {
      res.setHeader('Content-Type', 'image/webp');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      return res.sendFile(webpPath);
    }

    // 2. Si existe el .jpg en disco pero aún no se convirtió, convertir al vuelo a .webp
    if (fs.existsSync(diskPath)) {
      sharp(diskPath)
        .rotate()
        .resize({ width: 1280, height: 1280, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 80, effort: 4 })
        .toFile(webpPath)
        .then(() => {
          try { fs.unlinkSync(diskPath); } catch (_) {}
          res.setHeader('Content-Type', 'image/webp');
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          res.sendFile(webpPath);
        })
        .catch(() => {
          next();
        });
      return;
    }
  }

  // Si se solicita .webp directamente y existe en disco
  if (/\.webp$/i.test(reqCleanPath) && fs.existsSync(diskPath)) {
    res.setHeader('Content-Type', 'image/webp');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    return res.sendFile(diskPath);
  }

  next();
});

app.use('/uploads', express.static(uploadsDir, {
  maxAge: '30d',
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('.webp')) {
      res.setHeader('Content-Type', 'image/webp');
    }
  }
}));

// Health check endpoints para Nginx, balanceadores de carga y monitores de uptime
const healthHandler = (_req: express.Request, res: express.Response) => {
  res.json({
    status: 'ok',
    service: 'AguaTrack EPS Moyobamba API',
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
    environment: process.env.NODE_ENV || 'development',
    volvoConnect: volvoConnectService.getStatus().enabled ? 'ACTIVE' : 'STANDBY',
  });
};

app.get('/health', healthHandler);
app.get('/api/v1/health', healthHandler);

// API Routes
app.use('/api/v1/auth', authLimiter, authRoutes);
app.use('/api/v1', apiLimiter);
app.use('/api/v1/dashboard', dashboardRoutes);
app.use('/api/v1/beneficiarios', beneficiariosRoutes);
app.use('/api/v1/entregas', entregasRoutes);
app.use('/api/v1/programaciones', programacionesRoutes);
app.use('/api/v1/cisternas', cisternasRoutes);
app.use('/api/v1/personal', personalRoutes);
app.use('/api/v1/sectores', sectoresRoutes);
app.use('/api/v1/sync', syncRoutes);
app.use('/api/v1/calidad', calidadRoutes);
app.use('/api/v1/informes', informesRoutes);
app.use('/api/v1/balance', balanceRoutes);
app.use('/api/v1/configuracion', configuracionRoutes);
app.use('/api/v1/usuarios', usuariosRoutes);
app.use('/api/v1/presupuesto', presupuestoRoutes);
app.use('/api/v1', valesRoutes);

app.get('/', (req, res) => {
  res.send('Agua Móvil API is running - EPS Moyobamba');
});

// Manejador global de errores (evita fuga de stack traces o detalles internos de PostgreSQL)
app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('Unhandled API error:', err);
  const status = err?.status || err?.statusCode || 500;
  res.status(status).json({
    message: status >= 500 ? 'Error interno del servidor.' : (err?.message || 'Solicitud inválida.'),
  });
});

let server: ReturnType<typeof app.listen>;

const startServer = async () => {
  try {
    await bootstrapSchema();
    await bootstrapSuperAdmin();
  } catch (bootErr) {
    console.error('Error en inicialización de esquema:', bootErr);
  }

  server = app.listen(port, () => {
    console.log(`🚀 Servidor ejecutándose en el puerto ${port} [Modo: ${process.env.NODE_ENV || 'development'}]`);
    migrateExistingImagesToWebp();

    // Iniciar sincronización de Volvo Connect si está habilitado
    const syncInterval = parseInt(process.env.VOLVO_CONNECT_SYNC_INTERVAL_MS || '120000', 10);
    volvoConnectService.startBackgroundSync(syncInterval);
  });
};

startServer();

// Cierre elegante (Graceful Shutdown) para PM2 y contenedores Docker
const handleShutdown = async (signal: string) => {
  console.log(`🛑 Señal ${signal} recibida. Cerrando conexiones de manera ordenada...`);
  volvoConnectService.stopBackgroundSync();
  server.close(async () => {
    try {
      await pool.end();
      console.log('✅ Pool de base de datos cerrado. Proceso terminado con éxito.');
      process.exit(0);
    } catch (err) {
      console.error('Error cerrando pool de base de datos:', err);
      process.exit(1);
    }
  });
};

process.on('SIGTERM', () => handleShutdown('SIGTERM'));
process.on('SIGINT', () => handleShutdown('SIGINT'));
