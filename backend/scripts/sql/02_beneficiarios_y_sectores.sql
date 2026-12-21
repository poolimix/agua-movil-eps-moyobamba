-- ============================================================================
-- MÓDULO 02: BENEFICIARIOS (PADRÓN) Y SECTORES / METAS
-- Sistema AguaTrack - EPS Moyobamba S.A. (PostgreSQL)
-- ============================================================================

-- 1. Listado completo del Padrón de Beneficiarios con dotación diaria y semanal (50 L/hab/día)
SELECT
  b.id,
  b.dni,
  COALESCE(NULLIF(TRIM(b.nombres_apellidos), ''), TRIM(CONCAT(b.nombres, ' ', b.apellidos))) AS beneficiario,
  COALESCE(NULLIF(TRIM(b.sector_aahh), ''), b.sector, 'SIN SECTOR') AS sector,
  b.distrito,
  COALESCE(b.num_miembros, 1) AS habitantes,
  (COALESCE(b.num_miembros, 1) * 50) AS dotacion_diaria_litros,
  (COALESCE(b.num_miembros, 1) * 50 * 7) AS dotacion_semanal_litros,
  b.mz,
  b.lt,
  COALESCE(b.calle_direccion, b.direccion) AS direccion,
  b.telefono
FROM beneficiarios b
ORDER BY sector ASC, beneficiario ASC;

-- 2. Resumen del Padrón agrupado por Sector (Familias, Habitantes y Meta Semanal m³)
SELECT
  UPPER(TRIM(COALESCE(NULLIF(b.sector_aahh, ''), NULLIF(b.sector, ''), 'SIN SECTOR'))) AS sector,
  COUNT(*) AS total_familias,
  SUM(COALESCE(b.num_miembros, 1)) AS total_habitantes,
  SUM(COALESCE(b.num_miembros, 1) * 50) AS demanda_diaria_litros,
  ROUND(SUM(COALESCE(b.num_miembros, 1) * 50 * 7) / 1000.0, 2) AS demanda_semanal_m3
FROM beneficiarios b
GROUP BY 1
ORDER BY total_habitantes DESC;

-- 3. Catálogo oficial de Sectores y Metas configuradas
SELECT
  id,
  nombre,
  distrito,
  meta_semanal_litros,
  meta_semanal_m3,
  dias_entrega,
  descripcion
FROM sectores
ORDER BY nombre ASC;

-- 4. Auditoría de calidad del padrón (beneficiarios sin sector, sin teléfono o con 0 habitantes)
SELECT
  id, dni, nombres_apellidos, sector_aahh, num_miembros, telefono
FROM beneficiarios
WHERE sector_aahh IS NULL OR TRIM(sector_aahh) = ''
   OR num_miembros IS NULL OR num_miembros <= 0
ORDER BY id DESC;

-- 5. Buscar un beneficiario específico por DNI o nombre (reemplazar el texto)
SELECT *
FROM beneficiarios
WHERE dni ILIKE '%06911819%'
   OR nombres_apellidos ILIKE '%GARCIA%'
LIMIT 25;
