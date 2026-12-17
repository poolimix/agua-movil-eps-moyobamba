import { Request, Response } from 'express';
import * as xlsx from 'xlsx';
import { query } from '../db';
import { getConfiguracion } from '../services/configuracion.service';

const ensureCalidadColumns = async () => {
  await query(`
    CREATE TABLE IF NOT EXISTS control_calidad (
      id SERIAL PRIMARY KEY,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
    ALTER TABLE control_calidad ADD COLUMN IF NOT EXISTS cloro_residual_ppm NUMERIC(5,2) DEFAULT 1.20;
    ALTER TABLE control_calidad ADD COLUMN IF NOT EXISTS cloro_recarga_ppm NUMERIC(5,2);
    ALTER TABLE control_calidad ADD COLUMN IF NOT EXISTS turbiedad_ntu NUMERIC(5,2) DEFAULT 1.50;
    ALTER TABLE control_calidad ADD COLUMN IF NOT EXISTS turbiedad_recarga_ntu NUMERIC(5,2);
    ALTER TABLE control_calidad ADD COLUMN IF NOT EXISTS surtidor VARCHAR(120) DEFAULT 'SAN MATEO';
    ALTER TABLE control_calidad ADD COLUMN IF NOT EXISTS hora_medicion VARCHAR(20);
    ALTER TABLE control_calidad ADD COLUMN IF NOT EXISTS ph NUMERIC(4,2) DEFAULT 7.20;
    ALTER TABLE control_calidad ADD COLUMN IF NOT EXISTS programacion_id INT REFERENCES programaciones(id) ON DELETE SET NULL;
    ALTER TABLE control_calidad ADD COLUMN IF NOT EXISTS cisterna_id INT REFERENCES cisternas(id) ON DELETE SET NULL;
    ALTER TABLE control_calidad ADD COLUMN IF NOT EXISTS conductor_id INT REFERENCES personal_operativo(id) ON DELETE SET NULL;
    ALTER TABLE control_calidad ADD COLUMN IF NOT EXISTS etapa_control TEXT DEFAULT 'CARGA';
    ALTER TABLE control_calidad ADD COLUMN IF NOT EXISTS conductor_nombre TEXT;
    ALTER TABLE control_calidad ADD COLUMN IF NOT EXISTS punto_muestreo TEXT DEFAULT 'CISTERNA_SALIDA';
    ALTER TABLE control_calidad ADD COLUMN IF NOT EXISTS sector TEXT;
    ALTER TABLE control_calidad ADD COLUMN IF NOT EXISTS aspecto_organoleptico TEXT DEFAULT 'LIMPIDO_INCOLORO';
    ALTER TABLE control_calidad ADD COLUMN IF NOT EXISTS conforme_sanitario BOOLEAN DEFAULT TRUE;
    ALTER TABLE control_calidad ADD COLUMN IF NOT EXISTS observaciones TEXT;
    ALTER TABLE control_calidad ADD COLUMN IF NOT EXISTS foto_muestra_url TEXT;
    ALTER TABLE control_calidad ADD COLUMN IF NOT EXISTS latitud NUMERIC(10, 8);
    ALTER TABLE control_calidad ADD COLUMN IF NOT EXISTS longitud NUMERIC(11, 8);
    ALTER TABLE control_calidad ADD COLUMN IF NOT EXISTS registrado_por VARCHAR(150) DEFAULT 'Operador / Supervisor';
    ALTER TABLE control_calidad ADD COLUMN IF NOT EXISTS fecha_hora TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
    ALTER TABLE control_calidad ADD COLUMN IF NOT EXISTS local_id VARCHAR(120);
  `).catch((e) => {
    console.warn('Auto-curación control_calidad:', e.message);
  });
};

export const getControlesCalidad = async (req: Request, res: Response) => {
  try {
    await ensureCalidadColumns();
    const { cisterna_id, programacion_id, fecha_inicio, fecha_fin, limit = 100, offset = 0 } = req.query;

    let sql = `
      SELECT 
        cc.*,
        c.placa as cisterna_placa,
        c.marca_modelo as cisterna_marca,
        c.capacidad_m3 as cisterna_capacidad,
        p.fecha as programacion_fecha,
        p.zona as programacion_zona
      FROM control_calidad cc
      LEFT JOIN cisternas c ON cc.cisterna_id = c.id
      LEFT JOIN programaciones p ON cc.programacion_id = p.id
      WHERE 1=1
    `;
    const params: any[] = [];
    let pIdx = 1;

    if (cisterna_id) {
      sql += ` AND cc.cisterna_id = $${pIdx++}`;
      params.push(cisterna_id);
    }
    if (programacion_id) {
      sql += ` AND cc.programacion_id = $${pIdx++}`;
      params.push(programacion_id);
    }
    if (fecha_inicio) {
      sql += ` AND cc.fecha_hora >= $${pIdx++}`;
      params.push(`${fecha_inicio} 00:00:00`);
    }
    if (fecha_fin) {
      sql += ` AND cc.fecha_hora <= $${pIdx++}`;
      params.push(`${fecha_fin} 23:59:59`);
    }

    sql += ` ORDER BY cc.fecha_hora DESC LIMIT $${pIdx++} OFFSET $${pIdx++}`;
    params.push(limit, offset);

    const result = await query(sql, params);
    res.json(result.rows);
  } catch (error: any) {
    console.error('Error al listar controles de calidad:', error);
    res.status(500).json({ message: 'Error interno al consultar controles de calidad', error: error.message });
  }
};

