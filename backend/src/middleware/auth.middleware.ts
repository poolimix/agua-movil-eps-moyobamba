import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { auth as firebaseAuth } from '../config/firebase';
import { query } from '../db';

const JWT_SECRET = process.env.JWT_SECRET || 'EPS_MOYOBAMBA_SECRET_KEY_2026';

export interface AuthenticatedUser {
  id?: number;
  personal_id?: number | null;
  email: string;
  nombres: string;
  rol: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

/**
 * Middleware para validar el token JWT emitido por EPS Moyobamba o token de Google
 */
export const verifyToken = async (req: Request, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ message: 'No autorizado: Token de autenticación no proporcionado.' });
  }

  const token = authHeader.split(' ')[1];

  try {
    // 1. Intentar validar JWT firmado por el backend
    const decoded = jwt.verify(token, JWT_SECRET) as AuthenticatedUser;
    req.user = decoded;
    return next();
  } catch (jwtErr) {
    // 2. Si falla JWT interno, intentar validar con Firebase Admin + verificar usuario ACTIVO en PostgreSQL
    if (firebaseAuth) {
      try {
        const decodedFirebase = await firebaseAuth.verifyIdToken(token);
        const fbEmail = (decodedFirebase.email || '').trim().toLowerCase();
        if (fbEmail) {
          const dbRes = await query(
            `SELECT COALESCE(u.id, p.id) as id, p.id as personal_id, COALESCE(u.rol, p.tipo_personal) as rol, COALESCE(u.estado, p.estado) as estado, COALESCE(u.nombres, CONCAT(p.nombres, ' ', p.apellidos)) as nombres
             FROM usuarios u
             FULL OUTER JOIN personal_operativo p ON LOWER(TRIM(p.email)) = LOWER(TRIM(u.email))
             WHERE LOWER(TRIM(COALESCE(u.email, p.email))) = $1 LIMIT 1`,
            [fbEmail]
          );
          if (dbRes.rows.length > 0 && dbRes.rows[0].estado === 'ACTIVO') {
            const dbUser = dbRes.rows[0];
            req.user = {
              id: dbUser.id,
              personal_id: dbUser.personal_id,
              email: fbEmail,
              nombres: dbUser.nombres || decodedFirebase.name || 'Usuario',
              rol: (dbUser.rol === 'AYUDANTE' ? 'GESTOR_ENTREGA' : dbUser.rol) || 'OPERADOR_CAMPO',
            };
            return next();
          }
        }
      } catch (fbErr) {
        // Ambas validaciones fallaron
      }
    }
    return res.status(401).json({ message: 'No autorizado: Sesión expirada o token inválido.' });
  }
};

/**
 * Middleware de Control de Acceso Basado en Roles (RBAC)
 * Los roles SUPER_ADMIN y ADMIN tienen acceso automático a todas las operaciones permitidas.
 */
export const requireRole = (allowedRoles: string[]) => {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ message: 'No autenticado: Debe iniciar sesión.' });
    }

    const userRole = (req.user.rol || '').toUpperCase();
    const allowedUpper = allowedRoles.map((r) => r.toUpperCase());

    // SUPER_ADMIN y ADMIN siempre tienen permiso maestro
    if (userRole === 'SUPER_ADMIN' || userRole === 'ADMIN' || allowedUpper.includes(userRole)) {
      return next();
    }

    return res.status(403).json({
      message: `Acceso Denegado: Su rol (${userRole}) no cuenta con autorización para realizar esta acción. Roles requeridos: ${allowedRoles.join(', ')}.`,
      rolActual: userRole,
      rolesPermitidos: allowedRoles,
    });
  };
};

/**
 * Middleware para restringir acciones exclusivamente a Super Administradores
 */
export const requireSuperAdmin = (req: Request, res: Response, next: NextFunction) => {
  if (!req.user) {
    return res.status(401).json({ message: 'No autenticado: Debe iniciar sesión.' });
  }

  const userRole = (req.user.rol || '').toUpperCase();
  if (userRole === 'SUPER_ADMIN' || userRole === 'ADMIN') {
    return next();
  }

  return res.status(403).json({
    message: 'Acceso Denegado: Acción reservada exclusivamente para el Super Administrador del sistema.',
    rolActual: userRole,
    rolesPermitidos: ['SUPER_ADMIN', 'ADMIN'],
  });
};
