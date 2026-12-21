-- ============================================================================
-- MÓDULO 04: ENTREGAS DE AGUA, EVIDENCIAS FOTOGRÁFICAS Y LOTES
-- Sistema AguaTrack - EPS Moyobamba S.A. (PostgreSQL)
-- ============================================================================

-- 1. Últimas 50 entregas con detalle de beneficiario, sector, cisterna y evidencia
SELECT
  e.id,
  COALESCE(e.fecha_asignada, e.fecha_hora::date) AS fecha_entrega,
  TO_CHAR(e.fecha_hora, 'HH24:MI:SS') AS hora_registro,
  b.dni,
  COALESCE(NULLIF(TRIM(b.nombres_apellidos), ''), TRIM(CONCAT(b.nombres, ' ', b.apellidos))) AS beneficiario,
  COALESCE(NULLIF(TRIM(b.sector_aahh), ''), b.sector) AS sector,
  COALESCE(b.num_miembros, 1) AS habitantes,
  e.litros_entregados,
  e.estado_entrega,
  c.placa AS cisterna,
  CASE WHEN e.foto_url IS NOT NULL AND e.foto_url <> '' THEN 'SI' ELSE 'NO' END AS tiene_foto,
  e.lote_deposito_id
FROM entregas_agua e
JOIN beneficiarios b ON b.id = e.beneficiario_id
LEFT JOIN cisternas c ON c.id = e.cisterna_id
ORDER BY fecha_entrega DESC, e.id DESC
LIMIT 50;

-- 2. Entregas en un rango de fechas y sector específico (ajustar fechas/sector)
SELECT
  COALESCE(e.fecha_asignada, e.fecha_hora::date) AS fecha,
  b.dni,
  b.nombres_apellidos,
  b.sector_aahh AS sector,
  b.num_miembros,
  e.litros_entregados,
  ROUND(e.litros_entregados / GREATEST(COALESCE(b.num_miembros, 1), 1), 2) AS litros_por_habitante,
  e.foto_url
FROM entregas_agua e
JOIN beneficiarios b ON b.id = e.beneficiario_id
WHERE COALESCE(e.fecha_asignada, e.fecha_hora::date) BETWEEN '2026-11-01' AND '2026-11-30'
  -- AND UPPER(b.sector_aahh) LIKE '%BRISAS%'
ORDER BY fecha ASC, b.nombres_apellidos ASC;

-- 3. Resumen de cobertura fotográfica por Mes y Sector (para ubicar días sin foto)
SELECT
  TO_CHAR(COALESCE(e.fecha_asignada::timestamp, e.fecha_hora), 'YYYY-MM') AS mes,
  UPPER(TRIM(COALESCE(NULLIF(b.sector_aahh, ''), b.sector, 'SIN SECTOR'))) AS sector,
  COUNT(*) AS total_entregas,
  COUNT(*) FILTER (WHERE e.foto_url IS NOT NULL AND e.foto_url <> '') AS con_foto,
  COUNT(*) FILTER (WHERE e.foto_url IS NULL OR e.foto_url = '') AS sin_foto
FROM entregas_agua e
JOIN beneficiarios b ON b.id = e.beneficiario_id
GROUP BY 1, 2
ORDER BY 1 DESC, 2 ASC;

-- 4. Resumen de Lotes de Regularización / Depósitos Grupales (para auditoría o reversión)
SELECT
  e.lote_deposito_id,
  MIN(COALESCE(e.fecha_asignada, e.fecha_hora::date)) AS desde_fecha,
  MAX(COALESCE(e.fecha_asignada, e.fecha_hora::date)) AS hasta_fecha,
  COUNT(*) AS registros,
  ROUND(SUM(e.litros_entregados) / 1000.0, 2) AS total_m3,
  COUNT(*) FILTER (WHERE e.foto_url IS NOT NULL AND e.foto_url <> '') AS con_foto
FROM entregas_agua e
WHERE e.lote_deposito_id IS NOT NULL AND e.lote_deposito_id <> ''
GROUP BY e.lote_deposito_id
ORDER BY desde_fecha DESC;