export const createControlCalidad = async (req: Request, res: Response) => {
  try {
    const {
      local_id,
      localId,
      programacion_id,
      cisterna_id,
      conductor_nombre,
      cloro_residual_ppm,
      cloro_recarga_ppm = null,
      turbiedad_ntu,
      turbiedad_recarga_ntu = null,
      surtidor = 'SAN MATEO',
      hora_medicion = null,
      fecha_hora = null,
      aspecto_organoleptico = 'Aceptable',
      etapa_control = 'CARGA', // 'CARGA', 'RUTA', 'ADICIONAL'
      punto_muestreo = 'Surtidor / Planta de Carga',
      sector = '',
      observaciones = '',
      foto_muestra_url = null,
      latitud = null,
      longitud = null,
      registrado_por = 'Operador / Supervisor'
    } = req.body;

    const finalLocalId = local_id || localId || null;

    const cloro = parseFloat(cloro_residual_ppm);
    const turbiedad = parseFloat(turbiedad_ntu);

    if (isNaN(cloro) || isNaN(turbiedad)) {
      return res.status(400).json({ message: 'Valores numéricos de Cloro (ppm) y Turbiedad (NTU) son obligatorios.' });
    }

    // Obtener límites sanitarios configurables (Turbiedad LMP, Cloro min-max)
    const config = await getConfiguracion();

    const cloroValido = cloro >= config.cloro_min_ppm && cloro <= config.cloro_max_ppm;
    const turbiedadValida = turbiedad <= config.turbiedad_max_ntu;
    const conforme = cloroValido && turbiedadValida;

    const finalCisternaId = cisterna_id && !isNaN(parseInt(String(cisterna_id), 10)) 
      ? parseInt(String(cisterna_id), 10) 
      : null;
    let finalProgId = programacion_id && !isNaN(parseInt(String(programacion_id), 10)) 
      ? parseInt(String(programacion_id), 10) 
      : null;

    // Si no se envió programacion_id pero sí cisterna, auto-vincular a la programación activa de la cisterna
    if (!finalProgId && finalCisternaId) {
      try {
        const progRes = await query(`
          SELECT id FROM programaciones 
          WHERE cisterna_id = $1 AND fecha >= CURRENT_DATE - INTERVAL '2 days'
          ORDER BY fecha DESC, id DESC LIMIT 1
        `, [finalCisternaId]);
        if (progRes.rows.length > 0) {
          finalProgId = progRes.rows[0].id;
        }
      } catch (err) {
        console.warn('No se pudo auto-vincular programación:', err);
      }
    }

    let finalConductor = conductor_nombre && String(conductor_nombre).trim() 
      ? String(conductor_nombre).trim() 
      : null;

    if (finalCisternaId && !finalConductor) {
      const cRes = await query(`
        SELECT CONCAT(p.nombres, ' ', p.apellidos) as chofer 
        FROM cisternas c 
        LEFT JOIN personal_operativo p ON c.conductor_habitual_id = p.id 
        WHERE c.id = $1
      `, [finalCisternaId]);
      if (cRes.rows[0]?.chofer && cRes.rows[0].chofer.trim()) {
        finalConductor = cRes.rows[0].chofer.trim();
      }
    }

    // Auto-curación de tabla y columnas en control_calidad si faltasen en producción
    await ensureCalidadColumns();

    if (finalLocalId) {
      const existingCal = await query('SELECT * FROM control_calidad WHERE local_id = $1 LIMIT 1', [finalLocalId]);
      if (existingCal.rows.length > 0) {
        return res.status(200).json({
          message: 'Control de calidad ya sincronizado previamente.',
          conforme_sanitario: existingCal.rows[0].conforme_sanitario,
          control: existingCal.rows[0],
        });
      }
    }

    const finalPuntoMuestreo = punto_muestreo
      ? String(punto_muestreo).trim()
      : (sector ? `Sector: ${String(sector).trim()}` : 'Surtidor / Planta de Carga');

    const parsedCloroRecarga = cloro_recarga_ppm !== null && cloro_recarga_ppm !== '' && !isNaN(parseFloat(String(cloro_recarga_ppm)))
      ? parseFloat(String(cloro_recarga_ppm))
      : null;
    const parsedTurbRecarga = turbiedad_recarga_ntu !== null && turbiedad_recarga_ntu !== '' && !isNaN(parseFloat(String(turbiedad_recarga_ntu)))
      ? parseFloat(String(turbiedad_recarga_ntu))
      : null;
    const finalFechaHora = fecha_hora ? String(fecha_hora).trim() : null;

    const result = await query(`
      INSERT INTO control_calidad (
        local_id, programacion_id, cisterna_id, conductor_nombre, cloro_residual_ppm, cloro_recarga_ppm,
        turbiedad_ntu, turbiedad_recarga_ntu, surtidor, hora_medicion,
        aspecto_organoleptico, conforme_sanitario, observaciones, 
        foto_muestra_url, latitud, longitud, registrado_por, etapa_control, punto_muestreo, sector, fecha_hora
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, COALESCE($21::timestamp, CURRENT_TIMESTAMP))
      RETURNING *
    `, [
      finalLocalId,
      finalProgId,
      finalCisternaId,
      finalConductor,
      cloro,
      parsedCloroRecarga,
      turbiedad,
      parsedTurbRecarga,
      surtidor ? String(surtidor).trim() : 'SAN MATEO',
      hora_medicion ? String(hora_medicion).trim() : null,
      aspecto_organoleptico || 'Aceptable',
      conforme,
      observaciones || '',
      foto_muestra_url || null,
      latitud || null,
      longitud || null,
      registrado_por || 'Operador / Supervisor',
      etapa_control || 'CARGA',
      finalPuntoMuestreo,
      sector ? String(sector).trim() : null,
      finalFechaHora
    ]);

    res.status(201).json({
      message: conforme 
        ? 'Control de calidad registrado conforme a la norma sanitaria.' 
        : '¡ALERTA SANITARIA! Parámetros fuera de rango (Cloro o Turbiedad no conformes).',
      conforme_sanitario: conforme,
      control: result.rows[0]
    });
  } catch (error: any) {
    console.error('Error al registrar control de calidad:', error);
    res.status(500).json({ 
      message: error.message || 'Error interno al registrar control de calidad', 
      error: error.message 
    });
  }
};

