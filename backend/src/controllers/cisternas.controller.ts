import { Request, Response } from 'express';
import { query } from '../db';
import { LITROS_POR_M3 } from '../config/constants';
import { volvoConnectService } from '../services/VolvoConnectService';

export const getAllCisternas = async (req: Request, res: Response) => {
  try {
    const { estado } = req.query;
    let sql = `
      SELECT 
        c.*,
        c.conductor_habitual_id,
        CONCAT(p.nombres, ' ', p.apellidos) as conductor_habitual_nombre,
        p.telefono as conductor_habitual_telefono,
        p.licencia_conducir as conductor_habitual_licencia
      FROM cisternas c
      LEFT JOIN personal_operativo p ON c.conductor_habitual_id = p.id
    `;
    const params: any[] = [];

    if (estado) {
      sql += ' WHERE c.estado = $1';
      params.push(String(estado).toUpperCase());
    }

    sql += ' ORDER BY c.id ASC';
    const result = await query(sql, params);
    res.json(result.rows);
  } catch (error: any) {
    console.error('Error fetching cisternas:', error);
    res.status(500).json({ message: 'Error al consultar cisternas', error: error.message });
  }
};

export const createCisterna = async (req: Request, res: Response) => {
  try {
    const {
      placa,
      marca_modelo,
      capacidad_m3,
      soat_vencimiento,
      revision_tecnica_vencimiento,
      conductor_habitual_id,
      codigo_gps,
      latitud_actual,
      longitud_actual,
      enlace_gps_tracking,
      estado = 'OPERATIVO',
    } = req.body;

    if (!placa || !marca_modelo || !capacidad_m3) {
      return res.status(400).json({ message: 'Placa, marca/modelo y capacidad en m³ son obligatorios.' });
    }

    const m3 = parseFloat(capacidad_m3);
    const litros = m3 * LITROS_POR_M3;
    const lat = latitud_actual ? parseFloat(latitud_actual) : null;
    const lng = longitud_actual ? parseFloat(longitud_actual) : null;

    const sql = `
      INSERT INTO cisternas (
        placa, marca_modelo, capacidad_m3, capacidad_litros, 
        soat_vencimiento, revision_tecnica_vencimiento, conductor_habitual_id, 
        codigo_gps, latitud_actual, longitud_actual, enlace_gps_tracking, 
        ultima_actualizacion_gps, estado
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, CURRENT_TIMESTAMP, $12)
      RETURNING *;
    `;

    const result = await query(sql, [
      placa.toUpperCase().trim(),
      marca_modelo.trim(),
      m3,
      litros,
      soat_vencimiento || null,
      revision_tecnica_vencimiento || null,
      conductor_habitual_id ? parseInt(conductor_habitual_id, 10) : null,
      codigo_gps ? codigo_gps.trim() : `GPS-${placa.toUpperCase().trim()}`,
      lat,
      lng,
      enlace_gps_tracking || null,
      estado.toUpperCase(),
    ]);

    res.status(201).json(result.rows[0]);
  } catch (error: any) {
    console.error('Error creating cisterna:', error);
    if (error.code === '23505') {
      return res.status(400).json({ message: 'Ya existe una cisterna registrada con esa placa.' });
    }
    res.status(500).json({ message: 'Error al registrar cisterna', error: error.message });
  }
};

