import { Router } from 'express';
import multer from 'multer';
import * as beneficiariosController from '../controllers/beneficiarios.controller';
import { verifyToken, requireRole } from '../middleware/auth.middleware';

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = file.originalname.toLowerCase();
    if (ext.endsWith('.xlsx') || ext.endsWith('.xls') || ext.endsWith('.csv')) {
      cb(null, true);
    } else {
      cb(new Error('Solo se permiten archivos Excel (.xlsx, .xls, .csv).'));
    }
  },
});

router.get('/', beneficiariosController.getAllBeneficiarios);
router.get('/export-excel', beneficiariosController.exportarBeneficiariosExcel);
router.get('/plantilla-excel', beneficiariosController.descargarPlantillaExcel);
router.get('/buscar/:dni', beneficiariosController.getBeneficiarioByDni);

// Rutas de administración y edición protegidas por rol
router.post('/', verifyToken, requireRole(['ADMIN', 'SUPERVISOR']), beneficiariosController.createBeneficiario);
router.put('/:id', verifyToken, requireRole(['ADMIN', 'SUPERVISOR']), beneficiariosController.updateBeneficiario);
router.delete('/:id', verifyToken, requireRole(['ADMIN']), beneficiariosController.deleteBeneficiario);
router.post('/import-excel', verifyToken, requireRole(['ADMIN', 'SUPERVISOR']), upload.any(), beneficiariosController.importExcel);

export default router;
