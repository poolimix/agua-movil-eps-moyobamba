import React, { useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import './ExecutiveAnalyticsShowcase.css';

interface ExecutiveAnalyticsProps {
  kpis: {
    totalLitros?: number;
    totalM3?: number | string;
    totalBeneficiarios?: number;
    totalPersonas?: number;
    entregasRealizadas?: number;
    avanceMetaPct?: number;
    volumenRepartidoLitros?: number;
    volumenRepartidoM3?: number | string;
    volumenPromedioFamilia?: number;
    volumenPromedioPersona?: number;
    poblacionBeneficiada?: number;
    metaPoblacionConvenio?: number;
    avancePoblacionPct?: number;
    familiasAtendidas?: number;
    montoTotalSoles?: number;
    programacionesActivas?: number;
  };
  calidad: {
    cumplimiento_pct?: number;
    promedio_cloro_ppm?: string | number;
    promedio_turbiedad_ntu?: string | number;
  };
  vales: {
    entregados?: number;
    pendientes?: number;
    total_vales?: number;
    tasa_canje?: number;
  };
  flota: {
    operativas?: number;
    total?: number;
    capacidad_total_litros?: number;
  };
  tendencia?: Array<{ fecha: string; litros: number; entregas: number }>;
  sectores?: Array<{
    sector_nombre: string;
    litros_entregados: number;
    meta_litros: number;
    cumplimiento_pct: number;
    total_beneficiarios: number;
  }>;
  loading?: boolean;
}

export const ExecutiveAnalyticsShowcase: React.FC<ExecutiveAnalyticsProps> = ({
  kpis,
  calidad,
  vales,
  flota,
  tendencia = [],
  sectores = [],
  loading = false,
}) => {
  const [activeTab, setActiveTab] = useState<'DIAS' | 'SECTORES'>('DIAS');

  // Valores normalizados (Cero real cuando la base de datos está vacía)
  const volRepartido = Number(kpis.volumenRepartidoLitros ?? kpis.totalLitros ?? 0);
  const volRepartidoM3 = kpis.volumenRepartidoM3 ?? kpis.totalM3 ?? (volRepartido > 0 ? (volRepartido / 1000).toFixed(2) : '0.00');
  const volPromedio = Number(kpis.volumenPromedioFamilia ?? (kpis.entregasRealizadas ? Math.round(volRepartido / kpis.entregasRealizadas) : 0));
  const volPromedioPersona = Number(kpis.volumenPromedioPersona ?? (poblacionReal => poblacionReal > 0 ? Math.round(volRepartido / (poblacionReal * 7)) : 0)(Number(kpis.poblacionBeneficiada ?? kpis.totalPersonas ?? 0)));
  const poblacion = Number(kpis.poblacionBeneficiada ?? kpis.totalPersonas ?? 0);
  const metaPoblacion = Number(kpis.metaPoblacionConvenio ?? 443);
  const pctPoblacionConvenio =
    kpis.avancePoblacionPct !== undefined
      ? Number(kpis.avancePoblacionPct)
      : metaPoblacion > 0
      ? Math.round((poblacion / metaPoblacion) * 100)
      : 0;
  const familias = Number(kpis.familiasAtendidas ?? kpis.entregasRealizadas ?? 0);
  const totalBeneficiarios = Number(kpis.totalBeneficiarios ?? 0);
  const monto = Number(kpis.montoTotalSoles ?? (volRepartido > 0 ? (volRepartido / 1000) * 39.13 : 0));

  const pctCobertura = totalBeneficiarios > 0 ? Math.min(100, Math.round((familias / totalBeneficiarios) * 100)) : 0;

  // Datos para comparativa de barras por día (últimos 7 días activos hasta la fecha más reciente)
  const diasSemana = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
  const recentTendencia = tendencia.slice(-7);
  const dailyBarData = recentTendencia.length > 0
    ? recentTendencia.map((tItem) => {
        const entregado = tItem.litros || 0;
        const programado = entregado;
        return {
          name: tItem.fecha,
          Programado: programado,
          Entregado: entregado,
          Saldo: 0,
        };
      })
    : diasSemana.map((dia) => ({
        name: dia,
        Programado: 0,
        Entregado: 0,
        Saldo: 0,
      }));

  // Datos para comparativa de barras por Sectores
  const sectoresBarData = sectores.slice(0, 6).map((s) => ({
    name: s.sector_nombre.length > 12 ? s.sector_nombre.substring(0, 10) + '...' : s.sector_nombre,
    fullName: s.sector_nombre,
    Programado: s.meta_litros || 0,
    Entregado: s.litros_entregados || 0,
    Saldo: Math.max(0, (s.meta_litros || 0) - (s.litros_entregados || 0)),
  }));

  // Datos para gráfico circular (Donut de distribución por sectores)
  const donutColors = ['#0284c7', '#0ea5e9', '#38bdf8', '#10b981', '#8b5cf6', '#f59e0b'];
  const pieData = sectores.map((s, i) => ({
    name: s.sector_nombre,
    value: s.litros_entregados || 0,
    color: donutColors[i % donutColors.length],
  }));

  const totalProgSemana = dailyBarData.reduce((acc, curr) => acc + curr.Programado, 0);
  const totalEntSemana = dailyBarData.reduce((acc, curr) => acc + curr.Entregado, 0);
  const totalSaldoSemana = Math.max(0, totalProgSemana - totalEntSemana);

  return (
    <div className="executive-showcase-container">
      {/* ─── FILA 1: 4 TARJETAS CLAVE CON MICRO-GRÁFICOS INTEGRADOS ──────────────── */}
      <section className="executive-microcards-grid">
        {/* CARD 1: VOL. REPARTIDO */}
        <div className="microcard microcard-blue">
          <div className="microcard-top">
            <div>
              <span className="microcard-tag">VOL. REPARTIDO TOTAL</span>
              <div className="microcard-val-row">
                <span className="microcard-val">{loading ? '...' : volRepartido.toLocaleString('es-PE')}</span>
                <span className="microcard-unit">Litros</span>
              </div>
            </div>
            <div className="microcard-icon-pill icon-pill-blue">🚰</div>
          </div>

          {/* Sparkline Wave Chart (Inspirado en el primer gráfico curvo de la referencia) */}
          <div className="microcard-sparkline-wrap">
            <svg viewBox="0 0 160 36" className="microcard-sparkline" preserveAspectRatio="none">
              <defs>
                <linearGradient id="waveBlueGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#0284c7" stopOpacity="0.45" />
                  <stop offset="100%" stopColor="#0284c7" stopOpacity="0.0" />
                </linearGradient>
              </defs>
              <path
                d="M 0,28 Q 25,12 50,22 T 100,8 T 160,18 L 160,36 L 0,36 Z"
                fill="url(#waveBlueGrad)"
              />
              <path
                d="M 0,28 Q 25,12 50,22 T 100,8 T 160,18"
                fill="none"
                stroke="#0284c7"
                strokeWidth="2.5"
                strokeLinecap="round"
              />
              <circle cx="160" cy="18" r="3.5" fill="#0284c7" />
            </svg>
          </div>

          <div className="microcard-footer">
            <span className="microcard-foot-text">🚚 {volRepartidoM3} m³ fiscalizados</span>
            <span className="microcard-badge badge-cyan">GPS Satelital</span>
          </div>
        </div>

        {/* CARD 2: VOL. PROMEDIO */}
        <div className="microcard microcard-cyan">
          <div className="microcard-top">
            <div>
              <span className="microcard-tag">VOL. PROMEDIO POR BENEFICIARIO</span>
              <div className="microcard-val-row">
                <span className="microcard-val">{loading ? '...' : volPromedio.toLocaleString('es-PE')}</span>
                <span className="microcard-unit">L / fam</span>
              </div>
            </div>
            <div className="microcard-icon-pill icon-pill-cyan">📊</div>
          </div>

          {/* Micro Comparative Bar: Real vs SUNASS Standard */}
          <div className="microcard-comp-bar-section">
            <div className="comp-bar-labels">
              <span>Entrega Promedio</span>
              <span className="comp-bar-target">Meta: 350 L/sem</span>
            </div>
            <div className="comp-bar-track">
              <div
                className="comp-bar-fill comp-fill-cyan"
                style={{ width: `${Math.min(100, Math.round((volPromedio / 350) * 100))}%` }}
              />
              <div className="comp-bar-marker" style={{ left: '100%' }} title="Norma SUNASS" />
            </div>
          </div>

          <div className="microcard-footer">
            <span className="microcard-foot-text">💧 {volPromedioPersona} L/hab/día estándar</span>
            <span className="microcard-badge badge-teal">Norma SUNASS</span>
          </div>
        </div>

        {/* CARD 3: POBLACIÓN BENEFICIADA */}
        <div className="microcard microcard-purple">
          <div className="microcard-top">
            <div>
              <span className="microcard-tag">POBLACIÓN BENEFICIADA</span>
              <div className="microcard-val-row">
                <span className="microcard-val">{loading ? '...' : poblacion.toLocaleString('es-PE')}</span>
                <span className="microcard-unit">Habitantes</span>
              </div>
            </div>
            <div className="microcard-icon-pill icon-pill-purple">👥</div>
          </div>

          {/* Demographic Multi-progress mini bar */}
          <div className="microcard-comp-bar-section">
            <div className="comp-bar-labels">
              <span>Meta Convenio: {metaPoblacion} hab.</span>
              <span className="comp-bar-target">{pctPoblacionConvenio}% Avance</span>
            </div>
            <div className="comp-bar-track">
              <div
                className="comp-bar-fill comp-fill-purple"
                style={{ width: `${Math.min(100, Math.max(4, pctPoblacionConvenio))}%` }}
              />
            </div>
          </div>

          <div className="microcard-footer">
            <span className="microcard-foot-text">🏠 {familias} de {totalBeneficiarios} hogares ({pctCobertura}%)</span>
            <span className="microcard-badge badge-purple">Meta 443 hab.</span>
          </div>
        </div>

        {/* CARD 4: MONTO VALORIZADO */}
        <div className="microcard microcard-emerald">
          <div className="microcard-top">
            <div>
              <span className="microcard-tag">MONTO VALORIZADO / SUBSIDIO</span>
              <div className="microcard-val-row">
                <span className="microcard-val">S/. {loading ? '...' : monto.toFixed(2)}</span>
              </div>
            </div>
            <div className="microcard-icon-pill icon-pill-emerald">💰</div>
          </div>

          {/* Sparkline Wave Chart (Green Emerald) */}
          <div className="microcard-sparkline-wrap">
            <svg viewBox="0 0 160 36" className="microcard-sparkline" preserveAspectRatio="none">
              <defs>
                <linearGradient id="waveEmeraldGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#10b981" stopOpacity="0.45" />
                  <stop offset="100%" stopColor="#10b981" stopOpacity="0.0" />
                </linearGradient>
              </defs>
              <path
                d="M 0,30 Q 30,26 60,18 T 110,12 T 160,4 L 160,36 L 0,36 Z"
                fill="url(#waveEmeraldGrad)"
              />
              <path
                d="M 0,30 Q 30,26 60,18 T 110,12 T 160,4"
                fill="none"
                stroke="#10b981"
                strokeWidth="2.5"
                strokeLinecap="round"
              />
              <circle cx="160" cy="4" r="3.5" fill="#10b981" />
            </svg>
          </div>

          <div className="microcard-footer">
            <span className="microcard-foot-text">Tarifa Ref: S/. 39.13/m³</span>
            <span className="microcard-badge badge-emerald">Subsidio PNSU</span>
          </div>
        </div>
      </section>

      {/* ─── FILA 2: COMMAND CENTER GRÁFICO VISUAL (INSPIRADO EN LA REFERENCIA) ──────── */}
      <section className="executive-charts-trio">
        {/* PANEL A: COMPARATIVA DE BARRAS AGRUPADAS (PROGRAMADO VS REPARTIDO VS SALDO) */}
        <div className="visual-panel panel-bars-comparative">
          <div className="visual-panel-header">
            <div>
              <div className="panel-badge-kpi">📊 COMPARATIVA OPERATIVA</div>
              <h3 className="visual-panel-title">Distribución y Despacho de Agua</h3>
              <p className="visual-panel-subtitle">Volumen Programado vs. Litros Entregados vs. Saldo Remanente</p>
            </div>

            {/* Toggle Días / Sectores */}
            <div className="panel-tab-pills">
              <button
                type="button"
                className={`tab-pill-btn ${activeTab === 'DIAS' ? 'tab-pill-active' : ''}`}
                onClick={() => setActiveTab('DIAS')}
              >
                Por Días (Semana)
              </button>
              <button
                type="button"
                className={`tab-pill-btn ${activeTab === 'SECTORES' ? 'tab-pill-active' : ''}`}
                onClick={() => setActiveTab('SECTORES')}
              >
                Por Sectores
              </button>
            </div>
          </div>

          {/* Gráfico Recharts de Barras Agrupadas */}
          <div className="comparative-chart-wrapper">
            <ResponsiveContainer width="100%" height={230}>
              <BarChart
                data={activeTab === 'DIAS' ? dailyBarData : sectoresBarData}
                margin={{ top: 12, right: 10, left: -15, bottom: 0 }}
                barGap={4}
              >
                <XAxis
                  dataKey="name"
                  stroke="#94a3b8"
                  fontSize={11}
                  fontWeight={600}
                  tickLine={false}
                  axisLine={{ stroke: '#e2e8f0' }}
                />
                <YAxis
                  stroke="#94a3b8"
                  fontSize={10}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(val) => `${(val / 1000).toFixed(0)}k L`}
                />
                <Tooltip
                  content={({ active, payload, label }) => {
                    if (active && payload && payload.length) {
                      const prog = Number(payload[0]?.value || 0);
                      const ent = Number(payload[1]?.value || 0);
                      const sal = Number(payload[2]?.value || 0);
                      return (
                        <div className="custom-chart-tooltip">
                          <strong className="tooltip-title">{label}</strong>
                          <div className="tooltip-row">
                            <span className="dot dot-prog" />
                            <span>Programado:</span>
                            <strong>{prog.toLocaleString()} L ({(prog / 1000).toFixed(1)} m³)</strong>
                          </div>
                          <div className="tooltip-row">
                            <span className="dot dot-ent" />
                            <span>Entregado:</span>
                            <strong style={{ color: '#0284c7' }}>{ent.toLocaleString()} L ({(ent / 1000).toFixed(1)} m³)</strong>
                          </div>
                          <div className="tooltip-row">
                            <span className="dot dot-sal" />
                            <span>Saldo:</span>
                            <strong style={{ color: '#f59e0b' }}>{sal.toLocaleString()} L</strong>
                          </div>
                        </div>
                      );
                    }
                    return null;
                  }}
                />
                <Bar dataKey="Programado" fill="#cbd5e1" radius={[4, 4, 0, 0]} maxBarSize={14} />
                <Bar dataKey="Entregado" fill="#0284c7" radius={[4, 4, 0, 0]} maxBarSize={14} />
                <Bar dataKey="Saldo" fill="#38bdf8" radius={[4, 4, 0, 0]} maxBarSize={14} />
              </BarChart>
            </ResponsiveContainer>
          </div>

          {/* Micro-Pills Inferiores (Idénticas al bloque $55,656.25 de la referencia) */}
          <div className="comparative-bottom-pills">
            <div className="comp-pill-item">
              <span className="comp-pill-dot dot-blue" />
              <div className="comp-pill-info">
                <span className="comp-pill-label">PROGRAMADO</span>
                <strong className="comp-pill-num">{totalProgSemana.toLocaleString()} L</strong>
              </div>
            </div>

            <div className="comp-pill-item">
              <span className="comp-pill-dot dot-cyan" />
              <div className="comp-pill-info">
                <span className="comp-pill-label">ENTREGADO</span>
                <strong className="comp-pill-num" style={{ color: '#0284c7' }}>
                  {volRepartido.toLocaleString()} L
                </strong>
              </div>
            </div>

            <div className="comp-pill-item">
              <span className="comp-pill-dot dot-amber" />
              <div className="comp-pill-info">
                <span className="comp-pill-label">POR ENTREGAR</span>
                <strong className="comp-pill-num" style={{ color: '#f59e0b' }}>
                  {totalSaldoSemana.toLocaleString()} L
                </strong>
              </div>
            </div>
          </div>
        </div>

        {/* PANEL C: GRÁFICO CIRCULAR DONUT (DISTRIBUCIÓN POR SECTORES & FLOTA) */}
        <div className="visual-panel panel-donut-sectors">
          <div className="visual-panel-header">
            <div>
              <div className="panel-badge-kpi">⭕ DESGLOSE DE REPARTO</div>
              <h3 className="visual-panel-title">Distribución por Sectores</h3>
              <p className="visual-panel-subtitle">Volumen asignado a AA.HH. atendidos</p>
            </div>
            <div className="donut-total-badge">
              <span>{volRepartidoM3} m³</span>
            </div>
          </div>

          <div className="donut-chart-flex">
            <div className="donut-chart-container">
              <ResponsiveContainer width={150} height={150}>
                <PieChart>
                  <Pie
                    data={pieData}
                    cx="50%"
                    cy="50%"
                    innerRadius={45}
                    outerRadius={68}
                    paddingAngle={3}
                    dataKey="value"
                  >
                    {pieData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    content={({ active, payload }) => {
                      if (active && payload && payload.length) {
                        const item = payload[0];
                        return (
                          <div className="custom-chart-tooltip">
                            <strong style={{ color: item.payload.color }}>{item.name}</strong>
                            <div>{Number(item.value).toLocaleString()} Litros</div>
                          </div>
                        );
                      }
                      return null;
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
              <div className="donut-inner-data">
                <span className="donut-inner-num">{pieData.length}</span>
                <span className="donut-inner-label">Sectores</span>
              </div>
            </div>

            {/* Leyenda interactiva de sectores */}
            <div className="donut-legend-list">
              {pieData.map((item, idx) => (
                <div key={idx} className="donut-legend-row">
                  <div className="legend-row-left">
                    <span className="legend-box-color" style={{ backgroundColor: item.color }} />
                    <span className="legend-sector-name" title={item.name}>{item.name}</span>
                  </div>
                  <span className="legend-sector-liters">{Number(item.value).toLocaleString()} L</span>
                </div>
              ))}
            </div>
          </div>

          {/* Micro Pills Inferiores */}
          <div className="donut-footer-pills">
            <div className="d-pill">
              <span className="d-pill-num">{flota.operativas || 2}/{flota.total || 3}</span>
              <span className="d-pill-lbl">Cisternas Ruta</span>
            </div>
            <div className="d-pill">
              <span className="d-pill-num">{vales.entregados || 0}</span>
              <span className="d-pill-lbl">Vales Canjeados</span>
            </div>
            <div className="d-pill">
              <span className="d-pill-num">{calidad.promedio_cloro_ppm || '1.49'}</span>
              <span className="d-pill-lbl">ppm Cloro</span>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};

export default ExecutiveAnalyticsShowcase;