export const updateCisterna = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const {
      placa,
      marca_modelo,
      capacidad_m3,
      soat_vencimiento,
      revision_tecnica_vencimiento,
      conductor_habitual_id,
      codigo_gps,
      latitud_actual,
      longitud_actual,
      enlace_gps_tracking,
      estado,
    } = req.body;

    const m3 = parseFloat(capacidad_m3);
    const litros = m3 * LITROS_POR_M3;
    const lat = latitud_actual !== undefined && latitud_actual !== '' ? parseFloat(latitud_actual) : null;
    const lng = longitud_actual !== undefined && longitud_actual !== '' ? parseFloat(longitud_actual) : null;

    const sql = `
      UPDATE cisternas 
      SET placa = $1,
          marca_modelo = $2,
          capacidad_m3 = $3,
          capacidad_litros = $4,
          soat_vencimiento = $5,
          revision_tecnica_vencimiento = $6,
          conductor_habitual_id = $7,
          codigo_gps = $8,
          latitud_actual = $9,
          longitud_actual = $10,
          enlace_gps_tracking = $11,
          ultima_actualizacion_gps = CURRENT_TIMESTAMP,
          estado = $12
      WHERE id = $13
      RETURNING *;
    `;

    const result = await query(sql, [
      placa.toUpperCase().trim(),
      marca_modelo.trim(),
      m3,
      litros,
      soat_vencimiento || null,
      revision_tecnica_vencimiento || null,
      conductor_habitual_id ? parseInt(conductor_habitual_id, 10) : null,
      codigo_gps ? codigo_gps.trim() : null,
      lat,
      lng,
      enlace_gps_tracking || null,
      estado.toUpperCase(),
      id,
    ]);

    if (result.rows.length === 0) {
      return res.status(404).json({ message: 'Cisterna no encontrada.' });
    }

    res.json(result.rows[0]);
  } catch (error: any) {
    console.error('Error updating cisterna:', error);
    res.status(500).json({ message: 'Error al actualizar cisterna', error: error.message });
  }
};

export const updateUbicacionGps = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { latitud, longitud, codigo_gps } = req.body;

    const lat = parseFloat(latitud);
    const lng = parseFloat(longitud);

    if (isNaN(lat) || isNaN(lng)) {
      return res.status(400).json({ message: 'Latitud y longitud numéricas son requeridas.' });
    }

    const sql = `
      UPDATE cisternas 
      SET latitud_actual = $1,
          longitud_actual = $2,
          codigo_gps = COALESCE($3, codigo_gps),
          ultima_actualizacion_gps = CURRENT_TIMESTAMP
      WHERE id = $4
      RETURNING id, placa, latitud_actual, longitud_actual, codigo_gps, ultima_actualizacion_gps;
    `;

    const result = await query(sql, [lat, lng, codigo_gps || null, id]);
    if (result.rows.length === 0) {
      return res.status(404).json({ message: 'Cisterna no encontrada.' });
    }

    // Registrar también en historial permanente de posiciones
    const row = result.rows[0];
    await volvoConnectService
      .savePositionToHistory(row.id, row.placa, {
        vin: row.codigo_gps || '',
        latitude: lat,
        longitude: lng,
        timestamp: new Date().toISOString(),
        triggerType: 'MANUAL_GPS',
        ignitionState: 'RUNNING',
      })
      .catch(() => {});

    res.json({ message: 'Ubicación GPS actualizada exitosamente', cisterna: row });
  } catch (error: any) {
    console.error('Error updating GPS cisterna:', error);
    res.status(500).json({ message: 'Error al actualizar GPS', error: error.message });
  }
};