export const getCalidadStats = async (req: Request, res: Response) => {
  try {
    const statsRes = await query(`
      SELECT 
        COUNT(*) as total_controles,
        COUNT(CASE WHEN conforme_sanitario = true THEN 1 END) as conformes,
        COUNT(CASE WHEN conforme_sanitario = false THEN 1 END) as no_conformes,
        ROUND(AVG(cloro_residual_ppm)::numeric, 2) as promedio_cloro_ppm,
        ROUND(AVG(turbiedad_ntu)::numeric, 2) as promedio_turbiedad_ntu,
        MAX(fecha_hora) as ultima_medicion
      FROM control_calidad
    `);

    res.json(statsRes.rows[0]);
  } catch (error: any) {
    console.error('Error al obtener estadísticas de calidad:', error);
    res.status(500).json({ message: 'Error al obtener estadísticas de calidad', error: error.message });
  }
};

/**
 * Consultar planilla diaria de Cloro Residual y Turbidez para una fecha específica (YYYY-MM-DD)
 */
export const getPlanillaDiariaCalidad = async (req: Request, res: Response) => {
  try {
    await ensureCalidadColumns();
    const fecha = String(req.query.fecha || '').trim().slice(0, 10);
    if (!fecha || !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
      return res.status(400).json({ message: 'Debe indicar una fecha válida (YYYY-MM-DD).' });
    }

    const result = await query(
      `SELECT * FROM control_calidad
       WHERE TO_CHAR(fecha_hora, 'YYYY-MM-DD') = $1
       ORDER BY id ASC`,
      [fecha]
    );

    res.json({
      fecha,
      registros: result.rows,
    });
  } catch (error: any) {
    console.error('Error consultando planilla diaria de calidad:', error);
    res.status(500).json({ message: 'Error consultando planilla diaria', error: error.message });
  }
};

/**
 * Guardar o actualizar en lote la Planilla Diaria de Cloro Residual y Turbidez (fechas anteriores hasta hoy)
 * Sin campo de firma del responsable.
 */
