-- ============================================================================
-- MÓDULO 06: VALES DIGITALES QR Y NOTIFICACIONES
-- Sistema AguaTrack - EPS Moyobamba S.A. (PostgreSQL)
-- ============================================================================

-- 1. Resumen de Vales por Estado (EMITIDO, CANJEADO, ANULADO)
SELECT
  estado,
  COUNT(*) AS cantidad_vales,
  ROUND(COALESCE(SUM(litros_asignados), 0) / 1000.0, 2) AS volumen_asignado_m3,
  COUNT(*) FILTER (WHERE whatsapp_enviado = TRUE) AS enviados_whatsapp,
  COUNT(*) FILTER (WHERE sms_enviado = TRUE) AS enviados_sms,
  COUNT(*) FILTER (WHERE correo_enviado = TRUE) AS enviados_correo
FROM vales_entrega
GROUP BY estado
ORDER BY cantidad_vales DESC;

-- 2. Listado detallado de Vales emitidos con datos del beneficiario
SELECT
  v.id,
  COALESCE(v.codigo_unico, v.codigo_vale) AS codigo,
  v.fecha_emision,
  v.estado,
  v.fecha_canje,
  v.litros_asignados,
  b.dni,
  b.nombres_apellidos AS beneficiario,
  b.sector_aahh AS sector,
  v.whatsapp_enviado,
  v.sms_enviado,
  v.correo_enviado
FROM vales_entrega v
JOIN beneficiarios b ON b.id = v.beneficiario_id
ORDER BY v.fecha_emision DESC, v.id DESC
LIMIT 100;

-- 3. Vales pendientes de canje (emitidos y aún no canjeados)
SELECT
  v.id,
  COALESCE(v.codigo_unico, v.codigo_vale) AS codigo,
  v.fecha_emision,
  b.dni,
  b.nombres_apellidos,
  b.sector_aahh AS sector,
  v.litros_asignados
FROM vales_entrega v
JOIN beneficiarios b ON b.id = v.beneficiario_id
WHERE v.estado = 'EMITIDO'
ORDER BY v.fecha_emision ASC;
