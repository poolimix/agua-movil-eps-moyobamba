-- ============================================================================
-- MÓDULO 07: PRESUPUESTO Y CONVENIO PNSU (EJECUCIÓN MENSUAL Y PARTIDAS)
-- Sistema AguaTrack - EPS Moyobamba S.A. (PostgreSQL)
-- ============================================================================

-- 1. Ejecución Presupuestal Mensual 2026 (Programado, Comprometido, Devengado/Girado y %)
SELECT
  anio,
  mes_numero,
  mes,
  programado,
  comprometido,
  girado AS devengado_girado,
  GREATEST(0, programado - girado) AS saldo_pendiente,
  CASE WHEN programado > 0 THEN ROUND((comprometido / programado) * 100.0, 1) ELSE 0 END AS pct_comprometido,
  CASE WHEN programado > 0 THEN ROUND((girado / programado) * 100.0, 1) ELSE 0 END AS pct_devengado,
  notas,
  updated_by,
  TO_CHAR(updated_at, 'YYYY-MM-DD HH24:MI') AS actualizado
FROM presupuesto_mensual
WHERE anio = 2026
ORDER BY mes_numero ASC;

-- 2. Totales Consolidados del Presupuesto Anual 2026
SELECT
  anio,
  SUM(programado) AS total_programado,
  SUM(comprometido) AS total_comprometido,
  SUM(girado) AS total_devengado,
  GREATEST(0, SUM(programado) - SUM(girado)) AS saldo_por_ejecutar,
  ROUND((SUM(comprometido) / NULLIF(SUM(programado), 0)) * 100.0, 2) AS pct_comprometido,
  ROUND((SUM(girado) / NULLIF(SUM(programado), 0)) * 100.0, 2) AS pct_devengado
FROM presupuesto_mensual
WHERE anio = 2026
GROUP BY anio;

-- 3. Detalle por Partidas Específicas del Convenio PNSU
SELECT
  id,
  anio,
  codigo_partida,
  partida,
  unidad,
  cantidad,
  costo_unitario,
  programado,
  devengado,
  girado,
  GREATEST(0, programado - devengado) AS saldo_disponible,
  CASE WHEN programado > 0 THEN ROUND((devengado / programado) * 100.0, 1) ELSE 0 END AS pct_ejecutado,
  estado
FROM presupuesto_partidas
WHERE anio = 2026
ORDER BY id ASC;
