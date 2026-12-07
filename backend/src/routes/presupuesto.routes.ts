import { Router } from 'express';
import multer from 'multer';
import { verifyToken, requireRole } from '../middleware/auth.middleware';
import * as presupuestoController from '../controllers/presupuesto.controller';

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

// 1. Consulta abierta para visualización del panel y dashboard
router.get('/', presupuestoController.getPresupuestoHandler);
router.get('/matriz-config', presupuestoController.getMatrizConfigHandler);
router.get('/matriz-volumenes', presupuestoController.getMatrizVolumenesHandler);

// 2. Modificaciones restringidas a administradores y supervisores
router.use(verifyToken);
router.use(requireRole(['SUPER_ADMIN', 'ADMIN', 'SUPERVISOR']));

// CRUD Meses
router.post('/meses', presupuestoController.createMesHandler);
router.put('/meses/:id', presupuestoController.updateMesHandler);
router.delete('/meses/:id', presupuestoController.deleteMesHandler);

// CRUD Partidas
router.post('/partidas', presupuestoController.createPartidaHandler);
router.put('/partidas/:id', presupuestoController.updatePartidaHandler);
router.delete('/partidas/:id', presupuestoController.deletePartidaHandler);

// CRUD Datos del Convenio y Matriz de Volúmenes / Población por Sector
router.put('/matriz-config', presupuestoController.updateMatrizConfigHandler);
router.post('/matriz-volumenes', presupuestoController.saveMatrizVolumenHandler);
router.put('/matriz-volumenes/:id', presupuestoController.saveMatrizVolumenHandler);
router.delete('/matriz-volumenes/:id', presupuestoController.deleteMatrizVolumenHandler);

// Importar Matriz Quincenal (.xlsx)
router.post('/importar-matriz', upload.single('file'), presupuestoController.importarMatrizHandler);

// Restablecer defaults
router.post('/restablecer-defaults', presupuestoController.restablecerDefaultsHandler);

export default router;
