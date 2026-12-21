-- ============================================================================
-- MÓDULO 09: USUARIOS (RBAC), CONFIGURACIÓN DEL SISTEMA Y AUDITORÍA BD
-- Sistema AguaTrack - EPS Moyobamba S.A. (PostgreSQL)
-- ============================================================================

-- 1. Usuarios registrados y sus roles de acceso
SELECT
  id,
  email,
  nombres,
  rol,
  estado,
  TO_CHAR(created_at, 'YYYY-MM-DD HH24:MI') AS fecha_registro
FROM usuarios
ORDER BY rol ASC, email ASC;

-- 2. Parámetros Normativos y Configuración de la App Móvil
SELECT
  categoria,
  clave,
  valor,
  unidad,
  descripcion,
  updated_by,
  TO_CHAR(updated_at, 'YYYY-MM-DD HH24:MI') AS ultima_actualizacion
FROM configuracion_sistema
ORDER BY categoria ASC, clave ASC;

-- 3. Tamaño en disco y cantidad aproximada de filas de todas las tablas
SELECT
  relname AS tabla,
  n_live_tup AS filas_aprox,
  pg_size_pretty(pg_relation_size(relid)) AS tamano_datos,
  pg_size_pretty(pg_indexes_size(relid)) AS tamano_indices,
  pg_size_pretty(pg_total_relation_size(relid)) AS tamano_total
FROM pg_stat_user_tables
ORDER BY pg_total_relation_size(relid) DESC;

-- 4. Tamaño total de la base de datos actual y versión de PostgreSQL
SELECT
  current_database() AS base_de_datos,
  pg_size_pretty(pg_database_size(current_database())) AS tamano_total_bd,
  version() AS version_postgresql;
