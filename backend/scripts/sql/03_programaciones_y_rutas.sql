-- ============================================================================
-- MÓDULO 03: PROGRAMACIONES DE RUTAS Y CALENDARIO
-- Sistema AguaTrack - EPS Moyobamba S.A. (PostgreSQL)
-- ============================================================================

-- 1. Listado completo de Programaciones con Cisterna, Conductor y Gestor de Entrega
SELECT
  p.id,
  p.estado,
  p.es_anual,
  p.fecha_inicio,
  p.fecha_fin,
  p.zona,
  p.sectores_seleccionados,
  p.dias_semana,
  p.litros_programados,
  p.viajes_estimados,
  c.placa AS cisterna_placa,
  TRIM(CONCAT(cond.nombres, ' ', cond.apellidos)) AS conductor,
  TRIM(CONCAT(gest.nombres, ' ', gest.apellidos)) AS gestor_entrega
FROM programaciones p
LEFT JOIN cisternas c ON c.id = p.cisterna_id
LEFT JOIN personal_operativo cond ON cond.id = p.conductor_id
LEFT JOIN personal_operativo gest ON gest.id = p.ayudante_id
ORDER BY p.fecha_inicio DESC, p.id DESC;

-- 2. Avance real ejecutado por cada Programación (Entregas vinculadas y volumen m³)
SELECT
  p.id AS programacion_id,
  p.zona,
  p.estado,
  p.fecha_inicio,
  p.fecha_fin,
  COUNT(e.id) AS entregas_registradas,
  COUNT(DISTINCT e.beneficiario_id) AS familias_atendidas,
  ROUND(COALESCE(SUM(e.litros_entregados), 0) / 1000.0, 2) AS volumen_entregado_m3
FROM programaciones p
LEFT JOIN entregas_agua e ON e.programacion_id = p.id
GROUP BY p.id, p.zona, p.estado, p.fecha_inicio, p.fecha_fin
ORDER BY p.id DESC;

-- 3. Calendario diario de entregas ejecutadas en un mes específico (cambiar '2026-11')
SELECT
  COALESCE(e.fecha_asignada, e.fecha_hora::date) AS fecha,
  UPPER(TRIM(COALESCE(NULLIF(b.sector_aahh, ''), b.sector, 'SIN SECTOR'))) AS sector,
  COUNT(e.id) AS entregas,
  ROUND(SUM(e.litros_entregados), 2) AS total_litros,
  ROUND(SUM(e.litros_entregados) / 1000.0, 2) AS total_m3
FROM entregas_agua e
JOIN beneficiarios b ON b.id = e.beneficiario_id
WHERE TO_CHAR(COALESCE(e.fecha_asignada::timestamp, e.fecha_hora), 'YYYY-MM') = '2026-11'
GROUP BY 1, 2
ORDER BY 1 ASC, 2 ASC;
