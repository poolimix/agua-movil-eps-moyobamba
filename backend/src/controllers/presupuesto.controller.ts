import { Request, Response } from 'express';
import * as presupuestoService from '../services/presupuesto.service';

export const getPresupuestoHandler = async (req: Request, res: Response) => {
  try {
    const anio = req.query.anio ? parseInt(String(req.query.anio), 10) : 2026;
    const data = await presupuestoService.getEjecucionPresupuestal(anio);
    res.json({
      success: true,
      data,
    });
  } catch (error: any) {
    console.error('Error al obtener ejecución presupuestal:', error);
    res.status(500).json({ success: false, message: 'Error interno al consultar presupuesto', error: error.message });
  }
};

export const createMesHandler = async (req: Request, res: Response) => {
  try {
    const userEmail = (req as any).user?.email || 'ADMIN';
    const { anio, mes, mes_numero, programado, comprometido, girado, notas } = req.body;

    if (!mes || mes_numero === undefined || programado === undefined) {
      return res.status(400).json({ success: false, message: 'Mes, número de mes y monto programado son obligatorios.' });
    }

    const created = await presupuestoService.createMesPresupuesto({
      anio: anio ? parseInt(String(anio), 10) : 2026,
      mes,
      mes_numero: parseInt(String(mes_numero), 10),
      programado: parseFloat(String(programado)),
      comprometido: comprometido !== undefined ? parseFloat(String(comprometido)) : 0,
      girado: girado !== undefined ? parseFloat(String(girado)) : 0,
      notas,
    }, userEmail);

    res.status(201).json({
      success: true,
      message: '✅ Mes presupuestal registrado exitosamente.',
      data: created,
    });
  } catch (error: any) {
    console.error('Error creando mes presupuestal:', error);
    if (error.code === '23505') {
      return res.status(400).json({ success: false, message: 'Ya existe un registro para ese mes y año.' });
    }
    res.status(500).json({ success: false, message: 'Error al registrar mes presupuestal', error: error.message });
  }
};

export const updateMesHandler = async (req: Request, res: Response) => {
  try {
    const userEmail = (req as any).user?.email || 'ADMIN';
    const id = parseInt(String(req.params.id), 10);
    const { programado, comprometido, girado, notas, mes } = req.body;

    const updated = await presupuestoService.updateMesPresupuesto(id, {
      programado: programado !== undefined ? parseFloat(String(programado)) : undefined,
      comprometido: comprometido !== undefined ? parseFloat(String(comprometido)) : undefined,
      girado: girado !== undefined ? parseFloat(String(girado)) : undefined,
      notas,
      mes,
    }, userEmail);

    if (!updated) {
      return res.status(404).json({ success: false, message: 'Mes presupuestal no encontrado.' });
    }

    res.json({
      success: true,
      message: '✅ Montos presupuestales actualizados exitosamente.',
      data: updated,
    });
  } catch (error: any) {
    console.error('Error actualizando mes presupuestal:', error);
    res.status(500).json({ success: false, message: 'Error al actualizar mes presupuestal', error: error.message });
  }
};

export const deleteMesHandler = async (req: Request, res: Response) => {
  try {
    const id = parseInt(String(req.params.id), 10);
    const deleted = await presupuestoService.deleteMesPresupuesto(id);

    if (!deleted) {
      return res.status(404).json({ success: false, message: 'Mes presupuestal no encontrado.' });
    }

    res.json({
      success: true,
      message: '✅ Mes presupuestal eliminado exitosamente.',
      data: deleted,
    });
  } catch (error: any) {
    console.error('Error eliminando mes presupuestal:', error);
    res.status(500).json({ success: false, message: 'Error al eliminar mes presupuestal', error: error.message });
  }
};

