-- ============================================================================
-- MÓDULO 05: CONTROL DE CALIDAD SANITARIA (CLORO RESIDUAL, TURBIEDAD Y pH)
-- Sistema AguaTrack - EPS Moyobamba S.A. (PostgreSQL)
-- Norma D.S. 031-2010-SA: Cloro 0.50 - 2.00 mg/L | Turbiedad <= 5.0 NTU | pH 6.5 - 8.5
-- ============================================================================

-- 1. Historial de mediciones de calidad sanitaria (más recientes primero)
SELECT
  cc.id,
  TO_CHAR(cc.fecha_hora, 'YYYY-MM-DD HH24:MI') AS fecha_hora,
  c.placa AS cisterna,
  cc.etapa_control,
  cc.punto_muestreo,
  cc.cloro_residual_ppm,
  cc.turbiedad_ntu,
  cc.ph,
  cc.aspecto_organoleptico,
  cc.conforme_sanitario,
  cc.registrado_por,
  cc.observaciones
FROM control_calidad cc
LEFT JOIN cisternas c ON c.id = cc.cisterna_id
ORDER BY cc.fecha_hora DESC
LIMIT 100;

-- 2. Resumen mensual de cumplimiento sanitario (% Aptos, promedios, mínimos y máximos)
SELECT
  TO_CHAR(fecha_hora, 'YYYY-MM') AS mes,
  COUNT(*) AS total_muestras,
  COUNT(*) FILTER (WHERE conforme_sanitario = TRUE) AS conformes,
  COUNT(*) FILTER (WHERE conforme_sanitario = FALSE) AS no_conformes,
  ROUND((COUNT(*) FILTER (WHERE conforme_sanitario = TRUE)::numeric / NULLIF(COUNT(*), 0)) * 100.0, 1) AS cumplimiento_pct,
  ROUND(AVG(cloro_residual_ppm), 2) AS cloro_promedio_ppm,
  MIN(cloro_residual_ppm) AS cloro_min,
  MAX(cloro_residual_ppm) AS cloro_max,
  ROUND(AVG(turbiedad_ntu), 2) AS turbiedad_promedio_ntu,
  MAX(turbiedad_ntu) AS turbiedad_max
FROM control_calidad
GROUP BY 1
ORDER BY 1 DESC;

-- 3. Alertas: Muestras fuera de los límites permisibles MINSA / SUNASS
SELECT
  id,
  TO_CHAR(fecha_hora, 'YYYY-MM-DD HH24:MI') AS fecha_hora,
  punto_muestreo,
  cloro_residual_ppm,
  turbiedad_ntu,
  ph,
  observaciones
FROM control_calidad
WHERE cloro_residual_ppm < 0.50
   OR cloro_residual_ppm > 2.00
   OR turbiedad_ntu > 5.00
   OR ph < 6.50
   OR ph > 8.50
ORDER BY fecha_hora DESC;
