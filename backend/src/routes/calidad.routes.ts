import { Router } from 'express';
import * as calidadController from '../controllers/calidad.controller';

const router = Router();

router.get('/calidad', calidadController.getControlesCalidad);
router.post('/calidad', calidadController.createControlCalidad);
router.put('/calidad/:id', calidadController.updateControlCalidad);
router.delete('/calidad/:id', calidadController.deleteControlCalidad);
router.get('/calidad/stats', calidadController.getCalidadStats);
router.get('/calidad/planilla-diaria', calidadController.getPlanillaDiariaCalidad);
router.post('/calidad/planilla-diaria', calidadController.savePlanillaDiariaCalidad);

export default router;