export const savePlanillaDiariaCalidad = async (req: Request, res: Response) => {
  try {
    await ensureCalidadColumns();
    const { fecha, surtidor = 'SAN MATEO', controlador_campo = 'CARLOS MANUEL DEL AGUILA RIVA', cisterna_id = null, filas = [] } = req.body;

    const fechaStr = String(fecha || '').trim().slice(0, 10);
    if (!fechaStr || !/^\d{4}-\d{2}-\d{2}$/.test(fechaStr)) {
      return res.status(400).json({ message: 'Debe seleccionar una fecha válida (YYYY-MM-DD).' });
    }

    if (!Array.isArray(filas) || filas.length === 0) {
      return res.status(400).json({ message: 'Debe ingresar al menos un sector en la planilla.' });
    }

    const config = await getConfiguracion();
    const guardados: any[] = [];

    for (const fila of filas) {
      const sectorNombre = String(fila.sector || '').trim();
      if (!sectorNombre) continue;

      const cloroDescarga = parseFloat(String(fila.cloro_descarga ?? fila.cloro_residual_ppm ?? ''));
      const cloroRecarga = parseFloat(String(fila.cloro_recarga ?? fila.cloro_recarga_ppm ?? ''));
      const turbEntrega = parseFloat(String(fila.turbiedad_entrega ?? fila.turbiedad_ntu ?? ''));
      const turbRecarga = parseFloat(String(fila.turbiedad_recarga ?? fila.turbiedad_recarga_ntu ?? ''));

      // Saltar filas completamente vacías
      if (isNaN(cloroDescarga) && isNaN(cloroRecarga) && isNaN(turbEntrega) && isNaN(turbRecarga)) {
        continue;
      }

      const finalCloro = !isNaN(cloroDescarga) ? cloroDescarga : (!isNaN(cloroRecarga) ? cloroRecarga : 0);
      const finalCloroRecarga = !isNaN(cloroRecarga) ? cloroRecarga : null;
      const finalTurb = !isNaN(turbEntrega) ? turbEntrega : (!isNaN(turbRecarga) ? turbRecarga : 0);
      const finalTurbRecarga = !isNaN(turbRecarga) ? turbRecarga : null;

      // Según formato oficial: LMP Cloro (0.5 a 5.0 mg/L) y VMP Turbidez (<= 5.00 UNT)
      const cloroMaxLmp = Math.max(5.0, Number(config.cloro_max_ppm) || 5.0);
      const cloroOk = finalCloro >= (Number(config.cloro_min_ppm) || 0.5) && finalCloro <= cloroMaxLmp;
      const turbOk = finalTurb <= (Number(config.turbiedad_max_ntu) || 5.0);
      const conforme = cloroOk && turbOk;

      const horaClean = String(fila.hora || '08:00').trim();
      const horaMatch = horaClean.match(/^(\d{1,2}):(\d{2})/);
      const horaIso = horaMatch
        ? `${horaMatch[1].padStart(2, '0')}:${horaMatch[2]}:00`
        : '08:00:00';
      const fechaHoraTs = `${fechaStr} ${horaIso}`;

      const operador = String(fila.operador || controlador_campo || 'CARLOS MANUEL DEL AGUILA RIVA').trim();
      const surtidorRow = String(fila.surtidor || surtidor || 'SAN MATEO').trim();
      const obs = String(fila.observaciones || '').trim();
      const localKey = `planilla-${fechaStr}-${sectorNombre.toUpperCase().replace(/\s+/g, '_')}`;

      // Actualizar si ya existe (por id o por fecha + sector)
      let existingId: number | null = fila.id ? Number(fila.id) : null;
      if (!existingId) {
        const exRes = await query(
          `SELECT id FROM control_calidad
           WHERE local_id = $1 OR (TO_CHAR(fecha_hora, 'YYYY-MM-DD') = $2 AND UPPER(TRIM(COALESCE(sector, ''))) = UPPER(TRIM($3)))
           LIMIT 1`,
          [localKey, fechaStr, sectorNombre]
        );
        if (exRes.rows.length > 0) existingId = exRes.rows[0].id;
      }

      if (existingId) {
        const upd = await query(
          `UPDATE control_calidad
           SET cloro_residual_ppm = $1,
               cloro_recarga_ppm = $2,
               turbiedad_ntu = $3,
               turbiedad_recarga_ntu = $4,
               surtidor = $5,
               hora_medicion = $6,
               sector = $7,
               conductor_nombre = $8,
               registrado_por = $9,
               observaciones = $10,
               conforme_sanitario = $11,
               punto_muestreo = $12,
               etapa_control = 'RUTA',
               fecha_hora = $13::timestamp,
               cisterna_id = COALESCE($14, cisterna_id)
           WHERE id = $15
           RETURNING *`,
          [
            finalCloro,
            finalCloroRecarga,
            finalTurb,
            finalTurbRecarga,
            surtidorRow,
            horaClean,
            sectorNombre,
            operador,
            controlador_campo || operador,
            obs,
            conforme,
            `Surtidor ${surtidorRow} -> ${sectorNombre}`,
            fechaHoraTs,
            cisterna_id ? Number(cisterna_id) : null,
            existingId,
          ]
        );
        if (upd.rows[0]) guardados.push(upd.rows[0]);
      } else {
        const ins = await query(
          `INSERT INTO control_calidad (
             local_id, cisterna_id, conductor_nombre, cloro_residual_ppm, cloro_recarga_ppm,
             turbiedad_ntu, turbiedad_recarga_ntu, surtidor, hora_medicion,
             aspecto_organoleptico, conforme_sanitario, observaciones,
             registrado_por, etapa_control, punto_muestreo, sector, fecha_hora
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'Límpido / Incoloro',$10,$11,$12,'RUTA',$13,$14,$15::timestamp)
           RETURNING *`,
          [
            localKey,
            cisterna_id ? Number(cisterna_id) : null,
            operador,
            finalCloro,
            finalCloroRecarga,
            finalTurb,
            finalTurbRecarga,
            surtidorRow,
            horaClean,
            conforme,
            obs,
            controlador_campo || operador,
            `Surtidor ${surtidorRow} -> ${sectorNombre}`,
            sectorNombre,
            fechaHoraTs,
          ]
        );
        if (ins.rows[0]) guardados.push(ins.rows[0]);
      }
    }

    res.status(200).json({
      success: true,
      message: `✅ Planilla del ${fechaStr} guardada/actualizada (${guardados.length} sectores).`,
      fecha: fechaStr,
      count: guardados.length,
      registros: guardados,
    });
  } catch (error: any) {
    console.error('Error guardando planilla diaria de calidad:', error);
    res.status(500).json({ message: 'Error al guardar planilla diaria', error: error.message });
  }
};