export const createPartidaHandler = async (req: Request, res: Response) => {
  try {
    const userEmail = (req as any).user?.email || 'ADMIN';
    const { anio, codigo_partida, partida, unidad, cantidad, costo_unitario, programado, devengado, girado, estado } = req.body;

    if (!partida || programado === undefined) {
      return res.status(400).json({ success: false, message: 'El nombre de la partida y el monto programado son obligatorios.' });
    }

    const created = await presupuestoService.createPartidaPresupuesto({
      anio: anio ? parseInt(String(anio), 10) : 2026,
      codigo_partida,
      partida,
      unidad,
      cantidad: cantidad !== undefined ? parseFloat(String(cantidad)) : 1,
      costo_unitario: costo_unitario !== undefined ? parseFloat(String(costo_unitario)) : 0,
      programado: parseFloat(String(programado)),
      devengado: devengado !== undefined ? parseFloat(String(devengado)) : 0,
      girado: girado !== undefined ? parseFloat(String(girado)) : 0,
      estado,
    }, userEmail);

    res.status(201).json({
      success: true,
      message: '✅ Partida presupuestal registrada exitosamente.',
      data: created,
    });
  } catch (error: any) {
    console.error('Error creando partida presupuestal:', error);
    res.status(500).json({ success: false, message: 'Error al registrar partida presupuestal', error: error.message });
  }
};

export const updatePartidaHandler = async (req: Request, res: Response) => {
  try {
    const userEmail = (req as any).user?.email || 'ADMIN';
    const id = parseInt(String(req.params.id), 10);
    const { codigo_partida, partida, unidad, cantidad, costo_unitario, programado, devengado, girado, estado } = req.body;

    const updated = await presupuestoService.updatePartidaPresupuesto(id, {
      codigo_partida,
      partida,
      unidad,
      cantidad: cantidad !== undefined ? parseFloat(String(cantidad)) : undefined,
      costo_unitario: costo_unitario !== undefined ? parseFloat(String(costo_unitario)) : undefined,
      programado: programado !== undefined ? parseFloat(String(programado)) : undefined,
      devengado: devengado !== undefined ? parseFloat(String(devengado)) : undefined,
      girado: girado !== undefined ? parseFloat(String(girado)) : undefined,
      estado,
    }, userEmail);

    if (!updated) {
      return res.status(404).json({ success: false, message: 'Partida presupuestal no encontrada.' });
    }

    res.json({
      success: true,
      message: '✅ Partida presupuestal actualizada exitosamente.',
      data: updated,
    });
  } catch (error: any) {
    console.error('Error actualizando partida presupuestal:', error);
    res.status(500).json({ success: false, message: 'Error al actualizar partida presupuestal', error: error.message });
  }
};

export const deletePartidaHandler = async (req: Request, res: Response) => {
  try {
    const id = parseInt(String(req.params.id), 10);
    const deleted = await presupuestoService.deletePartidaPresupuesto(id);

    if (!deleted) {
      return res.status(404).json({ success: false, message: 'Partida presupuestal no encontrada.' });
    }

    res.json({
      success: true,
      message: '✅ Partida presupuestal eliminada exitosamente.',
      data: deleted,
    });
  } catch (error: any) {
    console.error('Error eliminando partida presupuestal:', error);
    res.status(500).json({ success: false, message: 'Error al eliminar partida presupuestal', error: error.message });
  }
};

export const restablecerDefaultsHandler = async (req: Request, res: Response) => {
  try {
    const userEmail = (req as any).user?.email || 'ADMIN';
    const anio = req.body.anio ? parseInt(String(req.body.anio), 10) : 2026;
    const data = await presupuestoService.restablecerDefaultsPresupuesto(anio, userEmail);

    res.json({
      success: true,
      message: '✅ Se han restablecido los valores normativos de referencia del Convenio PNSU.',
      data,
    });
  } catch (error: any) {
    console.error('Error restableciendo presupuesto:', error);
    res.status(500).json({ success: false, message: 'Error al restablecer presupuesto', error: error.message });
  }
};

