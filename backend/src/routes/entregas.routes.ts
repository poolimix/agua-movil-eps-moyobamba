import { Router } from 'express';
import multer from 'multer';
import * as entregasController from '../controllers/entregas.controller';
import { upload } from '../controllers/sync.controller';
import { verifyToken, requireRole } from '../middleware/auth.middleware';

const router = Router();
const uploadMemory = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

router.get('/', entregasController.getAllEntregas);
router.get('/export-excel', entregasController.exportarEntregasExcel);
router.get('/export-pdf', entregasController.exportarFormatoPdf);
router.get('/regularizar/lotes', verifyToken, entregasController.getLotesRegularizacion);
router.post('/regularizar/preview', verifyToken, uploadMemory.single('file'), entregasController.previewRegularizacionExcel);
router.post('/regularizar/aplicar', verifyToken, requireRole(['SUPER_ADMIN', 'ADMIN', 'SUPERVISOR']), entregasController.aplicarRegularizacionHistorica);
router.post('/regularizar/preview-formato', verifyToken, uploadMemory.single('file'), entregasController.previewRegularizacionFormatoBeneficiarios);
router.post('/regularizar/aplicar-formato', verifyToken, requireRole(['SUPER_ADMIN', 'ADMIN', 'SUPERVISOR']), entregasController.aplicarRegularizacionFormatoBeneficiarios);
router.post('/regularizar/redistribuir-horarios', verifyToken, requireRole(['SUPER_ADMIN', 'ADMIN', 'SUPERVISOR']), entregasController.redistribuirHorariosRegularizacion);
router.post('/regularizar/cuadrar-matriz', verifyToken, requireRole(['SUPER_ADMIN', 'ADMIN', 'SUPERVISOR']), entregasController.cuadrarEntregasConMatrizOficial);
router.post('/regularizar/recalcular-por-habitantes', verifyToken, requireRole(['SUPER_ADMIN', 'ADMIN', 'SUPERVISOR']), entregasController.recalcularEntregasPorHabitantes);
router.delete('/regularizar/lote/:loteId', verifyToken, requireRole(['SUPER_ADMIN', 'ADMIN', 'SUPERVISOR']), entregasController.revertirLoteRegularizacion);
router.delete('/regularizar/dia/:fecha', verifyToken, requireRole(['SUPER_ADMIN', 'ADMIN', 'SUPERVISOR']), entregasController.revertirDiaRegularizacion);
router.get('/:id/firma', entregasController.getFirmaEntrega);
router.get('/:id/pdf', entregasController.generarActaPdf);
router.post('/sync', entregasController.syncEntregas);
router.post('/entrega-grupal-sector', upload.single('foto'), entregasController.registrarEntregaGrupalSector);
router.post('/foto-sector-dia', verifyToken, upload.single('foto'), entregasController.actualizarFotoSectorDia);
router.put('/lote/:loteId', verifyToken, entregasController.actualizarLoteDepositoSector);
router.delete('/lote/:loteId', verifyToken, requireRole(['ADMIN', 'SUPERVISOR']), entregasController.eliminarLoteDepositoSector);
router.post('/:id/foto', verifyToken, upload.single('foto'), entregasController.actualizarFotoEntrega);
router.put('/:id/foto', verifyToken, upload.single('foto'), entregasController.actualizarFotoEntrega);
router.delete('/:id', verifyToken, requireRole(['ADMIN']), entregasController.deleteEntrega);

export default router;
