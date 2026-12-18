import { Request, Response } from 'express';
import { query } from '../db';
import { getConfiguracion } from '../services/configuracion.service';
import { getEjecucionPresupuestal, getMatrizConvenioConfig } from '../services/presupuesto.service';

export const getStats = async (req: Request, res: Response) => {
  try {
    const { fecha_inicio, fecha_fin, anio } = req.query as { fecha_inicio?: string; fecha_fin?: string; anio?: string };

    const parsedAnio = anio ? parseInt(String(anio), 10) : NaN;
    const anioFromFecha = fecha_inicio && /^\d{4}/.test(fecha_inicio) ? parseInt(fecha_inicio.slice(0, 4), 10) : NaN;
    const anioFiscal = !isNaN(parsedAnio)
      ? parsedAnio
      : !isNaN(anioFromFecha)
      ? anioFromFecha
      : new Date().getFullYear();

    // Si no hay rango manual, filtrar automáticamente por el Año Fiscal seleccionado (YYYY-01-01 a YYYY-12-31)
    const isManualDateFilter = Boolean(fecha_inicio || fecha_fin);
    const effectiveStart = fecha_inicio || (!fecha_fin ? `${anioFiscal}-01-01` : undefined);
    const effectiveEnd = fecha_fin || (!fecha_inicio ? `${anioFiscal}-12-31` : undefined);

    const deliveryDateExpr = `COALESCE(NULLIF(SUBSTRING(COALESCE(fecha_asignada::text, '') FROM 1 FOR 10), ''), TO_CHAR(fecha_hora, 'YYYY-MM-DD'))`;
    const deliveryDateExprE = `COALESCE(NULLIF(SUBSTRING(COALESCE(e.fecha_asignada::text, '') FROM 1 FOR 10), ''), TO_CHAR(e.fecha_hora, 'YYYY-MM-DD'))`;

    let entregasWhere = '';
    let entregasWhereE = '';
    let calidadWhere = '';
    let calidadWhereCC = '';
    let valesWhere = '';
    const paramsEntregas: any[] = [];
    const paramsCalidad: any[] = [];
    const paramsVales: any[] = [];

    if (effectiveStart && effectiveEnd) {
      entregasWhere = `WHERE ${deliveryDateExpr} >= $1 AND ${deliveryDateExpr} <= $2`;
      entregasWhereE = `WHERE ${deliveryDateExprE} >= $1 AND ${deliveryDateExprE} <= $2`;
      calidadWhere = `WHERE TO_CHAR(fecha_hora, 'YYYY-MM-DD') >= $1 AND TO_CHAR(fecha_hora, 'YYYY-MM-DD') <= $2`;
      calidadWhereCC = `WHERE TO_CHAR(cc.fecha_hora, 'YYYY-MM-DD') >= $1 AND TO_CHAR(cc.fecha_hora, 'YYYY-MM-DD') <= $2`;
      valesWhere = 'WHERE created_at >= $1 AND created_at <= $2';
      paramsEntregas.push(effectiveStart, effectiveEnd);
      paramsCalidad.push(effectiveStart, effectiveEnd);
      paramsVales.push(`${effectiveStart} 00:00:00`, `${effectiveEnd} 23:59:59`);
    } else if (effectiveStart) {
      entregasWhere = `WHERE ${deliveryDateExpr} >= $1`;
      entregasWhereE = `WHERE ${deliveryDateExprE} >= $1`;
      calidadWhere = `WHERE TO_CHAR(fecha_hora, 'YYYY-MM-DD') >= $1`;
      calidadWhereCC = `WHERE TO_CHAR(cc.fecha_hora, 'YYYY-MM-DD') >= $1`;
      valesWhere = 'WHERE created_at >= $1';
      paramsEntregas.push(effectiveStart);
      paramsCalidad.push(effectiveStart);
      paramsVales.push(`${effectiveStart} 00:00:00`);
    } else if (effectiveEnd) {
      entregasWhere = `WHERE ${deliveryDateExpr} <= $1`;
      entregasWhereE = `WHERE ${deliveryDateExprE} <= $1`;
      calidadWhere = `WHERE TO_CHAR(fecha_hora, 'YYYY-MM-DD') <= $1`;
      calidadWhereCC = `WHERE TO_CHAR(cc.fecha_hora, 'YYYY-MM-DD') <= $1`;
      valesWhere = 'WHERE created_at <= $1';
      paramsEntregas.push(effectiveEnd);
      paramsCalidad.push(effectiveEnd);
      paramsVales.push(`${effectiveEnd} 23:59:59`);
    }

    // 1. Conteo de beneficiarios y miembros de familia
    const beneficiariosRes = await query(`
      SELECT 
        COUNT(*) as total,
        COALESCE(SUM(num_miembros), 0) as total_personas
      FROM beneficiarios
    `);

    // 2. Programaciones activas
    const programacionesRes = await query(`
      SELECT 
        COUNT(*) as total,
        COUNT(CASE WHEN estado = 'Activa' THEN 1 END) as activas,
        COUNT(CASE WHEN estado = 'Completada' THEN 1 END) as completadas
      FROM programaciones
    `);

    // 3. Entregas de agua y volumen fiscalizado con filtro de fechas
    const entregasSql = `
      SELECT 
        COUNT(*) as total, 
        COALESCE(SUM(e.litros_entregados), 0) as total_litros,
        COUNT(DISTINCT e.beneficiario_id) as familias_atendidas,
        COALESCE((
          SELECT SUM(b2.num_miembros)
          FROM beneficiarios b2
          WHERE b2.id IN (
            SELECT DISTINCT e2.beneficiario_id
            FROM entregas_agua e2
            ${entregasWhereE.replace(/\be\./g, 'e2.')}
          )
        ), 0) as poblacion_beneficiada,
        MIN(${deliveryDateExprE}) as fecha_min,
        MAX(${deliveryDateExprE}) as fecha_max,
        MAX(CASE WHEN e.lote_deposito_id LIKE 'IMP-HIST-%' THEN ${deliveryDateExprE} END) as fecha_max_regularizada
      FROM entregas_agua e
      LEFT JOIN beneficiarios b ON e.beneficiario_id = b.id
      ${entregasWhereE}
    `;
    const entregasRes = await query(entregasSql, paramsEntregas);

    // 4. Estadísticas de Vales de Consumo con filtro
    let valesStats = { total_vales: 0, entregados: 0, pendientes: 0, anulados: 0, tasa_canje: 0 };
    try {
      const valesRes = await query(`
        SELECT 
          COUNT(*) as total_vales,
          COUNT(CASE WHEN estado IN ('CANJEADO', 'ENTREGADO') THEN 1 END) as entregados,
          COUNT(CASE WHEN estado IN ('PENDIENTE', 'EMITIDO') THEN 1 END) as pendientes,
          COUNT(CASE WHEN estado = 'ANULADO' THEN 1 END) as anulados
        FROM vales_entrega
        ${valesWhere}
      `, paramsVales);
      if (valesRes.rows.length > 0) {
        const totalV = parseInt(valesRes.rows[0].total_vales, 10) || 0;
        const canjeados = parseInt(valesRes.rows[0].entregados, 10) || 0;
        valesStats = {
          total_vales: totalV,
          entregados: canjeados,
          pendientes: parseInt(valesRes.rows[0].pendientes, 10) || 0,
          anulados: parseInt(valesRes.rows[0].anulados, 10) || 0,
          tasa_canje: totalV > 0 ? Math.round((canjeados / totalV) * 100) : 0
        };
      }
    } catch (e) {
      console.warn('Vales table query skipped or empty:', e);
    }

    // 5. Estadísticas de Control de Calidad del Agua con filtro estricto de fechas
    let calidadStats = {
      total_controles: 0,
      conformes: 0,
      no_conformes: 0,
      promedio_cloro_ppm: 0,
      promedio_cloro_recarga_ppm: 0,
      promedio_turbiedad_ntu: 0,
      promedio_turbiedad_recarga_ntu: 0,
      cumplimiento_pct: 0,
      ultima_medicion: null as any,
      fecha_min: null as string | null,
      fecha_max: null as string | null,
    };
    try {
      const calRes = await query(`
        SELECT 
          COUNT(*) as total_controles,
          COUNT(CASE WHEN conforme_sanitario = true THEN 1 END) as conformes,
          COUNT(CASE WHEN conforme_sanitario = false THEN 1 END) as no_conformes,
          ROUND(AVG(cloro_residual_ppm)::numeric, 2) as promedio_cloro_ppm,
          ROUND(AVG(cloro_recarga_ppm)::numeric, 2) as promedio_cloro_recarga_ppm,
          ROUND(AVG(turbiedad_ntu)::numeric, 2) as promedio_turbiedad_ntu,
          ROUND(AVG(turbiedad_recarga_ntu)::numeric, 2) as promedio_turbiedad_recarga_ntu,
          MAX(fecha_hora) as ultima_medicion,
          MIN(TO_CHAR(fecha_hora, 'YYYY-MM-DD')) as fecha_min,
          MAX(TO_CHAR(fecha_hora, 'YYYY-MM-DD')) as fecha_max
        FROM control_calidad
        ${calidadWhere}
      `, paramsCalidad);
      if (calRes.rows.length > 0 && parseInt(calRes.rows[0].total_controles, 10) > 0) {
        const tot = parseInt(calRes.rows[0].total_controles, 10);
        const conf = parseInt(calRes.rows[0].conformes, 10);
        calidadStats = {
          total_controles: tot,
          conformes: conf,
          no_conformes: parseInt(calRes.rows[0].no_conformes, 10),
          promedio_cloro_ppm: parseFloat(calRes.rows[0].promedio_cloro_ppm) || 0,
          promedio_cloro_recarga_ppm: parseFloat(calRes.rows[0].promedio_cloro_recarga_ppm) || 0,
          promedio_turbiedad_ntu: parseFloat(calRes.rows[0].promedio_turbiedad_ntu) || 0,
          promedio_turbiedad_recarga_ntu: parseFloat(calRes.rows[0].promedio_turbiedad_recarga_ntu) || 0,
          cumplimiento_pct: tot > 0 ? Math.round((conf / tot) * 100) : 0,
          ultima_medicion: calRes.rows[0].ultima_medicion,
          fecha_min: calRes.rows[0].fecha_min || null,
          fecha_max: calRes.rows[0].fecha_max || null,
        };
      }
    } catch (e) {
      console.warn('Calidad table query skipped or empty:', e);
    }

    // 6. Estado de la Flota de Cisternas con Ubicaciones GPS
    let flotaStats = { total: 0, operativas: 0, capacidad_total_litros: 0, cisternas: [] as any[] };
    try {
      const cisRes = await query(`
        SELECT 
          COUNT(*) as total,
          COUNT(CASE WHEN estado = 'OPERATIVO' THEN 1 END) as operativas,
          COALESCE(SUM(capacidad_litros), 0) as capacidad_total
        FROM cisternas
      `);
      const cisListRes = await query(`
        SELECT 
          c.id,
          c.placa,
          c.marca_modelo,
          c.capacidad_m3,
          c.capacidad_litros,
          c.estado,
          c.codigo_gps,
          c.latitud_actual,
          c.longitud_actual,
          c.enlace_gps_tracking,
          c.ultima_actualizacion_gps,
          CONCAT(p.nombres, ' ', p.apellidos) as conductor_habitual_nombre,
          p.telefono as conductor_habitual_telefono
        FROM cisternas c
        LEFT JOIN personal_operativo p ON c.conductor_habitual_id = p.id
        ORDER BY c.id ASC
      `);
      if (cisRes.rows.length > 0) {
        flotaStats = {
          total: parseInt(cisRes.rows[0].total, 10) || 0,
          operativas: parseInt(cisRes.rows[0].operativas, 10) || 0,
          capacidad_total_litros: parseFloat(cisRes.rows[0].capacidad_total) || 0,
          cisternas: cisListRes.rows
        };
      }
    } catch (e) {
      console.warn('Cisternas query skipped:', e);
    }

    // 7. Desglose y Cumplimiento por Sector (Semanal vs Mensual)
    const config = await getConfiguracion();
    let sectoresData: any[] = [];
    let sectoresSemanal: any[] = [];
    let sectoresMensual: any[] = [];

    try {
      // Consulta general por sectores (con filtros si existen)
      let secSql = `
        SELECT 
          COALESCE(s.nombre, b.sector_aahh, b.sector, 'Sol de Indañe') as sector_nombre,
          COALESCE(SUM(e.litros_entregados), 0) as litros_entregados,
          COUNT(DISTINCT e.id) as total_entregas,
          COUNT(DISTINCT b.id) as total_beneficiarios,
          COALESCE(MAX(s.meta_semanal_litros), 25000) as meta_litros
        FROM beneficiarios b
        LEFT JOIN entregas_agua e ON e.beneficiario_id = b.id
      `;

      const secParams: any[] = [];
      let secDateJoinCond = '';
      if (effectiveStart && effectiveEnd) {
        secDateJoinCond = ` AND ${deliveryDateExprE} >= $1 AND ${deliveryDateExprE} <= $2 `;
        secParams.push(effectiveStart, effectiveEnd);
      } else if (effectiveStart) {
        secDateJoinCond = ` AND ${deliveryDateExprE} >= $1 `;
        secParams.push(effectiveStart);
      } else if (effectiveEnd) {
        secDateJoinCond = ` AND ${deliveryDateExprE} <= $1 `;
        secParams.push(effectiveEnd);
      }
      secSql += secDateJoinCond;

      secSql += `
        LEFT JOIN sectores s ON (s.nombre = b.sector_aahh OR s.nombre = b.sector)
        GROUP BY COALESCE(s.nombre, b.sector_aahh, b.sector, 'Sol de Indañe')
        ORDER BY litros_entregados DESC, total_beneficiarios DESC
        LIMIT 8
      `;

      const secRes = await query(secSql, secParams);
      sectoresData = secRes.rows.map(r => {
        const litros = parseFloat(r.litros_entregados) || 0;
        const meta = parseFloat(r.meta_litros) || 25000;
        return {
          sector_nombre: r.sector_nombre,
          litros_entregados: litros,
          m3_entregados: Number((litros / 1000).toFixed(2)),
          total_entregas: parseInt(r.total_entregas, 10) || 0,
          total_beneficiarios: parseInt(r.total_beneficiarios, 10) || 0,
          meta_litros: meta,
          meta_m3: Number((meta / 1000).toFixed(2)),
          cumplimiento_pct: Math.min(100, Math.round((litros / (meta || 1)) * 100))
        };
      });

      // Vista Semanal Específica (si hay filtro de fechas manual, respeta estrictamente el rango seleccionado)
      const secSemCond = isManualDateFilter
        ? secDateJoinCond.replace(/^\s*AND\s+/i, '')
        : `e.fecha_hora >= NOW() - INTERVAL '7 days'${secDateJoinCond}`;
      const secSemRes = await query(`
        SELECT 
          COALESCE(s.nombre, b.sector_aahh, b.sector, 'Sol de Indañe') as sector_nombre,
          COALESCE(SUM(CASE WHEN ${secSemCond} THEN e.litros_entregados ELSE 0 END), 0) as litros_semana,
          COUNT(DISTINCT CASE WHEN ${secSemCond} THEN e.id END) as entregas_semana,
          COUNT(DISTINCT b.id) as total_beneficiarios,
          COALESCE(SUM(b.num_miembros * ${config.dotacion_semanal_por_habitante}), 25000) as meta_semana_litros
        FROM beneficiarios b
        LEFT JOIN entregas_agua e ON e.beneficiario_id = b.id
        LEFT JOIN sectores s ON (s.nombre = b.sector_aahh OR s.nombre = b.sector)
        GROUP BY COALESCE(s.nombre, b.sector_aahh, b.sector, 'Sol de Indañe')
        ORDER BY litros_semana DESC, total_beneficiarios DESC
        LIMIT 8
      `, secParams);
      sectoresSemanal = secSemRes.rows.map(r => {
        const litros = parseFloat(r.litros_semana) || 0;
        const meta = parseFloat(r.meta_semana_litros) || 25000;
        return {
          sector_nombre: r.sector_nombre,
          litros_entregados: litros,
          m3_entregados: Number((litros / 1000).toFixed(2)),
          meta_litros: meta,
          meta_m3: Number((meta / 1000).toFixed(2)),
          total_beneficiarios: parseInt(r.total_beneficiarios, 10) || 0,
          cumplimiento_pct: Math.min(100, Math.round((litros / (meta || 1)) * 100))
        };
      });

      // Vista Mensual Específica (si hay filtro de fechas manual, respeta estrictamente el rango seleccionado)
      const secMesCond = isManualDateFilter
        ? secDateJoinCond.replace(/^\s*AND\s+/i, '')
        : `e.fecha_hora >= NOW() - INTERVAL '30 days'${secDateJoinCond}`;
      const secMesRes = await query(`
        SELECT 
          COALESCE(s.nombre, b.sector_aahh, b.sector, 'Sol de Indañe') as sector_nombre,
          COALESCE(SUM(CASE WHEN ${secMesCond} THEN e.litros_entregados ELSE 0 END), 0) as litros_mes,
          COUNT(DISTINCT CASE WHEN ${secMesCond} THEN e.id END) as entregas_mes,
          COUNT(DISTINCT b.id) as total_beneficiarios,
          COALESCE(SUM(b.num_miembros * ${config.dotacion_semanal_por_habitante} * 4), 100000) as meta_mes_litros
        FROM beneficiarios b
        LEFT JOIN entregas_agua e ON e.beneficiario_id = b.id
        LEFT JOIN sectores s ON (s.nombre = b.sector_aahh OR s.nombre = b.sector)
        GROUP BY COALESCE(s.nombre, b.sector_aahh, b.sector, 'Sol de Indañe')
        ORDER BY litros_mes DESC, total_beneficiarios DESC
        LIMIT 8
      `, secParams);
      sectoresMensual = secMesRes.rows.map(r => {
        const litros = parseFloat(r.litros_mes) || 0;
        const meta = parseFloat(r.meta_mes_litros) || 100000;
        return {
          sector_nombre: r.sector_nombre,
          litros_entregados: litros,
          m3_entregados: Number((litros / 1000).toFixed(2)),
          meta_litros: meta,
          meta_m3: Number((meta / 1000).toFixed(2)),
          total_beneficiarios: parseInt(r.total_beneficiarios, 10) || 0,
          cumplimiento_pct: Math.min(100, Math.round((litros / (meta || 1)) * 100))
        };
      });
    } catch (e) {
      console.warn('Sectores stats query error:', e);
    }

    // 8. Tendencia Temporal de Entregas (últimos 31 días activos dentro del filtro)
    let tendenciaData: any[] = [];
    try {
      const tenRes = await query(`
        SELECT fecha_raw, fecha_label, litros, entregas FROM (
          SELECT 
            ${deliveryDateExpr} as fecha_raw,
            TO_CHAR((${deliveryDateExpr})::date, 'DD Mon') as fecha_label,
            COALESCE(SUM(litros_entregados), 0) as litros,
            COUNT(*) as entregas
          FROM entregas_agua
          ${entregasWhere}
          GROUP BY 1, 2
          ORDER BY fecha_raw DESC
          LIMIT 31
        ) recent_days
        ORDER BY fecha_raw ASC
      `, paramsEntregas);
      tendenciaData = tenRes.rows.map(r => ({
        fecha_raw: r.fecha_raw,
        fecha: r.fecha_label,
        litros: parseFloat(r.litros) || 0,
        entregas: parseInt(r.entregas, 10) || 0
      }));
    } catch (e) {
      console.warn('Tendencia query error:', e);
    }

    // 9. Serie Diaria y Histórico de Calidad (Cloro Residual + Turbiedad) con filtro estricto de fechas
    let calidadDiaria: any[] = [];
    let calidadHistorico: any[] = [];
    try {
      const dailyLimit = isManualDateFilter ? 120 : 31;
      const calDailyRes = await query(`
        SELECT fecha_raw, fecha, cloro_residual_ppm, cloro_recarga_ppm, turbiedad_ntu, turbiedad_recarga_ntu, muestras, conformes
        FROM (
          SELECT
            TO_CHAR(cc.fecha_hora, 'YYYY-MM-DD') as fecha_raw,
            TO_CHAR(cc.fecha_hora, 'DD/MM') as fecha,
            ROUND(AVG(cc.cloro_residual_ppm)::numeric, 2) as cloro_residual_ppm,
            ROUND(AVG(cc.cloro_recarga_ppm)::numeric, 2) as cloro_recarga_ppm,
            ROUND(AVG(cc.turbiedad_ntu)::numeric, 2) as turbiedad_ntu,
            ROUND(AVG(cc.turbiedad_recarga_ntu)::numeric, 2) as turbiedad_recarga_ntu,
            COUNT(*) as muestras,
            COUNT(CASE WHEN cc.conforme_sanitario = true THEN 1 END) as conformes
          FROM control_calidad cc
          ${calidadWhereCC}
          GROUP BY 1, 2
          ORDER BY fecha_raw DESC
          LIMIT ${dailyLimit}
        ) recent_cal
        ORDER BY fecha_raw ASC
      `, paramsCalidad);
      calidadDiaria = calDailyRes.rows.map((r: any) => ({
        fecha_raw: r.fecha_raw,
        fecha: r.fecha,
        cloro_residual_ppm: parseFloat(r.cloro_residual_ppm) || 0,
        cloro_recarga_ppm: r.cloro_recarga_ppm !== null ? parseFloat(r.cloro_recarga_ppm) : null,
        turbiedad_ntu: parseFloat(r.turbiedad_ntu) || 0,
        turbiedad_recarga_ntu: r.turbiedad_recarga_ntu !== null ? parseFloat(r.turbiedad_recarga_ntu) : null,
        muestras: parseInt(r.muestras, 10) || 0,
        conformes: parseInt(r.conformes, 10) || 0,
        conforme_sanitario: (parseInt(r.conformes, 10) || 0) === (parseInt(r.muestras, 10) || 0),
        cisterna_placa: `${parseInt(r.muestras, 10) || 0} sectores`,
      }));

      const calHistRes = await query(`
        SELECT 
          cc.id,
          TO_CHAR(cc.fecha_hora, 'DD/MM/YYYY') as fecha,
          TO_CHAR(cc.fecha_hora, 'YYYY-MM-DD') as fecha_raw,
          cc.cloro_residual_ppm,
          cc.cloro_recarga_ppm,
          cc.turbiedad_ntu,
          cc.turbiedad_recarga_ntu,
          cc.conforme_sanitario,
          cc.aspecto_organoleptico,
          COALESCE(NULLIF(cc.sector, ''), cc.punto_muestreo, 'General') as sector,
          COALESCE(cc.surtidor, 'SAN MATEO') as surtidor,
          COALESCE(c.placa, 'Cisterna 01') as cisterna_placa,
          COALESCE(cc.conductor_nombre, 'Conductor') as conductor
        FROM control_calidad cc
        LEFT JOIN cisternas c ON cc.cisterna_id = c.id
        ${calidadWhereCC}
        ORDER BY cc.fecha_hora DESC, cc.id DESC
        LIMIT 120
      `, paramsCalidad);
      calidadHistorico = calHistRes.rows;
    } catch (e) {
      console.warn('Calidad historico query error:', e);
    }

    // 10. Últimas 5 Entregas Fiscalizadas en Tiempo Real con filtro
    let ultimasEntregas: any[] = [];
    try {
      const ultEntRes = await query(`
        SELECT 
          e.id,
          e.litros_entregados,
          e.fecha_hora,
          COALESCE(b.nombres_apellidos, 'Beneficiario') as beneficiario,
          COALESCE(b.dni, '-') as dni,
          COALESCE(b.sector_aahh, b.sector, 'Moyobamba') as sector,
          COALESCE(c.placa, pc.placa, (SELECT placa FROM cisternas WHERE estado = 'Activa' OR placa = 'CAT-849' ORDER BY id ASC LIMIT 1), 'CAT-849') as cisterna_placa,
          e.latitud,
          e.longitud,
          e.sincronizado,
          e.foto_url
        FROM entregas_agua e
        LEFT JOIN beneficiarios b ON e.beneficiario_id = b.id
        LEFT JOIN programaciones p ON e.programacion_id = p.id
        LEFT JOIN cisternas c ON e.cisterna_id = c.id
        LEFT JOIN cisternas pc ON p.cisterna_id = pc.id
        ${entregasWhereE}
        ORDER BY e.fecha_hora DESC
        LIMIT 10
      `, paramsEntregas);
      const hasAuthHeader = Boolean(req.headers.authorization && req.headers.authorization.startsWith('Bearer '));
      ultimasEntregas = ultEntRes.rows.map((r: any) => ({
        ...r,
        // Proteger PII (DNI) en consultas públicas sin autenticación
        dni: hasAuthHeader ? r.dni : (r.dni && r.dni.length >= 4 ? `****${r.dni.slice(-4)}` : '****'),
      }));
    } catch (e) {
      console.warn('Ultimas entregas query error:', e);
    }

    // 11. Cumplimiento de Metas Semanales por Beneficiario
    let metasBeneficiarios = {
      total: 0,
      cumplidos: 0,
      parciales: 0,
      pendientes: 0,
      pct_cumplimiento: 0,
      volumen_entregado_semana_lts: 0,
      volumen_meta_semana_lts: 0
    };
    try {
      const benMetasRes = await query(`
        SELECT 
          b.id,
          COALESCE(b.num_miembros, 1) as num_miembros,
          COALESCE(b.num_miembros * ${config.dotacion_semanal_por_habitante}, 1750) as meta_semanal_lts,
          COALESCE(SUM(e.litros_entregados), 0) as entregado_lts
        FROM beneficiarios b
        LEFT JOIN entregas_agua e ON e.beneficiario_id = b.id AND e.fecha_hora >= NOW() - INTERVAL '7 days'
        GROUP BY b.id, b.num_miembros
      `);

      let cCumplidos = 0;
      let cParciales = 0;
      let cPendientes = 0;
      let volEnt = 0;
      let volMeta = 0;

      benMetasRes.rows.forEach(row => {
        const ent = parseFloat(row.entregado_lts) || 0;
        const meta = parseFloat(row.meta_semanal_lts) || 1750;
        volEnt += ent;
        volMeta += meta;

        if (ent >= meta) {
          cCumplidos++;
        } else if (ent > 0) {
          cParciales++;
        } else {
          cPendientes++;
        }
      });

      const totalBens = benMetasRes.rows.length;
      metasBeneficiarios = {
        total: totalBens,
        cumplidos: cCumplidos,
        parciales: cParciales,
        pendientes: cPendientes,
        pct_cumplimiento: totalBens > 0 ? Math.round((cCumplidos / totalBens) * 100) : 0,
        volumen_entregado_semana_lts: volEnt,
        volumen_meta_semana_lts: volMeta
      };
    } catch (e) {
      console.warn('Metas beneficiarios query error:', e);
    }

    // 12. Cumplimiento y Proyección por Programación
    let programacionesAvance: any[] = [];
    try {
      const progAvanceRes = await query(`
        SELECT 
          p.id,
          p.fecha,
          p.zona,
          p.estado,
          p.litros_programados,
          p.viajes_estimados,
          c.placa as cisterna_placa,
          c.capacidad_litros as cisterna_capacidad,
          CONCAT(pers.nombres, ' ', pers.apellidos) as conductor_nombre,
          COALESCE(SUM(e.litros_entregados), 0) as litros_entregados,
          COUNT(DISTINCT e.id) as entregas_realizadas,
          COUNT(DISTINCT e.beneficiario_id) as familias_atendidas
        FROM programaciones p
        LEFT JOIN cisternas c ON p.cisterna_id = c.id
        LEFT JOIN personal_operativo pers ON p.conductor_id = pers.id
        LEFT JOIN entregas_agua e ON e.programacion_id = p.id
        GROUP BY p.id, p.fecha, p.zona, p.estado, p.litros_programados, p.viajes_estimados, c.placa, c.capacidad_litros, pers.nombres, pers.apellidos
        ORDER BY p.fecha DESC, p.id DESC
        LIMIT 10
      `);

      programacionesAvance = progAvanceRes.rows.map(r => {
        const progLts = parseFloat(r.litros_programados) || 15000;
        const entLts = parseFloat(r.litros_entregados) || 0;
        const pct = Math.min(100, Math.round((entLts / progLts) * 100));
        const fechaObj = new Date(r.fecha);
        const esFutura = fechaObj.getTime() > Date.now();

        return {
          id: r.id,
          fecha: r.fecha,
          fecha_label: fechaObj.toLocaleDateString('es-PE', { day: '2-digit', month: 'short' }),
          zona: r.zona,
          estado_original: r.estado,
          estado_display: pct >= 100 ? 'Completada' : (entLts > 0 ? 'En Ruta / Parcial' : (esFutura ? 'Proyectada' : 'Pendiente')),
          cisterna_placa: r.cisterna_placa || 'Cisterna 01',
          conductor_nombre: r.conductor_nombre || 'Conductor Asignado',
          litros_programados: progLts,
          m3_programados: Number((progLts / 1000).toFixed(2)),
          litros_entregados: entLts,
          m3_entregados: Number((entLts / 1000).toFixed(2)),
          cumplimiento_pct: pct,
          viajes_estimados: parseInt(r.viajes_estimados, 10) || 1,
          entregas_realizadas: parseInt(r.entregas_realizadas, 10) || 0,
          familias_atendidas: parseInt(r.familias_atendidas, 10) || 0,
          es_proyeccion: entLts === 0 || esFutura
        };
      });
    } catch (e) {
      console.warn('Programaciones avance query error:', e);
    }

    const totalLitros = parseFloat(entregasRes.rows[0]?.total_litros) || 0;
    const totalEntregas = parseInt(entregasRes.rows[0]?.total, 10) || 0;
    const familiasAtendidas = parseInt(entregasRes.rows[0]?.familias_atendidas, 10) || 0;
    const poblacionBeneficiadaAtendida = parseInt(entregasRes.rows[0]?.poblacion_beneficiada, 10) || (familiasAtendidas * 4);
    const totalPersonasPadron = parseInt(beneficiariosRes.rows[0]?.total_personas, 10) || 0;

    // Meta oficial Convenio Meta 228 / PNSU del Año Fiscal seleccionado
    const matrizConfig = await getMatrizConvenioConfig(anioFiscal).catch(() => null);
    const metaConvenioTotalM3 = matrizConfig?.meta_convenio_m3 || 6777.90;
    const metaPoblacionConvenio = 443;
    const avancePoblacionPct =
      metaPoblacionConvenio > 0
        ? Math.round((poblacionBeneficiadaAtendida / metaPoblacionConvenio) * 100)
        : 0;
    const totalM3 = Number((totalLitros / 1000).toFixed(2));
    const saldoConvenioM3 = Math.max(0, Number((metaConvenioTotalM3 - totalM3).toFixed(2)));
    const avanceGlobalPct = Math.min(100, Number(((totalM3 / metaConvenioTotalM3) * 100).toFixed(1)));

    // Avance real por Sector vs Meta Anual Convenio PNSU (Volumen m³ y Población Atendida Hab.)
    const convenioSectoresBase = [
      { key: 'SOL DE INDAÑE', nombre: 'AA.HH. Sol de Indañe', meta_m3: 2203.20, meta_hab: 144 },
      { key: 'SANTIAGO 8 VALLES', nombre: 'Santiago de los 8 Valles', meta_m3: 1346.40, meta_hab: 88 },
      { key: 'SAN BORJA', nombre: 'AA.HH. San Borja', meta_m3: 290.70, meta_hab: 19 },
      { key: 'SAN LORENZO', nombre: 'AA.HH. San Lorenzo', meta_m3: 367.20, meta_hab: 24 },
      { key: 'LOS EUCALIPTOS', nombre: 'URB. Los Eucaliptos', meta_m3: 1071.00, meta_hab: 70 },
      { key: 'BRISAS DEL MAYO', nombre: 'URB. Las Brisas del Mayo', meta_m3: 1499.40, meta_hab: 98 },
    ];
    const normSecKey = (s: string) => {
      const t = String(s || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase();
      if (t.includes('BRISA')) return 'BRISAS DEL MAYO';
      if (t.includes('EUCALIPT')) return 'LOS EUCALIPTOS';
      if (t.includes('INDANE') || t.includes('SOL')) return 'SOL DE INDAÑE';
      if (t.includes('SANTIAGO') || t.includes('SANTIGO') || t.includes('8 VALLE')) return 'SANTIAGO 8 VALLES';
      if (t.includes('BORJA')) return 'SAN BORJA';
      if (t.includes('LORENZO')) return 'SAN LORENZO';
      return 'OTROS';
    };

    const convBySec = new Map<string, { litros: number; hab: number; familias: number }>();
    try {
      const convSecRes = await query(`
        SELECT
          COALESCE(b.sector_aahh, b.sector, '') as sector_raw,
          e.beneficiario_id,
          COALESCE(b.num_miembros, 1)::int as num_miembros,
          COALESCE(SUM(e.litros_entregados), 0) as litros
        FROM entregas_agua e
        INNER JOIN beneficiarios b ON e.beneficiario_id = b.id
        ${entregasWhereE}
        GROUP BY 1, 2, 3
      `, paramsEntregas);

      for (const r of convSecRes.rows) {
        const k = normSecKey(r.sector_raw);
        if (!convBySec.has(k)) convBySec.set(k, { litros: 0, hab: 0, familias: 0 });
        const acc = convBySec.get(k)!;
        acc.litros += parseFloat(r.litros) || 0;
        acc.hab += parseInt(r.num_miembros, 10) || 1;
        acc.familias += 1;
      }
    } catch (e) {
      console.warn('Avance convenio sectores warning:', e);
    }

    const avanceConvenioSectores = convenioSectoresBase.map((s) => {
      const cur = convBySec.get(s.key) || { litros: 0, hab: 0, familias: 0 };
      const m3 = Number((cur.litros / 1000).toFixed(2));
      return {
        sector: s.nombre,
        meta_m3: s.meta_m3,
        entregado_m3: m3,
        pct_volumen: s.meta_m3 > 0 ? Number(((m3 / s.meta_m3) * 100).toFixed(2)) : 0,
        meta_hab: s.meta_hab,
        atendidos_hab: cur.hab,
        familias_atendidas: cur.familias,
        pct_poblacion: s.meta_hab > 0 ? Math.round((cur.hab / s.meta_hab) * 100) : 0,
      };
    });

    // Tarifa operativa de referencia SUNASS / PNSU: S/ 39.13 por m³ distribuido en camión cisterna
    const tarifaRefM3 = 39.13;
    const montoTotalSoles = Number((totalM3 * tarifaRefM3).toFixed(2));
    const volPromedioFamilia = familiasAtendidas > 0 ? Math.round(totalLitros / familiasAtendidas) : 0;
    const volPromedioPersona = poblacionBeneficiadaAtendida > 0 ? Math.round(totalLitros / poblacionBeneficiadaAtendida) : 0;
    const montoPorFamiliaSoles = familiasAtendidas > 0 ? Number((montoTotalSoles / familiasAtendidas).toFixed(2)) : 0;

    // Presupuesto oficial dinámico del Año Fiscal seleccionado
    const ejecucionPresupuestoRaw = await getEjecucionPresupuestal(anioFiscal);

    // Meses que efectivamente tuvieron entregas de agua (> 0 litros) dentro del filtro actual
    const mesesConEntregasSet = new Set<number>();
    try {
      const mesesAguaRes = await query(`
        SELECT
          CAST(SUBSTRING(${deliveryDateExpr} FROM 6 FOR 2) AS INT) as mes_num,
          COALESCE(SUM(litros_entregados), 0) as total_litros
        FROM entregas_agua
        ${entregasWhere}
        GROUP BY 1
        HAVING COALESCE(SUM(litros_entregados), 0) > 0
      `, paramsEntregas);
      for (const row of mesesAguaRes.rows) {
        const mNum = parseInt(row.mes_num, 10);
        if (!isNaN(mNum) && mNum >= 1 && mNum <= 12) {
          mesesConEntregasSet.add(mNum);
        }
      }
    } catch (e) {
      console.warn('Meses con entregas query warning:', e);
    }

    // Rango de meses permitido por filtro de fechas manual (si está activo)
    const startMonthNum = isManualDateFilter && effectiveStart ? parseInt(effectiveStart.slice(5, 7), 10) : 1;
    const endMonthNum = isManualDateFilter && effectiveEnd ? parseInt(effectiveEnd.slice(5, 7), 10) : 12;

    // Mostrar meses que tienen entregas de agua > 0 O montos presupuestales (programado/comprometido/devengado > 0) dentro del rango
    const mesesFiltrados = ejecucionPresupuestoRaw.meses.filter((m) => {
      const tieneAgua = mesesConEntregasSet.has(m.mes_numero);
      const tienePresupuesto =
        (Number(m.programado) || 0) > 0 ||
        (Number(m.comprometido) || 0) > 0 ||
        (Number(m.girado) || 0) > 0;
      if (!tieneAgua && !tienePresupuesto) return false;
      if (isManualDateFilter) {
        if (m.mes_numero < startMonthNum || m.mes_numero > endMonthNum) return false;
      }
      return true;
    });

    // Si hay filtro de fechas manual, recalcular los totales presupuestales estrictamente al rango filtrado
    let ejecucionPresupuesto = {
      ...ejecucionPresupuestoRaw,
      meses: mesesFiltrados,
    };

    if (isManualDateFilter) {
      const sumProg = Number(mesesFiltrados.reduce((acc, m) => acc + (Number(m.programado) || 0), 0).toFixed(2));
      const sumComp = Number(mesesFiltrados.reduce((acc, m) => acc + (Number(m.comprometido) || 0), 0).toFixed(2));
      const sumGir = Number(mesesFiltrados.reduce((acc, m) => acc + (Number(m.girado) || 0), 0).toFixed(2));
      const sumDev = sumGir;
      const saldoRango = Number(Math.max(0, sumProg - sumGir).toFixed(2));
      ejecucionPresupuesto = {
        ...ejecucionPresupuestoRaw,
        total_programado: sumProg,
        total_comprometido: sumComp,
        total_devengado: sumDev,
        total_girado: sumGir,
        saldo_por_ejecutar: saldoRango,
        pct_comprometido: sumProg > 0 ? Number(((sumComp / sumProg) * 100).toFixed(1)) : 0,
        pct_devengado: sumProg > 0 ? Number(((sumDev / sumProg) * 100).toFixed(1)) : 0,
        pct_girado: sumProg > 0 ? Number(((sumGir / sumProg) * 100).toFixed(1)) : 0,
        meses: mesesFiltrados,
      };
    }

    res.json({
      timestamp: new Date().toISOString(),
      filtrosAplicados: {
        anio: anioFiscal,
        fecha_inicio: fecha_inicio || null,
        fecha_fin: fecha_fin || null,
        activo: Boolean(fecha_inicio || fecha_fin)
      },
      rango_entregas: {
        fecha_inicio: entregasRes.rows[0]?.fecha_min || null,
        fecha_fin: entregasRes.rows[0]?.fecha_max || null,
        fecha_max_regularizada: entregasRes.rows[0]?.fecha_max_regularizada || null
      },
      kpis: {
        totalBeneficiarios: parseInt(beneficiariosRes.rows[0].total, 10) || 0,
        totalPersonas: totalPersonasPadron,
        programacionesActivas: parseInt(programacionesRes.rows[0].activas, 10) || 0,
        programacionesTotal: parseInt(programacionesRes.rows[0].total, 10) || 0,
        entregasRealizadas: totalEntregas,
        totalLitros: totalLitros,
        totalM3: totalM3,
        // 4 Métricas clave operativas:
        volumenRepartidoLitros: totalLitros,
        volumenRepartidoM3: totalM3,
        volumenPromedioFamilia: volPromedioFamilia,
        volumenPromedioPersona: volPromedioPersona,
        poblacionBeneficiada: poblacionBeneficiadaAtendida,
        metaPoblacionConvenio: metaPoblacionConvenio,
        avancePoblacionPct: avancePoblacionPct,
        familiasAtendidas: familiasAtendidas,
        montoTotalSoles: montoTotalSoles,
        montoPorFamiliaSoles: montoPorFamiliaSoles,
        tarifaRefM3: tarifaRefM3,
        metaMensualLitros: 100000,
        avanceMetaPct: avanceGlobalPct
      },
      metricas_operativas: {
        volumen_repartido: {
          litros: totalLitros,
          m3: totalM3,
          formato: `${Number(totalLitros).toLocaleString('es-PE')} L (${totalM3} m³)`
        },
        volumen_promedio: {
          litros_familia: volPromedioFamilia,
          litros_persona: volPromedioPersona,
          formato: `${volPromedioFamilia.toLocaleString('es-PE')} L / familia`
        },
        monto_valorizado: {
          total_soles: montoTotalSoles,
          tarifa_m3: tarifaRefM3,
          por_familia_soles: montoPorFamiliaSoles,
          formato: `S/ ${montoTotalSoles.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
        },
        poblacion_beneficiada: {
          personas_atendidas: poblacionBeneficiadaAtendida,
          familias_atendidas: familiasAtendidas,
          total_padron: totalPersonasPadron,
          formato: `${poblacionBeneficiadaAtendida.toLocaleString('es-PE')} habitantes (${familiasAtendidas} familias)`
        }
      },
      vales: valesStats,
      calidad: calidadStats,
      flota: flotaStats,
      cisternas_ubicaciones: flotaStats.cisternas,
      sectores: sectoresData,
      sectores_semanal: sectoresSemanal,
      sectores_mensual: sectoresMensual,
      avance_convenio_sectores: avanceConvenioSectores,
      metas_beneficiarios: metasBeneficiarios,
      objetivo_global: {
        meta_convenio_m3: metaConvenioTotalM3,
        total_entregado_m3: totalM3,
        saldo_m3: saldoConvenioM3,
        avance_pct: avanceGlobalPct,
        presupuesto_total_soles: ejecucionPresupuesto.total_programado,
        presupuesto_programado_soles: ejecucionPresupuesto.total_programado,
        presupuesto_comprometido_soles: ejecucionPresupuesto.total_comprometido,
        presupuesto_girado_soles: ejecucionPresupuesto.total_girado,
        presupuesto_saldo_soles: ejecucionPresupuesto.saldo_por_ejecutar,
        dotacion_diaria_litros: config.dotacion_diaria_litros,
        dias_entrega_semanal: config.dias_entrega_semanal,
        dotacion_semanal_por_habitante: config.dotacion_semanal_por_habitante
      },
      ejecucion_presupuestal: {
        total_programado: ejecucionPresupuesto.total_programado,
        total_comprometido: ejecucionPresupuesto.total_comprometido,
        total_devengado: ejecucionPresupuesto.total_devengado,
        total_girado: ejecucionPresupuesto.total_girado,
        saldo_por_ejecutar: ejecucionPresupuesto.saldo_por_ejecutar,
        pct_comprometido: ejecucionPresupuesto.pct_comprometido,
        pct_devengado: ejecucionPresupuesto.pct_devengado,
        pct_girado: ejecucionPresupuesto.pct_girado,
        meses: ejecucionPresupuesto.meses,
        partidas: ejecucionPresupuesto.partidas
      },
      programaciones_avance: programacionesAvance,
      tendencia: tendenciaData,
      calidad_diaria: calidadDiaria,
      calidadHistorico: calidadHistorico,
      ultimasEntregas: ultimasEntregas,
      totalBeneficiarios: parseInt(beneficiariosRes.rows[0].total, 10) || 0,
      programacionesActivas: parseInt(programacionesRes.rows[0].activas, 10) || 0,
      entregasRealizadas: parseInt(entregasRes.rows[0]?.total, 10) || 0,
      totalLitros: totalLitros
    });
  } catch (error: any) {
    console.error('Error fetching dashboard stats with filter:', error);
    res.status(500).json({ message: 'Error fetching dashboard stats', error: error.message });
  }
};

