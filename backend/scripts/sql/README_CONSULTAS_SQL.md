# Scripts SQL de Consulta por Módulo — Sistema AguaTrack

Todos los scripts de esta carpeta son de **solo lectura (`SELECT`)**, seguros para ejecutar en cualquier momento sobre la base de datos PostgreSQL de producción (`aguamovil`) sin modificar ningún dato.

## Índice de Scripts

| Archivo | Módulo que consulta |
| :--- | :--- |
| `01_dashboard_y_resumen_general.sql` | KPIs globales, volumen mensual (m³), población única atendida y avance por sector (Convenio PNSU). |
| `02_beneficiarios_y_sectores.sql` | Padrón completo, dotación diaria/semanal (`50 L/hab/día`), resumen y metas por sector, auditoría de datos. |
| `03_programaciones_y_rutas.sql` | Rutas activas/anuales, asignación de cisterna/conductor/gestor, avance por programación y calendario diario. |
| `04_entregas_agua_y_evidencias.sql` | Entregas por fecha/sector, litros por habitante, cobertura de fotografías y lotes de regularización. |
| `05_control_calidad_sanitaria.sql` | Historial de cloro residual, turbiedad y pH; cumplimiento mensual y alertas fuera de norma MINSA. |
| `06_vales_digitales_qr.sql` | Vales emitidos/canjeados/pendientes y estado de notificaciones WhatsApp/SMS/Correo. |
| `07_presupuesto_y_convenio_pnsu.sql` | Ejecución presupuestal mensual, totales consolidados 2026 y detalle de partidas PNSU. |
| `08_cisternas_personal_y_gps_volvo.sql` | Flota de cisternas, vencimiento de SOAT/RT, personal operativo e historial GPS satelital Volvo Connect. |
| `09_usuarios_configuracion_y_auditoria.sql` | Usuarios y roles RBAC, parámetros normativos, versión de App Móvil y tamaño de tablas PostgreSQL. |

## Cómo ejecutarlos desde el servidor (PuTTY)
```bash
source /var/www/aguatrack/backend/.env
PGPASSWORD="$DB_PASSWORD" psql -h "$DB_HOST" -p "${DB_PORT:-5432}" -U "$DB_USER" -d "$DB_NAME" -f /var/www/aguatrack/backend/scripts/sql/01_dashboard_y_resumen_general.sql
```
*(También pueden abrirse y ejecutarse por bloques directamente desde **pgAdmin 4** o **DBeaver**).*
