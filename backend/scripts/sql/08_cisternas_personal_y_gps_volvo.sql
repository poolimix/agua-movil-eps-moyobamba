-- ============================================================================
-- MÓDULO 08: CISTERNAS, PERSONAL OPERATIVO E HISTORIAL GPS (VOLVO CONNECT)
-- Sistema AguaTrack - EPS Moyobamba S.A. (PostgreSQL)
-- ============================================================================

-- 1. Flota de Cisternas con alertas de vencimiento de SOAT y Revisión Técnica
SELECT
  c.id,
  c.placa,
  c.marca_modelo,
  c.capacidad_m3,
  c.capacidad_litros,
  c.estado,
  c.soat_vencimiento,
  (c.soat_vencimiento - CURRENT_DATE) AS dias_para_soat,
  c.revision_tecnica_vencimiento,
  (c.revision_tecnica_vencimiento - CURRENT_DATE) AS dias_para_rt,
  c.latitud_actual,
  c.longitud_actual,
  c.ultima_actualizacion_gps,
  TRIM(CONCAT(p.nombres, ' ', p.apellidos)) AS conductor_habitual
FROM cisternas c
LEFT JOIN personal_operativo p ON p.id = c.conductor_habitual_id
ORDER BY c.placa ASC;

-- 2. Personal Operativo (Conductores, Gestores de Entrega y Supervisores)
SELECT
  id,
  dni,
  nombres,
  apellidos,
  tipo_personal,
  licencia_conducir,
  categoria_licencia,
  telefono,
  email,
  estado
FROM personal_operativo
ORDER BY tipo_personal ASC, apellidos ASC;

-- 3. Días con Historial GPS Satelital guardado (Volvo Connect)
SELECT
  c.placa,
  DATE(h.fecha_hora AT TIME ZONE 'America/Lima') AS fecha,
  COUNT(*) AS puntos_gps,
  ROUND(MAX(h.velocidad_kmh), 1) AS velocidad_max_kmh,
  MIN(h.odometro_km) AS odometro_inicio_km,
  MAX(h.odometro_km) AS odometro_fin_km,
  ROUND(COALESCE(MAX(h.odometro_km) - MIN(h.odometro_km), 0), 2) AS distancia_dia_km,
  ROUND(AVG(h.combustible_pct), 1) AS combustible_promedio_pct
FROM cisterna_posiciones_historial h
JOIN cisternas c ON c.id = h.cisterna_id
GROUP BY c.placa, DATE(h.fecha_hora AT TIME ZONE 'America/Lima')
ORDER BY fecha DESC
LIMIT 30;

-- 4. Últimas 50 posiciones GPS registradas de la cisterna CAT-849
SELECT
  TO_CHAR(h.fecha_hora AT TIME ZONE 'America/Lima', 'YYYY-MM-DD HH24:MI:SS') AS fecha_hora_peru,
  h.placa,
  h.latitud,
  h.longitud,
  h.velocidad_kmh,
  h.rumbo,
  h.combustible_pct,
  h.estado_motor,
  h.trigger_type
FROM cisterna_posiciones_historial h
WHERE h.placa = 'CAT-849'
ORDER BY h.fecha_hora DESC
LIMIT 50;
