import { Router } from 'express';
import * as cisternasController from '../controllers/cisternas.controller';
import { verifyToken, requireRole } from '../middleware/auth.middleware';

const router = Router();

router.get('/', cisternasController.getAllCisternas);
router.get('/:id/historial-posiciones', cisternasController.getHistorialPosicionesCisterna);
router.get('/:id/fechas-historial', cisternasController.getFechasHistorialCisterna);

// Operaciones protegidas por roles
router.post('/', verifyToken, requireRole(['ADMIN', 'SUPERVISOR']), cisternasController.createCisterna);
router.put('/:id', verifyToken, requireRole(['ADMIN', 'SUPERVISOR']), cisternasController.updateCisterna);
router.patch('/:id/ubicacion', cisternasController.updateUbicacionGps);
router.get('/volvo/status', cisternasController.getVolvoIntegrationStatus);
router.get('/volvo/sync', verifyToken, requireRole(['ADMIN', 'SUPERVISOR']), cisternasController.triggerVolvoSync);
router.post('/volvo/sync', verifyToken, requireRole(['ADMIN', 'SUPERVISOR']), cisternasController.triggerVolvoSync);
router.delete('/:id', verifyToken, requireRole(['ADMIN']), cisternasController.deleteCisterna);

export default router;
