import { Router } from 'express';
import multer from 'multer';
import * as calidadController from '../controllers/calidad.controller';
import { verifyToken, requireRole } from '../middleware/auth.middleware';

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

router.get('/calidad', calidadController.getControlesCalidad);
router.post('/calidad', calidadController.createControlCalidad);
router.put('/calidad/:id', verifyToken, requireRole(['ADMIN', 'SUPERVISOR']), calidadController.updateControlCalidad);
router.delete('/calidad/:id', verifyToken, requireRole(['ADMIN', 'SUPERVISOR']), calidadController.deleteControlCalidad);
router.get('/calidad/stats', calidadController.getCalidadStats);
router.get('/calidad/planilla-diaria', calidadController.getPlanillaDiariaCalidad);
router.post('/calidad/planilla-diaria', verifyToken, requireRole(['ADMIN', 'SUPERVISOR']), calidadController.savePlanillaDiariaCalidad);
router.get('/calidad/plantilla-excel', calidadController.descargarPlantillaCalidadExcel);
router.post('/calidad/importar-excel', verifyToken, requireRole(['ADMIN', 'SUPERVISOR']), upload.single('file'), calidadController.importarCalidadExcel);

export default router;
