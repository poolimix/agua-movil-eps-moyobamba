import { Router } from 'express';
import multer from 'multer';
import * as calidadController from '../controllers/calidad.controller';

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

router.get('/calidad', calidadController.getControlesCalidad);
router.post('/calidad', calidadController.createControlCalidad);
router.put('/calidad/:id', calidadController.updateControlCalidad);
router.delete('/calidad/:id', calidadController.deleteControlCalidad);
router.get('/calidad/stats', calidadController.getCalidadStats);
router.get('/calidad/planilla-diaria', calidadController.getPlanillaDiariaCalidad);
router.post('/calidad/planilla-diaria', calidadController.savePlanillaDiariaCalidad);
router.get('/calidad/plantilla-excel', calidadController.descargarPlantillaCalidadExcel);
router.post('/calidad/importar-excel', upload.single('file'), calidadController.importarCalidadExcel);

export default router;
