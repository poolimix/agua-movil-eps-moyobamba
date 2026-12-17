import { useEffect, useState } from 'react';
import Layout from '../components/Layout';
import api from '../config/api';
import FleetLiveMap from '../components/FleetLiveMap';
import VolumeTripsTrendChart from '../components/dashboard/VolumeTripsTrendChart';
import SanitaryControlRunChart from '../components/dashboard/SanitaryControlRunChart';
import { sanitizeOperationalDate, validateDriverAssignmentSanity } from '../utils/dashboardSanitizer';
import AnalyticsMetasYProyecciones from '../components/dashboard/AnalyticsMetasYProyecciones';
import ExecutiveAnalyticsShowcase from '../components/dashboard/ExecutiveAnalyticsShowcase';
import './DashboardPage.css';

interface TendenciaItem {
  fecha: string;
  litros: number;
  entregas: number;
}

interface CalidadHistoricoItem {
  id: number;
  fecha: string;
  cloro_residual_ppm: string | number;
  turbiedad_ntu: string | number;
  conforme_sanitario: boolean;
  aspecto_organoleptico: string;
  cisterna_placa: string;
  conductor: string;
}

export default function DashboardPage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<Date>(new Date());
  const [selectedCisternaPlaca, setSelectedCisternaPlaca] = useState<string | null>(null);

  // Año Fiscal y Date Range Filter States
  const [anioFiscal, setAnioFiscal] = useState<number>(() => new Date().getFullYear());
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [hoverDate, setHoverDate] = useState<string | null>(null);
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const [pickerMonth, setPickerMonth] = useState<Date>(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });

  const toIsoDate = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  useEffect(() => {
    fetchStats();
  }, []);

  useEffect(() => {
    if (!autoRefresh) return;
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      fetchStats(false);
    }, 15000); // 15 segundos en tiempo real (pausado en segundo plano)
    return () => clearInterval(interval);
  }, [autoRefresh, startDate, endDate, anioFiscal]);

  const fetchStats = async (showLoadingState = true, overrideStart?: string, overrideEnd?: string, overrideAnio?: number) => {
    try {
      if (showLoadingState) setLoading(true);
      setFetchError(null);
      const sDate = overrideStart !== undefined ? overrideStart : startDate;
      const eDate = overrideEnd !== undefined ? overrideEnd : endDate;
      const targetAnio = overrideAnio !== undefined ? overrideAnio : anioFiscal;

      let endpoint = '/dashboard/stats';
      const params = new URLSearchParams();
      params.append('anio', String(targetAnio));
      if (sDate) params.append('fecha_inicio', sDate);
      if (eDate) params.append('fecha_fin', eDate);
      if (params.toString()) {
        endpoint += `?${params.toString()}`;
      }

      const res = await api.get(endpoint);
      setData(res.data);
      setLastUpdated(new Date());
    } catch (err: any) {
      console.error('Error fetching dashboard data:', err);
      setFetchError(err?.response?.data?.message || 'No se pudo conectar con el servidor para actualizar los indicadores.');
    } finally {
      if (showLoadingState) setLoading(false);
    }
  };

  // Helper date formatter: YYYY-MM-DD to DD/MM/YYYY
  const formatDisplayDate = (dStr: string) => {
    if (!dStr) return '';
    const parts = dStr.split('-');
    if (parts.length === 3) return `${parts[2]}/${parts[1]}/${parts[0]}`;
    return dStr;
  };

  // Calendar calculations
  const month1Date = new Date(pickerMonth.getFullYear(), pickerMonth.getMonth(), 1);
  const month2Date = new Date(pickerMonth.getFullYear(), pickerMonth.getMonth() + 1, 1);

  const prevMonth = () => {
    setPickerMonth(new Date(pickerMonth.getFullYear(), pickerMonth.getMonth() - 1, 1));
  };

  const nextMonth = () => {
    setPickerMonth(new Date(pickerMonth.getFullYear(), pickerMonth.getMonth() + 1, 1));
  };

  const monthNames = [
    'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
    'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
  ];

  const renderMonthCalendar = (dateObj: Date) => {
    const year = dateObj.getFullYear();
    const month = dateObj.getMonth();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    // In JS, getDay(): 0 is Sunday, 1 is Monday ... 6 is Saturday.
    // We want Monday = 0, Sunday = 6
    const firstDayIndex = (new Date(year, month, 1).getDay() + 6) % 7;

    const days = [];
    // Leading blanks
    for (let i = 0; i < firstDayIndex; i++) {
      days.push(<div key={`blank-${i}`} className="cal-cell empty"></div>);
    }

    // Days of month
    for (let d = 1; d <= daysInMonth; d++) {
      const monthStr = String(month + 1).padStart(2, '0');
      const dayStr = String(d).padStart(2, '0');
      const dateStr = `${year}-${monthStr}-${dayStr}`;

      const isStart = startDate === dateStr;
      const isEnd = endDate === dateStr;
      
      const compDate = endDate || hoverDate;
      const inRange = Boolean(
        startDate && compDate && 
        ((dateStr > startDate && dateStr < compDate) || (dateStr < startDate && dateStr > compDate))
      );

      let cellClass = 'cal-cell day-num';
      if (isStart) cellClass += ' range-start';
      if (isEnd) cellClass += ' range-end';
      if (inRange) cellClass += ' in-range';

      days.push(
        <div
          key={dateStr}
          className={cellClass}
          onClick={() => handleDayClick(dateStr)}
          onMouseEnter={() => {
            if (startDate && !endDate) {
              setHoverDate(dateStr);
            }
          }}
        >
          <span>{d}</span>
        </div>
      );
    }

    return (
      <div className="single-month-cal">
        <div className="cal-month-title">
          {monthNames[month]} {year}
        </div>
        <div className="cal-weekdays-row">
          <span>Lu</span>
          <span>Ma</span>
          <span>Mi</span>
          <span>Ju</span>
          <span>Vi</span>
          <span>Sá</span>
          <span>Do</span>
        </div>
        <div className="cal-days-grid">{days}</div>
      </div>
    );
  };

  const handleDayClick = (dateStr: string) => {
    if (!startDate || (startDate && endDate)) {
      setStartDate(dateStr);
      setEndDate('');
      setHoverDate(null);
    } else if (startDate && !endDate) {
      if (dateStr < startDate) {
        setStartDate(dateStr);
        setEndDate('');
      } else {
        setEndDate(dateStr);
        setHoverDate(null);
      }
    }
  };

  const applyPreset = (start: string, end: string) => {
    setStartDate(start);
    setEndDate(end);
    setIsPickerOpen(false);
    fetchStats(true, start, end);
  };

  const handleApplyFilter = () => {
    setIsPickerOpen(false);
    fetchStats(true, startDate, endDate);
  };

  const handleClearFilter = () => {
    setStartDate('');
    setEndDate('');
    setHoverDate(null);
    setIsPickerOpen(false);
    fetchStats(true, '', '');
  };

  const isFilterActive = Boolean(startDate || endDate);


  const kpis = data?.kpis || {
    totalBeneficiarios: data?.totalBeneficiarios || 0,
    totalPersonas: data?.kpis?.totalPersonas || 0,
    programacionesActivas: data?.programacionesActivas || 0,
    entregasRealizadas: data?.entregasRealizadas || 0,
    totalLitros: data?.totalLitros || 0,
    totalM3: ((data?.totalLitros || 0) / 1000).toFixed(2),
    volumenRepartidoLitros: data?.totalLitros || 0,
    volumenRepartidoM3: ((data?.totalLitros || 0) / 1000).toFixed(2),
    volumenPromedioFamilia: 0,
    volumenPromedioPersona: 0,
    poblacionBeneficiada: 0,
    familiasAtendidas: 0,
    montoTotalSoles: (((data?.totalLitros || 0) / 1000) * 39.13).toFixed(2),
    tarifaRefM3: 39.13,
    metaMensualLitros: 10000,
    avanceMetaPct: 0
  };

  const vales = data?.vales || { total_vales: 0, entregados: 0, pendientes: 0, tasa_canje: 0 };
  const calidad = data?.calidad || {
    promedio_cloro_ppm: 0,
    promedio_turbiedad_ntu: 0,
    conformes: 0,
    total_controles: 0,
    cumplimiento_pct: 0
  };
  const flota = data?.flota || { total: 0, operativas: 0, capacidad_total_litros: 0, cisternas: [] };
  const cisternasUbicaciones = data?.cisternas_ubicaciones || flota.cisternas || [];
  const tendencia: TendenciaItem[] = data?.tendencia || [];
  const calidadHistorico: CalidadHistoricoItem[] = data?.calidadHistorico || [];

  // Normalización de fechas para gráfico de tendencia (date-fns)
  const tendenciaSaneada = tendencia.map((t) => ({
    ...t,
    fecha: sanitizeOperationalDate(t.fecha).formattedDisplay,
  }));

  // Validación de integridad operativa de la flota
  const driverAlerts = validateDriverAssignmentSanity(cisternasUbicaciones);

  return (
    <Layout>
      <div className="dash-container">
        {/* TOP HEADER WITH CONTROLS & DATE FILTER */}
        <header className="dash-header">
          <div className="dash-header-left">
            <div className="dash-badge-live">
              <span className="live-dot"></span>
              <span className="live-text">EN VIVO • EPS MOYOBAMBA</span>
            </div>
            <h1 className="dash-title">Dashboard</h1>

            {/* Quick Actions (Año Fiscal, Auto-refresh & Actualizar) */}
            <div className="dash-header-subactions">
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  background: '#eff6ff',
                  border: '1px solid #bfdbfe',
                  borderRadius: 8,
                  padding: '4px 10px',
                }}
                title="Cambiar Año Fiscal (mantiene historial separado por año)"
              >
                <span style={{ fontSize: 11.5, fontWeight: 800, color: '#1d4ed8' }}>📅 Año:</span>
                <select
                  value={anioFiscal}
                  onChange={(e) => {
                    const nextAnio = parseInt(e.target.value, 10);
                    setAnioFiscal(nextAnio);
                    setStartDate('');
                    setEndDate('');
                    setPickerMonth(new Date(nextAnio, 0, 1));
                    fetchStats(true, '', '', nextAnio);
                  }}
                  style={{ border: 'none', background: 'transparent', fontWeight: 900, fontSize: 12.5, color: '#0f172a', cursor: 'pointer', outline: 'none' }}
                >
                  <option value={2026}>2026</option>
                  <option value={2027}>2027</option>
                  <option value={2028}>2028</option>
                </select>
              </div>

              <label className="auto-refresh-switch" title="Actualiza automáticamente cada 15 segundos">
                <input 
                  type="checkbox" 
                  checked={autoRefresh} 
                  onChange={(e) => setAutoRefresh(e.target.checked)} 
                />
                <span className="switch-slider"></span>
                <span className="switch-text">Auto</span>
              </label>

              <button 
                className={`refresh-action-btn ${loading ? 'loading' : ''}`} 
                onClick={() => fetchStats(true)}
                title="Sincronizar métricas con el servidor"
              >
                <span className="spin-icon">🔄</span>
                <span>Actualizar</span>
              </button>

              <button 
                type="button"
                className="refresh-action-btn"
                onClick={() => {
                  const url = `${window.location.origin}/publico`;
                  navigator.clipboard.writeText(url).then(() => {
                    alert('Enlace público copiado:\n' + url);
                  });
                }}
                title="Copiar link público"
                style={{ background: '#0284c7', color: '#ffffff', borderColor: '#38bdf8', fontWeight: 700 }}
              >
                <span>📋 Link Público</span>
              </button>

              <a
                href="/publico"
                target="_blank"
                rel="noopener noreferrer"
                className="refresh-action-btn"
                title="Abrir vista pública"
                style={{ textDecoration: 'none', background: '#f8fafc', color: '#0369a1', borderColor: '#bae6fd', fontWeight: 600 }}
              >
                <span>🌐 Público</span>
              </a>

              <span className="last-sync-time-inline">
                <strong>{lastUpdated.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' })}</strong>
              </span>
            </div>
          </div>

          {/* RIGHT SIDE: DATE RANGE PICKER (Ubicado en el recuadro superior derecho) */}
          <div className="dash-header-right">
            <div className="date-range-picker-box">
              <div 
                className={`date-inputs-trigger ${isPickerOpen ? 'active' : ''} ${isFilterActive ? 'has-filter' : ''}`}
                onClick={() => setIsPickerOpen(!isPickerOpen)}
                title="Filtrar por rango de fechas (Inicio y Fin)"
              >
                <div className="date-slot">
                  <span className="slot-label">INICIO</span>
                  <div className="slot-val-row">
                    <span className="slot-val">{startDate ? formatDisplayDate(startDate) : 'Seleccionar'}</span>
                    <span className="cal-icon">📅</span>
                  </div>
                </div>

                <div className="slot-divider"></div>

                <div className="date-slot">
                  <span className="slot-label">FIN</span>
                  <div className="slot-val-row">
                    <span className="slot-val">{endDate ? formatDisplayDate(endDate) : 'Seleccionar'}</span>
                    <span className="cal-icon">📅</span>
                  </div>
                </div>
              </div>

              {/* DUAL MONTH CALENDAR DROPDOWN */}
              {isPickerOpen && (
                <div className="dual-calendar-dropdown">
                  <div className="cal-dropdown-header">
                    <button type="button" className="cal-nav-btn prev" onClick={prevMonth} title="Mes anterior">
                      ‹
                    </button>
                    <span className="cal-header-hint">Seleccione fecha inicial (Inicio) y final (Fin)</span>
                    <button type="button" className="cal-nav-btn next" onClick={nextMonth} title="Mes siguiente">
                      ›
                    </button>
                  </div>

                  <div className="dual-months-wrapper">
                    {renderMonthCalendar(month1Date)}
                    {renderMonthCalendar(month2Date)}
                  </div>

                  {/* QUICK PRESETS DINÁMICOS */}
                  <div className="cal-presets-row">
                    <button
                      type="button"
                      className="preset-btn"
                      onClick={() => {
                        const hoy = toIsoDate(new Date());
                        applyPreset(hoy, hoy);
                      }}
                    >
                      Hoy
                    </button>
                    <button
                      type="button"
                      className="preset-btn"
                      onClick={() => {
                        const fin = new Date();
                        const ini = new Date();
                        ini.setDate(fin.getDate() - 6);
                        applyPreset(toIsoDate(ini), toIsoDate(fin));
                      }}
                    >
                      Últimos 7 días
                    </button>
                    <button
                      type="button"
                      className="preset-btn"
                      onClick={() => {
                        const now = new Date();
                        const ini = new Date(now.getFullYear(), now.getMonth(), 1);
                        const fin = new Date(now.getFullYear(), now.getMonth() + 1, 0);
                        applyPreset(toIsoDate(ini), toIsoDate(fin));
                      }}
                    >
                      Este Mes
                    </button>
                    <button
                      type="button"
                      className="preset-btn"
                      onClick={() => {
                        const now = new Date();
                        const ini = new Date(now.getFullYear(), now.getMonth() - 1, 1);
                        const fin = new Date(now.getFullYear(), now.getMonth(), 0);
                        applyPreset(toIsoDate(ini), toIsoDate(fin));
                      }}
                    >
                      Mes Anterior
                    </button>
                    <button type="button" className="preset-btn" onClick={handleClearFilter}>Todo el Año</button>
                  </div>

                  {/* FOOTER ACTIONS */}
                  <div className="cal-dropdown-footer">
                    <button type="button" className="btn-cal-clear" onClick={handleClearFilter}>
                      Limpiar
                    </button>
                    <div className="cal-footer-right">
                      <button type="button" className="btn-cal-cancel" onClick={() => setIsPickerOpen(false)}>
                        Cerrar
                      </button>
                      <button type="button" className="btn-cal-apply" onClick={handleApplyFilter}>
                        Aplicar Filtro
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* OFFICIAL PRINT HEADER (Only shows when printing report) */}
        <div className="official-print-header">
          <div className="print-brand-row">
            <div>
              <h2 style={{ margin: 0, fontSize: 18, fontWeight: 'bold' }}>EMPRESA PRESTADORA DE SERVICIOS DE SANEAMIENTO — EPS MOYOBAMBA S.A.</h2>
              <p style={{ margin: '3px 0 0', fontSize: 12, color: '#475569' }}>Gerencia de Operaciones • Sistema de Distribución de Agua Móvil (Agua Móvil)</p>
            </div>
            <div style={{ textAlign: 'right', fontSize: 11, color: '#64748b' }}>
              Fecha Emisión: <strong>{new Date().toLocaleDateString('es-PE')}</strong>
            </div>
          </div>
          <hr style={{ margin: '10px 0', borderColor: '#cbd5e1' }} />
          <div style={{ background: '#f8fafc', padding: '8px 12px', borderRadius: 6, border: '1px solid #e2e8f0' }}>
            <strong style={{ fontSize: 13, color: '#0f172a' }}>REPORTE ESPECÍFICO DE FISCALIZACIÓN Y CONTROL OPERATIVO</strong>
            <div style={{ fontSize: 12, color: '#334155', marginTop: 4 }}>
              Periodo Filtrado: <strong>{startDate ? formatDisplayDate(startDate) : 'Inicio Histórico'}</strong> hasta <strong>{endDate ? formatDisplayDate(endDate) : 'Fecha Actual'}</strong>
            </div>
          </div>
        </div>

        {/* EXECUTIVE REPORT BANNER (Visible cuando hay filtro activo) */}
        {isFilterActive && (
          <section className="period-report-banner">
            <div className="report-banner-left">
              <div className="report-badge-tag">📊 REPORTE ESPECÍFICO POR FECHAS (FILTRO ACTIVO)</div>
              <h2 className="report-period-title">
                Periodo Evaluado: <strong>{startDate ? formatDisplayDate(startDate) : 'Histórico'}</strong> al <strong>{endDate ? formatDisplayDate(endDate) : 'Presente'}</strong>
              </h2>
              <div className="report-stat-pills">
                <span className="stat-pill">🚰 Volumen: <strong>{Number(kpis.totalLitros).toLocaleString('es-PE')} L</strong> ({kpis.totalM3} m³)</span>
                <span className="stat-pill">🚚 Entregas / Viajes: <strong>{kpis.entregasRealizadas}</strong></span>
                <span className="stat-pill">🧪 Calidad Sanitaria: <strong>{calidad.cumplimiento_pct}% Apto</strong></span>
                <span className="stat-pill">🎟️ Vales Canjeados: <strong>{vales.entregados}</strong></span>
              </div>
            </div>

            <div className="report-banner-actions">
              <button 
                type="button" 
                className="btn-print-report" 
                onClick={() => window.print()}
                title="Imprimir o guardar reporte oficial en PDF"
              >
                📄 Imprimir / Reporte PDF
              </button>
              <button 
                type="button" 
                className="btn-clear-report" 
                onClick={handleClearFilter}
                title="Quitar filtro y ver periodo completo"
              >
                ✖ Quitar Filtro
              </button>
            </div>
          </section>
        )}

        {/* ERROR BANNER SI FALLA LA CONEXIÓN AL SERVIDOR */}
        {fetchError && (
          <div style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 12, padding: '10px 16px', marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, color: '#991b1b', fontSize: 13 }}>
            <span>⚠️ {fetchError}</span>
            <button
              type="button"
              onClick={() => fetchStats(true)}
              style={{ background: '#dc2626', color: '#fff', border: 'none', borderRadius: 8, padding: '6px 12px', fontWeight: 700, cursor: 'pointer', fontSize: 12 }}
            >
              Reintentar
            </button>
          </div>
        )}

        {/* EXECUTIVE ANALYTICS SHOWCASE: COMPARATIVA DE BARRAS, ANILLOS CONCÉNTRICOS Y MICRO-GRÁFICOS */}
        <ExecutiveAnalyticsShowcase
          kpis={kpis}
          calidad={calidad}
          vales={vales}
          flota={flota}
          tendencia={data?.tendencia || []}
          sectores={data?.sectores || []}
          loading={loading}
        />

        {/* FLEET OPERATIONAL INTEGRITY ALERT (SI EXISTE INCONSISTENCIA) */}
        {driverAlerts.length > 0 && (
          <div style={{
            background: '#fef2f2',
            border: '1px solid #fecaca',
            borderRadius: 14,
            padding: '12px 18px',
            marginBottom: 16,
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            color: '#b91c1c',
            fontSize: 13,
            fontWeight: 600,
          }}>
            <span style={{ fontSize: 20 }}>⚠️</span>
            <div>
              <strong style={{ display: 'block', color: '#991b1b', marginBottom: 2 }}>Alerta de Integridad de Flota:</strong>
              {driverAlerts.map((msg, i) => (
                <div key={i}>{msg}</div>
              ))}
            </div>
          </div>
        )}

        {/* METAS, PROYECCIONES Y CUMPLIMIENTO INTERACTIVO */}
        <AnalyticsMetasYProyecciones
          anio={anioFiscal}
          sectoresSemanal={data?.sectores_semanal}
          sectoresMensual={data?.sectores_mensual}
          avanceConvenioSectores={data?.avance_convenio_sectores}
          metasBeneficiarios={data?.metas_beneficiarios}
          objetivoGlobal={data?.objetivo_global}
          programacionesAvance={data?.programaciones_avance}
          ejecucionPresupuestal={data?.ejecucion_presupuestal}
        />

        {/* ROW OF MAIN CHARTS */}
        <div className="charts-main-grid">
          {/* CHART 1: TENDENCIA TEMPORAL */}
          <div className="chart-panel">
            <div className="panel-header">
              <div>
                <h2 className="panel-title">📊 Tendencia de Reparto</h2>
                <p className="panel-subtitle">
                  Litros entregados vs. viajes
                  {data?.rango_entregas?.fecha_fin && (
                    <> • Hasta el <strong>{formatDisplayDate(data.rango_entregas.fecha_fin)}</strong></>
                  )}
                </p>
              </div>
              {data?.rango_entregas?.fecha_fin && (
                <div className="sanitary-norm-tag" style={{ background: '#eff6ff', color: '#1d4ed8', borderColor: '#bfdbfe' }}>
                  <span>Al {formatDisplayDate(data.rango_entregas.fecha_fin)}</span>
                </div>
              )}
            </div>

            <VolumeTripsTrendChart data={tendenciaSaneada} />
          </div>

          {/* CHART 2: CONTROL SANITARIO */}
          <div className="chart-panel">
            <div className="panel-header">
              <div>
                <h2 className="panel-title">🧪 Cloro Residual y Turbiedad</h2>
                <p className="panel-subtitle">
                  Control sanitario (Cloro ≥ 0.5 mg/L • Turb. ≤ 5.0 UNT)
                  {calidad.fecha_max && (
                    <> • Al <strong>{formatDisplayDate(calidad.fecha_max)}</strong></>
                  )}
                </p>
              </div>
              <div className="sanitary-norm-tag">
                <span>{calidad.total_controles || 0} muestras</span>
              </div>
            </div>

            <SanitaryControlRunChart
              historico={calidadHistorico}
              serieDiaria={data?.calidad_diaria || []}
              promedioCloro={calidad.promedio_cloro_ppm}
              promedioTurbiedad={calidad.promedio_turbiedad_ntu}
              pctCumplimiento={calidad.cumplimiento_pct}
              totalConformes={calidad.conformes}
              totalControles={calidad.total_controles}
            />
          </div>
        </div>

        {/* LIVE FLEET MAP MONITOREO SATELITAL GPS */}
        <div id="fleet-live-map-section">
          <FleetLiveMap 
            cisternas={cisternasUbicaciones} 
            onRefresh={() => fetchStats(false)} 
            onSelectCisterna={(placa) => setSelectedCisternaPlaca(placa === selectedCisternaPlaca ? null : placa)}
            selectedCisternaPlaca={selectedCisternaPlaca}
          />
        </div>
      </div>
    </Layout>
  );
}