export const updateControlCalidad = async (req: Request, res: Response) => {
  try {
    await ensureCalidadColumns();
    const id = parseInt(String(req.params.id), 10);
    const {
      cloro_residual_ppm,
      cloro_recarga_ppm,
      turbiedad_ntu,
      turbiedad_recarga_ntu,
      surtidor,
      hora_medicion,
      sector,
      conductor_nombre,
      registrado_por,
      observaciones,
      fecha_hora,
    } = req.body;

    const cloro = parseFloat(String(cloro_residual_ppm));
    const turb = parseFloat(String(turbiedad_ntu));
    const config = await getConfiguracion();
    const cloroMaxLmp = Math.max(5.0, Number(config.cloro_max_ppm) || 5.0);
    const conforme =
      !isNaN(cloro) && !isNaN(turb)
        ? cloro >= (Number(config.cloro_min_ppm) || 0.5) && cloro <= cloroMaxLmp && turb <= (Number(config.turbiedad_max_ntu) || 5.0)
        : true;

    const result = await query(
      `UPDATE control_calidad
       SET cloro_residual_ppm = COALESCE($1, cloro_residual_ppm),
           cloro_recarga_ppm = $2,
           turbiedad_ntu = COALESCE($3, turbiedad_ntu),
           turbiedad_recarga_ntu = $4,
           surtidor = COALESCE($5, surtidor),
           hora_medicion = COALESCE($6, hora_medicion),
           sector = COALESCE($7, sector),
           conductor_nombre = COALESCE($8, conductor_nombre),
           registrado_por = COALESCE($9, registrado_por),
           observaciones = COALESCE($10, observaciones),
           conforme_sanitario = $11,
           fecha_hora = COALESCE($12::timestamp, fecha_hora)
       WHERE id = $13
       RETURNING *`,
      [
        !isNaN(cloro) ? cloro : null,
        cloro_recarga_ppm !== undefined && cloro_recarga_ppm !== '' ? parseFloat(String(cloro_recarga_ppm)) : null,
        !isNaN(turb) ? turb : null,
        turbiedad_recarga_ntu !== undefined && turbiedad_recarga_ntu !== '' ? parseFloat(String(turbiedad_recarga_ntu)) : null,
        surtidor || null,
        hora_medicion || null,
        sector || null,
        conductor_nombre || null,
        registrado_por || null,
        observaciones ?? null,
        conforme,
        fecha_hora || null,
        id,
      ]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ message: 'Registro de calidad no encontrado.' });
    }

    res.json({ success: true, message: '✅ Control de calidad actualizado.', control: result.rows[0] });
  } catch (error: any) {
    console.error('Error actualizando control de calidad:', error);
    res.status(500).json({ message: 'Error al actualizar control de calidad', error: error.message });
  }
};