export const deleteCisterna = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;

    // 1. Verificar si la cisterna existe
    const cisternaRes = await query('SELECT id, placa, marca_modelo FROM cisternas WHERE id = $1', [id]);
    if (cisternaRes.rows.length === 0) {
      return res.status(404).json({ message: 'La cisterna especificada no existe o ya fue eliminada.' });
    }
    const c = cisternaRes.rows[0];

    // 2. Verificar dependencias operativas asociadas
    const [entregasCount, progCount, calidadCount] = await Promise.all([
      query('SELECT COUNT(*) FROM entregas_agua WHERE cisterna_id = $1', [id]).catch(() => ({ rows: [{ count: 0 }] })),
      query('SELECT COUNT(*) FROM programaciones WHERE cisterna_id = $1', [id]).catch(() => ({ rows: [{ count: 0 }] })),
      query('SELECT COUNT(*) FROM control_calidad WHERE cisterna_id = $1', [id]).catch(() => ({ rows: [{ count: 0 }] })),
    ]);

    const numEntregas = parseInt(entregasCount.rows[0]?.count || 0, 10);
    const numProg = parseInt(progCount.rows[0]?.count || 0, 10);
    const numCalidad = parseInt(calidadCount.rows[0]?.count || 0, 10);

    if (numEntregas > 0 || numProg > 0 || numCalidad > 0) {
      const razones: string[] = [];
      if (numEntregas > 0) razones.push(`${numEntregas} entrega(s) de agua`);
      if (numProg > 0) razones.push(`${numProg} programación(es) de ruta`);
      if (numCalidad > 0) razones.push(`${numCalidad} ensayo(s) de control de calidad`);

      return res.status(400).json({
        message: `No se puede eliminar la cisterna ${c.placa} (${c.marca_modelo}) porque está asociada a: ${razones.join(', ')}.`,
        detail: 'Para preservar la trazabilidad del Convenio PNSU y la auditoría SUNASS, no se pueden eliminar unidades con historial. Puede editar sus datos (placa, capacidad, chofer) o cambiar su estado a "MANTENIMIENTO" o "INACTIVO".',
        asociaciones: {
          entregas: numEntregas,
          programaciones: numProg,
          control_calidad: numCalidad,
        }
      });
    }

    await query('DELETE FROM cisternas WHERE id = $1', [id]);
    res.json({ message: `Cisterna ${c.placa} eliminada correctamente.` });
  } catch (error: any) {
    console.error('Error deleting cisterna:', error);
    res.status(500).json({ 
      message: 'No se pudo eliminar la cisterna debido a restricciones de integridad de datos.',
      detail: error.message 
    });
  }
};

/**
 * Obtener estado de la integración con Volvo Connect / rFMS
 */
export const getVolvoIntegrationStatus = async (_req: Request, res: Response) => {
  try {
    res.json(volvoConnectService.getStatus());
  } catch (error: any) {
    res.status(500).json({ message: 'Error consultando estado de Volvo Connect', error: error.message });
  }
};

/**
 * Sincronizar bajo demanda las posiciones de las cisternas Volvo
 */
export const triggerVolvoSync = async (_req: Request, res: Response) => {
  try {
    if (!volvoConnectService.isEnabled()) {
      return res.status(400).json({
        message: 'La integración con Volvo Connect no está habilitada. Configure VOLVO_CONNECT_ENABLED=true y sus credenciales en el archivo .env',
        status: volvoConnectService.getStatus(),
      });
    }

    const syncResult = await volvoConnectService.syncWithDatabase();
    res.json({
      message: 'Sincronización con Volvo Connect completada',
      result: syncResult,
    });
  } catch (error: any) {
    console.error('Error sincronizando con Volvo Connect:', error);
    res.status(500).json({
      message: 'Fallo al sincronizar con Volvo Connect. Verifique conectividad y credenciales de API.',
      error: error.message,
    });
  }
};