export const importarMatrizHandler = async (req: Request, res: Response) => {
  try {
    const file = (req as any).file;
    if (!file || !file.buffer) {
      return res.status(400).json({
        success: false,
        message: 'Debe adjuntar un archivo Excel (.xlsx) de la Matriz Quincenal.',
      });
    }

    const userEmail = (req as any).user?.email || 'ADMIN';
    const anio = req.body?.anio ? parseInt(String(req.body.anio), 10) : 2026;

    const result = await presupuestoService.importarMatrizQuincenalExcel(file.buffer, anio, userEmail);

    res.json({
      success: true,
      message: `✅ Matriz Quincenal importada correctamente: ${result.importMeta.partidasImportadas} partidas y ${result.importMeta.mesesActualizados} meses actualizados (Devengado total: S/. ${result.importMeta.totalDevengado.toLocaleString('es-PE', { minimumFractionDigits: 2 })}).`,
      data: result.resumen,
      importMeta: result.importMeta,
    });
  } catch (error: any) {
    console.error('Error importando Matriz Quincenal:', error);
    res.status(400).json({
      success: false,
      message: error.message || 'No se pudo procesar la Matriz Quincenal (.xlsx).',
    });
  }
};

export const getMatrizConfigHandler = async (req: Request, res: Response) => {
  try {
    const anio = req.query.anio ? parseInt(String(req.query.anio), 10) : 2026;
    const data = await presupuestoService.getMatrizConvenioConfig(anio);
    res.json({ success: true, data });
  } catch (error: any) {
    res.status(500).json({ success: false, message: 'Error consultando configuración del convenio', error: error.message });
  }
};

export const updateMatrizConfigHandler = async (req: Request, res: Response) => {
  try {
    const userEmail = (req as any).user?.email || 'ADMIN';
    const anio = req.body?.anio ? parseInt(String(req.body.anio), 10) : 2026;
    const data = await presupuestoService.updateMatrizConvenioConfig(anio, req.body, userEmail);
    res.json({ success: true, message: '✅ Datos del Convenio y Meta Global actualizados.', data });
  } catch (error: any) {
    res.status(500).json({ success: false, message: 'Error actualizando configuración del convenio', error: error.message });
  }
};

export const getMatrizVolumenesHandler = async (req: Request, res: Response) => {
  try {
    const anio = req.query.anio ? parseInt(String(req.query.anio), 10) : 2026;
    const data = await presupuestoService.getMatrizVolumenes(anio);
    res.json({ success: true, data });
  } catch (error: any) {
    res.status(500).json({ success: false, message: 'Error consultando matriz de volúmenes', error: error.message });
  }
};

export const saveMatrizVolumenHandler = async (req: Request, res: Response) => {
  try {
    const userEmail = (req as any).user?.email || 'ADMIN';
    const idParam = req.params.id ? parseInt(String(req.params.id), 10) : undefined;
    const { anio, mes_numero, mes, sector, coord_x, coord_y, meta_m3, ejecutado_m3, hab_programados, hab_atendidos, notas } = req.body;
    if (!sector || !mes || !mes_numero) {
      return res.status(400).json({ success: false, message: 'Sector y mes son obligatorios.' });
    }
    const data = await presupuestoService.upsertMatrizVolumen(
      {
        id: idParam,
        anio: anio ? parseInt(String(anio), 10) : 2026,
        mes_numero: parseInt(String(mes_numero), 10),
        mes,
        sector,
        coord_x,
        coord_y,
        meta_m3: parseFloat(String(meta_m3 ?? 0)) || 0,
        ejecutado_m3: parseFloat(String(ejecutado_m3 ?? 0)) || 0,
        hab_programados: parseInt(String(hab_programados ?? 0), 10) || 0,
        hab_atendidos: parseInt(String(hab_atendidos ?? 0), 10) || 0,
        notas,
      },
      userEmail
    );
    res.json({ success: true, message: '✅ Registro de volumen y población guardado.', data });
  } catch (error: any) {
    res.status(500).json({ success: false, message: 'Error guardando registro de matriz', error: error.message });
  }
};

export const deleteMatrizVolumenHandler = async (req: Request, res: Response) => {
  try {
    const id = parseInt(String(req.params.id), 10);
    const deleted = await presupuestoService.deleteMatrizVolumen(id);
    if (!deleted) {
      return res.status(404).json({ success: false, message: 'Registro no encontrado.' });
    }
    res.json({ success: true, message: '✅ Registro eliminado.', data: deleted });
  } catch (error: any) {
    res.status(500).json({ success: false, message: 'Error eliminando registro de matriz', error: error.message });
  }
};