export const deleteControlCalidad = async (req: Request, res: Response) => {
  try {
    const id = parseInt(String(req.params.id), 10);
    const result = await query('DELETE FROM control_calidad WHERE id = $1 RETURNING id', [id]);
    if (result.rows.length === 0) {
      return res.status(404).json({ message: 'Registro de calidad no encontrado.' });
    }
    res.json({ success: true, message: '✅ Registro eliminado.', id });
  } catch (error: any) {
    console.error('Error eliminando control de calidad:', error);
    res.status(500).json({ message: 'Error al eliminar control de calidad', error: error.message });
  }
};

/**
 * Descargar plantilla oficial Excel (.xlsx) para carga masiva de Cloro Residual y Turbidez (sin firma)
 */
export const descargarPlantillaCalidadExcel = async (_req: Request, res: Response) => {
  try {
    const wb = xlsx.utils.book_new();

    const headers = [
      'FECHA',
      'HORA',
      'SECTOR',
      'SURTIDOR',
      'CLORO_RECARGA_MGL',
      'CLORO_DESCARGA_MGL',
      'TURBIDEZ_RECARGA_UNT',
      'TURBIDEZ_ENTREGA_UNT',
      'OPERADOR',
      'OBSERVACIONES',
    ];

    const ejemploRows = [
      ['2026-09-01', '08:40', 'BRISAS DEL MAYO', 'SAN MATEO', 2.90, 0.75, 2.90, 3.24, 'CARLOS MANUEL DEL AGUILA RIVA', ''],
      ['2026-09-01', '09:30', 'EUCALIPTO', 'SAN MATEO', 2.90, 0.70, 2.90, 3.24, 'CARLOS MANUEL DEL AGUILA RIVA', ''],
      ['2026-09-01', '11:20', 'SAN BORJA', 'SAN MATEO', 2.90, 0.69, 2.90, 1.75, 'CARLOS MANUEL DEL AGUILA RIVA', ''],
      ['2026-09-01', '11:50', 'SOL DE INDAÑE', 'SAN MATEO', 2.90, 0.67, 2.90, 1.75, 'CARLOS MANUEL DEL AGUILA RIVA', ''],
      ['2026-09-01', '14:30', 'SANTIAGO DE 8 VALLES', 'SAN MATEO', 2.90, 0.63, 2.90, 1.75, 'CARLOS MANUEL DEL AGUILA RIVA', ''],
    ];

    const ws = xlsx.utils.aoa_to_sheet([headers, ...ejemploRows]);
    ws['!cols'] = [
      { wch: 14 }, // FECHA
      { wch: 10 }, // HORA
      { wch: 24 }, // SECTOR
      { wch: 16 }, // SURTIDOR
      { wch: 20 }, // CLORO_RECARGA_MGL
      { wch: 20 }, // CLORO_DESCARGA_MGL
      { wch: 22 }, // TURBIDEZ_RECARGA_UNT
      { wch: 22 }, // TURBIDEZ_ENTREGA_UNT
      { wch: 30 }, // OPERADOR
      { wch: 26 }, // OBSERVACIONES
    ];
    xlsx.utils.book_append_sheet(wb, ws, 'CLORO_Y_TURBIDEZ');

    const instrucciones = [
      ['INSTRUCCIONES DE LLENADO - FORMATO DE CLORO RESIDUAL Y TURBIDEZ (EPS MOYOBAMBA)'],
      [''],
      ['1. No cambie los nombres de las columnas en la fila 1 de la hoja CLORO_Y_TURBIDEZ.'],
      ['2. FECHA: Puede ingresarla como YYYY-MM-DD (ej. 2026-09-01) o DD/MM/YYYY (ej. 01/09/2026). Puede agregar todos los días anteriores hasta hoy en el mismo archivo.'],
      ['3. HORA: Formato 24h (ej. 08:40, 14:30). Si se deja vacía se asignará 08:00.'],
      ['4. CLORO_RECARGA_MGL y CLORO_DESCARGA_MGL: Valores en mg/L Cl2 (LMP: 0.5 a 5.0 mg/L).'],
      ['5. TURBIDEZ_RECARGA_UNT y TURBIDEZ_ENTREGA_UNT: Valores en UNT (VMP: <= 5.00 UNT).'],
      ['6. Si vuelve a subir una FECHA y SECTOR que ya existía en el sistema, se actualizará automáticamente sin crear duplicados.'],
    ];
    const wsInfo = xlsx.utils.aoa_to_sheet(instrucciones);
    wsInfo['!cols'] = [{ wch: 110 }];
    xlsx.utils.book_append_sheet(wb, wsInfo, 'INSTRUCCIONES');

    const buffer = xlsx.write(wb, { type: 'buffer', bookType: 'xlsx' });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="PLANTILLA_CLORO_Y_TURBIDEZ_EPS_MOYOBAMBA.xlsx"');
    res.send(buffer);
  } catch (error: any) {
    console.error('Error generando plantilla Excel de calidad:', error);
    res.status(500).json({ message: 'No se pudo generar la plantilla Excel.', error: error.message });
  }
};

