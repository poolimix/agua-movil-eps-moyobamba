-- ============================================================================
-- MÓDULO 01: DASHBOARD Y RESUMEN GENERAL (CONVENIO PNSU)
-- Sistema AguaTrack - EPS Moyobamba S.A. (PostgreSQL)
-- ============================================================================

-- 1. KPIs Globales del Año Fiscal 2026
SELECT
  COUNT(e.id) AS total_entregas,
  COUNT(DISTINCT e.beneficiario_id) AS familias_atendidas,
  COALESCE(SUM(e.litros_entregados), 0) AS total_litros,
  ROUND(COALESCE(SUM(e.litros_entregados), 0) / 1000.0, 2) AS total_m3,
  ROUND((COALESCE(SUM(e.litros_entregados), 0) / 1000.0 / 6777.90) * 100.0, 2) AS avance_meta_convenio_pct,
  MIN(COALESCE(e.fecha_asignada, e.fecha_hora::date)) AS primera_entrega,
  MAX(COALESCE(e.fecha_asignada, e.fecha_hora::date)) AS ultima_entrega
FROM entregas_agua e
WHERE EXTRACT(YEAR FROM COALESCE(e.fecha_asignada::timestamp, e.fecha_hora)) = 2026;

-- 2. Población Beneficiada Única Total (Suma real de num_miembros sin duplicar familias)
SELECT
  COUNT(*) AS familias_unicas,
  COALESCE(SUM(num_miembros), 0) AS habitantes_unicos_atendidos,
  ROUND((COALESCE(SUM(num_miembros), 0) / 443.0) * 100.0, 1) AS avance_meta_443_hab_pct
FROM (
  SELECT DISTINCT b.id, COALESCE(b.num_miembros, 1) AS num_miembros
  FROM entregas_agua e
  JOIN beneficiarios b ON b.id = e.beneficiario_id
  WHERE EXTRACT(YEAR FROM COALESCE(e.fecha_asignada::timestamp, e.fecha_hora)) = 2026
) sub;

-- 3. Resumen Mensual de Volumen (m³), Entregas y Habitantes Únicos (2026)
WITH entregas_mes AS (
  SELECT
    TO_CHAR(COALESCE(e.fecha_asignada::timestamp, e.fecha_hora), 'YYYY-MM') AS periodo,
    e.id AS entrega_id,
    e.beneficiario_id,
    e.litros_entregados,
    COALESCE(b.num_miembros, 1) AS num_miembros
  FROM entregas_agua e
  JOIN beneficiarios b ON b.id = e.beneficiario_id
  WHERE EXTRACT(YEAR FROM COALESCE(e.fecha_asignada::timestamp, e.fecha_hora)) = 2026
),
hab_mes AS (
  SELECT periodo, SUM(num_miembros) AS habitantes_unicos
  FROM (SELECT DISTINCT periodo, beneficiario_id, num_miembros FROM entregas_mes) d
  GROUP BY periodo
)
SELECT
  em.periodo,
  COUNT(em.entrega_id) AS entregas,
  COUNT(DISTINCT em.beneficiario_id) AS familias_atendidas,
  hm.habitantes_unicos,
  ROUND(SUM(em.litros_entregados) / 1000.0, 2) AS volumen_m3
FROM entregas_mes em
JOIN hab_mes hm ON hm.periodo = em.periodo
GROUP BY em.periodo, hm.habitantes_unicos
ORDER BY em.periodo ASC;

-- 4. Avance por Sector (Volumen m³, Familias y Habitantes Únicos)
WITH entregas_sec AS (
  SELECT
    UPPER(TRIM(COALESCE(NULLIF(b.sector_aahh, ''), NULLIF(b.sector, ''), 'SIN SECTOR'))) AS sector,
    e.id AS entrega_id,
    e.beneficiario_id,
    e.litros_entregados,
    COALESCE(b.num_miembros, 1) AS num_miembros
  FROM entregas_agua e
  JOIN beneficiarios b ON b.id = e.beneficiario_id
  WHERE EXTRACT(YEAR FROM COALESCE(e.fecha_asignada::timestamp, e.fecha_hora)) = 2026
),
hab_sec AS (
  SELECT sector, SUM(num_miembros) AS habitantes_unicos
  FROM (SELECT DISTINCT sector, beneficiario_id, num_miembros FROM entregas_sec) d
  GROUP BY sector
)
SELECT
  es.sector,
  COUNT(es.entrega_id) AS entregas,
  COUNT(DISTINCT es.beneficiario_id) AS familias,
  hs.habitantes_unicos,
  ROUND(SUM(es.litros_entregados) / 1000.0, 2) AS volumen_m3
FROM entregas_sec es
JOIN hab_sec hs ON hs.sector = es.sector
GROUP BY es.sector, hs.habitantes_unicos
ORDER BY volumen_m3 DESC;