const haversineKm = (lat1: number, lon1: number, lat2: number, lon2: number): number => {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

const computeBearingDeg = (lat1: number, lon1: number, lat2: number, lon2: number): number => {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const toDeg = (r: number) => (r * 180) / Math.PI;
  const y = Math.sin(toRad(lon2 - lon1)) * Math.cos(toRad(lat2));
  const x =
    Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(toRad(lon2 - lon1));
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
};

const getTodayPeruIso = (): string => {
  const now = new Date();
  const peru = new Date(now.getTime() - 5 * 60 * 60 * 1000);
  return peru.toISOString().slice(0, 10);
};

/**
 * Consultar historial de posiciones GPS de una cisterna para una fecha (YYYY-MM-DD),
 * sincronizando desde Volvo Connect cuando corresponde y persistiendo todo en PostgreSQL.
 */
export const getHistorialPosicionesCisterna = async (req: Request, res: Response) => {
  try {
    const cisternaId = parseInt(String(req.params.id || ''), 10);
    if (isNaN(cisternaId)) {
      return res.status(400).json({ message: 'ID de cisterna inválido.' });
    }

    const fechaParam = String(req.query.fecha || '').trim().slice(0, 10);
    const fechaIso = /^\d{4}-\d{2}-\d{2}$/.test(fechaParam) ? fechaParam : getTodayPeruIso();
    const forceSync = String(req.query.sync || '') === '1' || String(req.query.sync || '') === 'true';

    const cisRes = await query(
      `SELECT id, placa, marca_modelo, codigo_gps, latitud_actual, longitud_actual, ultima_actualizacion_gps, enlace_gps_tracking
       FROM cisternas WHERE id = $1 LIMIT 1`,
      [cisternaId]
    );
    if (cisRes.rows.length === 0) {
      return res.status(404).json({ message: 'Cisterna no encontrada.' });
    }
    const cis = cisRes.rows[0];

    // Verificar cuántos puntos tenemos ya guardados para esa fecha
    const countRes = await query(
      `SELECT COUNT(*) as total FROM cisterna_posiciones_historial
       WHERE cisterna_id = $1 AND TO_CHAR(fecha_hora AT TIME ZONE 'America/Lima', 'YYYY-MM-DD') = $2`,
      [cisternaId, fechaIso]
    );
    const existingCount = parseInt(countRes.rows[0]?.total || '0', 10);

    let syncInfo: { attempted: boolean; fetched: number; inserted: number; warning?: string } = {
      attempted: false,
      fetched: 0,
      inserted: 0,
    };

    // Sincronizar desde Volvo Connect si se pidió explícitamente, o si es hoy, o si hay pocos puntos guardados
    const isToday = fechaIso === getTodayPeruIso();
    if (volvoConnectService.isEnabled() && cis.codigo_gps && (forceSync || isToday || existingCount < 2)) {
      syncInfo.attempted = true;
      try {
        const sRes = await volvoConnectService.syncHistoricalPositionsForDate(
          cis.id,
          cis.codigo_gps,
          cis.placa,
          fechaIso,
          forceSync
        );
        syncInfo.fetched = sRes.fetched;
        syncInfo.inserted = sRes.inserted;
      } catch (syncErr: any) {
        syncInfo.warning = syncErr.message || 'Volvo Connect en espera (se muestra historial local guardado).';
      }
    }

    const ptsRes = await query(
      `SELECT
         id, latitud, longitud, velocidad_kmh, rumbo, altitud, odometro_km,
         combustible_pct, estado_motor, trigger_type, fecha_hora,
         TO_CHAR(fecha_hora AT TIME ZONE 'America/Lima', 'HH24:MI:SS') as hora_local
       FROM cisterna_posiciones_historial
       WHERE cisterna_id = $1
         AND TO_CHAR(fecha_hora AT TIME ZONE 'America/Lima', 'YYYY-MM-DD') = $2
       ORDER BY fecha_hora ASC`,
      [cisternaId, fechaIso]
    );

    const rawPts = ptsRes.rows.map((r: any) => ({
      id: r.id,
      latitud: parseFloat(r.latitud),
      longitud: parseFloat(r.longitud),
      velocidad_kmh: parseFloat(r.velocidad_kmh) || 0,
      rumbo: parseFloat(r.rumbo) || 0,
      altitud: r.altitud !== null ? parseFloat(r.altitud) : null,
      odometro_km: r.odometro_km !== null ? parseFloat(r.odometro_km) : null,
      combustible_pct: r.combustible_pct !== null ? parseFloat(r.combustible_pct) : null,
      estado_motor: r.estado_motor || 'OFF',
      trigger_type: r.trigger_type || 'POSITION',
      fecha_hora: r.fecha_hora,
      hora_local: r.hora_local,
    }));

    // Calcular distancia recorrida, rumbo faltante, velocidad máxima y duración
    let haversineTotalKm = 0;
    let maxSpeed = 0;
    let firstOdo: number | null = null;
    let lastOdo: number | null = null;
    let lastFuel: number | null = null;

    for (let i = 0; i < rawPts.length; i++) {
      const p = rawPts[i];
      if (p.velocidad_kmh > maxSpeed) maxSpeed = p.velocidad_kmh;
      if (p.odometro_km !== null) {
        if (firstOdo === null) firstOdo = p.odometro_km;
        lastOdo = p.odometro_km;
      }
      if (p.combustible_pct !== null) lastFuel = p.combustible_pct;

      if (i > 0) {
        const prev = rawPts[i - 1];
        const segKm = haversineKm(prev.latitud, prev.longitud, p.latitud, p.longitud);
        if (segKm > 0.005 && segKm < 50) {
          haversineTotalKm += segKm;
          if (!p.rumbo) {
            p.rumbo = Math.round(computeBearingDeg(prev.latitud, prev.longitud, p.latitud, p.longitud));
          }
        }
      }
    }

    const odoDelta = firstOdo !== null && lastOdo !== null && lastOdo >= firstOdo ? lastOdo - firstOdo : 0;
    const distanciaKm = Number((odoDelta > 0.1 ? odoDelta : haversineTotalKm).toFixed(2));
    const duracionMin =
      rawPts.length >= 2
        ? Math.max(
            0,
            Math.round(
              (new Date(rawPts[rawPts.length - 1].fecha_hora).getTime() -
                new Date(rawPts[0].fecha_hora).getTime()) /
                60000
            )
          )
        : 0;

    res.json({
      success: true,
      cisterna: {
        id: cis.id,
        placa: cis.placa,
        marca_modelo: cis.marca_modelo,
        codigo_gps: cis.codigo_gps,
        enlace_gps_tracking: cis.enlace_gps_tracking,
      },
      fecha: fechaIso,
      syncInfo,
      resumen: {
        total_puntos: rawPts.length,
        distancia_km: distanciaKm,
        duracion_min: duracionMin,
        velocidad_max_kmh: Math.round(maxSpeed),
        hora_inicio: rawPts[0]?.hora_local || null,
        hora_fin: rawPts[rawPts.length - 1]?.hora_local || null,
        combustible_pct: lastFuel !== null ? Number(lastFuel.toFixed(1)) : null,
      },
      puntos: rawPts,
    });
  } catch (error: any) {
    console.error('Error consultando historial de posiciones GPS:', error);
    res.status(500).json({ message: 'Error consultando historial de posiciones GPS.', error: error.message });
  }
};

/**
 * Listar fechas disponibles que ya tienen historial GPS guardado en PostgreSQL para una cisterna
 */
export const getFechasHistorialCisterna = async (req: Request, res: Response) => {
  try {
    const cisternaId = parseInt(String(req.params.id || ''), 10);
    if (isNaN(cisternaId)) {
      return res.status(400).json({ message: 'ID de cisterna inválido.' });
    }
    const fechasRes = await query(
      `SELECT
         TO_CHAR(fecha_hora AT TIME ZONE 'America/Lima', 'YYYY-MM-DD') as fecha,
         COUNT(*) as puntos
       FROM cisterna_posiciones_historial
       WHERE cisterna_id = $1
       GROUP BY 1
       ORDER BY 1 DESC
       LIMIT 60`,
      [cisternaId]
    );
    res.json({
      success: true,
      fechas: fechasRes.rows.map((r: any) => ({
        fecha: r.fecha,
        puntos: parseInt(r.puntos, 10) || 0,
      })),
    });
  } catch (error: any) {
    console.error('Error listando fechas de historial GPS:', error);
    res.status(500).json({ message: 'Error listando fechas con historial GPS.', error: error.message });
  }
};