/**
 * Importar masivamente registros de Cloro Residual y Turbidez desde Excel (.xlsx / .xls)
 */
export const importarCalidadExcel = async (req: Request, res: Response) => {
  try {
    await ensureCalidadColumns();
    const file = (req as any).file;
    if (!file || !file.buffer) {
      return res.status(400).json({ message: 'Debe adjuntar un archivo Excel (.xlsx o .xls).' });
    }

    const wb = xlsx.read(file.buffer, { type: 'buffer' });
    const sheetName = wb.SheetNames.find((n) => n.toUpperCase().includes('CLORO')) || wb.SheetNames[0];
    if (!sheetName) {
      return res.status(400).json({ message: 'El archivo Excel no contiene hojas válidas.' });
    }

    const ws = wb.Sheets[sheetName];
    const aoa: any[][] = xlsx.utils.sheet_to_json(ws, { header: 1, defval: '' }) as any[][];
    let headerRowIdx = 0;
    for (let r = 0; r < Math.min(aoa.length, 12); r++) {
      const cells = (aoa[r] || []).map((c) => String(c || '').toUpperCase().trim());
      if (cells.some((c) => c === 'FECHA' || c === 'DATE') && cells.some((c) => c.includes('SECTOR') || c.includes('ZONA'))) {
        headerRowIdx = r;
        break;
      }
    }
    const rows: Record<string, any>[] = xlsx.utils.sheet_to_json(ws, { defval: '', range: headerRowIdx });
    if (!rows || rows.length === 0) {
      return res.status(400).json({ message: 'La hoja de Excel está vacía.' });
    }

    const parseFechaIso = (val: any): string | null => {
      if (val === null || val === undefined || val === '') return null;
      if (typeof val === 'number' && val > 20000) {
        // Fecha serial de Excel
        const d = xlsx.SSF.parse_date_code(val);
        if (d && d.y && d.m && d.d) {
          return `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}`;
        }
      }
      const s = String(val).trim();
      const isoMatch = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
      if (isoMatch) {
        return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
      }
      const dmyMatch = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
      if (dmyMatch) {
        return `${dmyMatch[3]}-${dmyMatch[2].padStart(2, '0')}-${dmyMatch[1].padStart(2, '0')}`;
      }
      return null;
    };

    const parseHora = (val: any): string => {
      if (val === null || val === undefined || val === '') return '08:00';
      if (typeof val === 'number' && val >= 0 && val < 1) {
        const totalMin = Math.round(val * 24 * 60);
        const hh = Math.floor(totalMin / 60) % 24;
        const mm = totalMin % 60;
        return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
      }
      const s = String(val).trim();
      const m = s.match(/^(\d{1,2}):(\d{2})/);
      if (m) return `${m[1].padStart(2, '0')}:${m[2]}`;
      return '08:00';
    };

    const parseNumOpt = (val: any): number | null => {
      if (val === null || val === undefined || String(val).trim() === '') return null;
      const n = parseFloat(String(val).replace(',', '.').replace(/[^0-9.-]/g, ''));
      return isNaN(n) ? null : n;
    };

    const getField = (row: Record<string, any>, candidates: string[]) => {
      const keys = Object.keys(row);
      for (const c of candidates) {
        const found = keys.find((k) => k.toUpperCase().replace(/[^A-Z0-9]/g, '') === c.replace(/[^A-Z0-9]/g, ''));
        if (found !== undefined && row[found] !== '') return row[found];
      }
      return '';
    };

    const config = await getConfiguracion();
    const cloroMin = Number(config.cloro_min_ppm) || 0.5;
    const cloroMax = Math.max(5.0, Number(config.cloro_max_ppm) || 5.0);
    const turbMax = Number(config.turbiedad_max_ntu) || 5.0;

    let insertedCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    const fechasSet = new Set<string>();

    for (const row of rows) {
      const fechaIso = parseFechaIso(getField(row, ['FECHA', 'DATE', 'DIA']));
      const sector = String(getField(row, ['SECTOR', 'ZONA', 'SECTORAAHH']) || '').trim();

      if (!fechaIso || !sector) {
        skippedCount++;
        continue;
      }

      const cloroRec = parseNumOpt(getField(row, ['CLORORECARGAMGL', 'CLORORECARGA', 'RECARGACLORO']));
      const cloroDesc = parseNumOpt(getField(row, ['CLORODESCARGAMGL', 'CLORODESCARGA', 'CLORORESIDUALPPM', 'DESCARGACLORO', 'CLORO']));
      const turbRec = parseNumOpt(getField(row, ['TURBIDEZRECARGAUNT', 'TURBIEDADRECARGAUNT', 'TURBRECARGAUNT', 'TURBIDEZRECARGA', 'PUNTODERECARGA']));
      const turbEnt = parseNumOpt(getField(row, ['TURBIDEZENTREGAUNT', 'TURBIEDADENTREGAUNT', 'TURBENTREGAUNT', 'TURBIDEZENTREGA', 'TURBIEDADNTU', 'PUNTODEENTREGA', 'TURBIDEZ', 'TURBIEDAD']));

      if (cloroRec === null && cloroDesc === null && turbRec === null && turbEnt === null) {
        skippedCount++;
        continue;
      }

      const finalCloro = cloroDesc !== null ? cloroDesc : (cloroRec !== null ? cloroRec : 0);
      const finalTurb = turbEnt !== null ? turbEnt : (turbRec !== null ? turbRec : 0);
      const conforme = finalCloro >= cloroMin && finalCloro <= cloroMax && finalTurb <= turbMax;

      const hora = parseHora(getField(row, ['HORA', 'TIME']));
      const surtidor = String(getField(row, ['SURTIDOR', 'FUENTE']) || 'SAN MATEO').trim() || 'SAN MATEO';
      const operador = String(getField(row, ['OPERADOR', 'NOMBREDELOPERADOR', 'CONTROLADOR', 'CONTROLADORDECAMPO']) || 'CARLOS MANUEL DEL AGUILA RIVA').trim();
      const observaciones = String(getField(row, ['OBSERVACIONES', 'OBS', 'NOTAS']) || '').trim();
      const fechaHoraTs = `${fechaIso} ${hora}:00`;
      const localKey = `planilla-${fechaIso}-${sector.toUpperCase().replace(/\s+/g, '_')}`;

      const exRes = await query(
        `SELECT id FROM control_calidad
         WHERE local_id = $1 OR (TO_CHAR(fecha_hora, 'YYYY-MM-DD') = $2 AND UPPER(TRIM(COALESCE(sector, ''))) = UPPER(TRIM($3)))
         LIMIT 1`,
        [localKey, fechaIso, sector]
      );

      if (exRes.rows.length > 0) {
        await query(
          `UPDATE control_calidad
           SET cloro_residual_ppm = $1,
               cloro_recarga_ppm = $2,
               turbiedad_ntu = $3,
               turbiedad_recarga_ntu = $4,
               surtidor = $5,
               hora_medicion = $6,
               sector = $7,
               conductor_nombre = $8,
               registrado_por = $9,
               observaciones = $10,
               conforme_sanitario = $11,
               punto_muestreo = $12,
               etapa_control = 'RUTA',
               fecha_hora = $13::timestamp
           WHERE id = $14`,
          [
            finalCloro,
            cloroRec,
            finalTurb,
            turbRec,
            surtidor,
            hora,
            sector,
            operador,
            operador,
            observaciones,
            conforme,
            `Surtidor ${surtidor} -> ${sector}`,
            fechaHoraTs,
            exRes.rows[0].id,
          ]
        );
        updatedCount++;
      } else {
        await query(
          `INSERT INTO control_calidad (
             local_id, conductor_nombre, cloro_residual_ppm, cloro_recarga_ppm,
             turbiedad_ntu, turbiedad_recarga_ntu, surtidor, hora_medicion,
             aspecto_organoleptico, conforme_sanitario, observaciones,
             registrado_por, etapa_control, punto_muestreo, sector, fecha_hora
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'Límpido / Incoloro',$9,$10,$11,'RUTA',$12,$13,$14::timestamp)`,
          [
            localKey,
            operador,
            finalCloro,
            cloroRec,
            finalTurb,
            turbRec,
            surtidor,
            hora,
            conforme,
            observaciones,
            operador,
            `Surtidor ${surtidor} -> ${sector}`,
            sector,
            fechaHoraTs,
          ]
        );
        insertedCount++;
      }

      fechasSet.add(fechaIso);
    }

    res.json({
      success: true,
      message: `✅ Importación completada: ${insertedCount} nuevos y ${updatedCount} actualizados en ${fechasSet.size} fecha(s).${skippedCount > 0 ? ` (${skippedCount} filas vacías omitidas)` : ''}`,
      insertedCount,
      updatedCount,
      skippedCount,
      fechasCount: fechasSet.size,
    });
  } catch (error: any) {
    console.error('Error importando Excel de calidad:', error);
    res.status(500).json({ message: error.message || 'Error al importar el archivo Excel.', error: error.message });
  }
};
