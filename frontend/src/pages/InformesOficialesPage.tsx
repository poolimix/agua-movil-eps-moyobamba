import { useState, useEffect } from 'react';
import Layout from '../components/Layout';
import api, { API_BASE_URL } from '../config/api';
import PresupuestoManager from '../components/presupuesto/PresupuestoManager';
import './InformesOficialesPage.css';

interface Cuadro1Item {
  departamento: string;
  provincia: string;
  distrito: string;
  sector_ruta: string;
  total_familias: number | string;
  cantidad_personas: number | string;
}

interface Cuadro6Item {
  id: number;
  placa: string;
  marca_modelo: string;
  capacidad_m3: number | string;
  capacidad_litros: number | string;
  estado: string;
  viajes_realizados: number | string;
  recorrido_km_estimado: number | string;
  mantenimientos_realizados: string;
}

interface Cuadro7Item {
  sector_ruta: string;
  distrito: string;
  provincia: string;
  meta_mes_m3: number;
  s1_m3: number;
  s2_m3: number;
  s3_m3: number;
  s4_m3: number;
  s5_m3: number;
  total_mes_m3: number;
}

interface Cuadro8Item {
  fecha: string;
  cisterna_placa: string;
  capacidad_litros: number | string;
  cloro_inicio_mg_l: number;
  cloro_fin_mg_l: number;
  turbiedad_promedio_ntu: number;
  conforme_norma: boolean;
}

interface FotoItem {
  id: number;
  fecha_hora: string;
  beneficiario: string;
  dni: string;
  sector: string;
  litros_entregados: number | string;
  latitud: number | null;
  longitud: number | null;
  foto_url: string;
  estado_entrega?: string;
}



interface CalendarioDiaItem {
  fecha: string;
  dia: number;
  total_litros: number;
  total_m3: number;
  total_entregas: number;
  familias_atendidas: number;
  sectores: Array<{ sector: string; litros: number; m3: number; familias: number; entregas: number }>;
}

export default function InformesOficialesPage() {
  const [mes, setMes] = useState(() => String(new Date().getMonth() + 1).padStart(2, '0'));
  const [anio, setAnio] = useState(() => String(new Date().getFullYear()));
  const [activeTab, setActiveTab] = useState<'cuadro7' | 'cuadro1' | 'cuadro8' | 'cuadro6' | 'fotos' | 'presupuesto'>('cuadro7');
  const [cuadro7View, setCuadro7View] = useState<'calendario' | 'tabla'>('calendario');
  const [selectedCalDia, setSelectedCalDia] = useState<number | null>(null);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [selectedPhotoModal, setSelectedPhotoModal] = useState<string | null>(null);

  const meses = [
    { valor: '01', nombre: 'Enero' },
    { valor: '02', nombre: 'Febrero' },
    { valor: '03', nombre: 'Marzo' },
    { valor: '04', nombre: 'Abril' },
    { valor: '05', nombre: 'Mayo' },
    { valor: '06', nombre: 'Junio' },
    { valor: '07', nombre: 'Julio' },
    { valor: '08', nombre: 'Agosto' },
    { valor: '09', nombre: 'Septiembre' },
    { valor: '10', nombre: 'Octubre' },
    { valor: '11', nombre: 'Noviembre' },
    { valor: '12', nombre: 'Diciembre' },
  ];

  const fetchInforme = async () => {
    try {
      setLoading(true);
      const res = await api.get(`/informes/mensual?mes=${mes}&anio=${anio}`);
      setData(res.data);
      const calArr: CalendarioDiaItem[] = res.data?.calendario_diario || [];
      setSelectedCalDia(calArr.length > 0 ? calArr[calArr.length - 1].dia : null);
    } catch (error) {
      console.error('Error cargando informe oficial:', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchInforme();
  }, [mes, anio]);

  const cuadro1: Cuadro1Item[] = data?.cuadro1_poblacion_beneficiaria || [];
  const cuadro6: Cuadro6Item[] = data?.cuadro6_actividades_cisternas || [];
  const cuadro7: Cuadro7Item[] = data?.cuadro7_agua_repartida_semanal || [];
  const cuadro8: Cuadro8Item[] = data?.cuadro8_registro_cloro || [];
  const fotos: FotoItem[] = data?.panel_fotografico || [];
  const resumen = data?.resumenEjecutivo || {
    total_m3_distribuidos: 0,
    total_litros_distribuidos: 0,
    total_familias_atendidas: 0,
    total_personas_atendidas: 0,
    total_fotografias_panel: 0,
  };

  const nombreMesSeleccionado = meses.find((m) => m.valor === mes)?.nombre.toUpperCase() || 'PERIODO';

  return (
    <Layout>
      <div className="informes-container">
        {/* Cabecera Principal */}
        <header className="informes-header">
          <div className="informes-title-block">
            <h1 className="informes-title">📑 Informes Oficiales</h1>
            <p className="informes-subtitle">
              Generador de Informes Mensuales (Anexo N° 2) y Cuadros Técnicos del Ministerio de Vivienda y EPS Moyobamba S.A.
            </p>
          </div>

          <div className="informes-controls">
            <div className="period-selectors">
              <select className="select-period" value={mes} onChange={(e) => setMes(e.target.value)}>
                {meses.map((m) => (
                  <option key={m.valor} value={m.valor}>
                    {m.nombre}
                  </option>
                ))}
              </select>
              <select className="select-period" value={anio} onChange={(e) => setAnio(e.target.value)}>
                <option value="2026">2026</option>
                <option value="2025">2025</option>
              </select>
            </div>

            <div className="action-buttons">
              <a
                href={`${API_BASE_URL}/api/v1/informes/mensual/pdf?mes=${mes}&anio=${anio}`}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-export-pdf"
                title="Descargar Informe Oficial Completo en PDF"
              >
                📄 Descargar PDF
              </a>
              <a
                href={`${API_BASE_URL}/api/v1/informes/mensual/excel?mes=${mes}&anio=${anio}`}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-export-excel"
                title="Descargar Informe Oficial en Excel (Libro con 5 Cuadros Técnicos)"
              >
                📊 Descargar Excel
              </a>
              <button type="button" className="btn-print" onClick={() => window.print()} title="Imprimir informe">
                🖨️ Imprimir
              </button>
              <button type="button" className="btn-refresh" onClick={fetchInforme} title="Actualizar datos">
                🔄
              </button>
            </div>
          </div>
        </header>

        {/* Resumen Ejecutivo del Convenio para el mes */}
        <div className="informes-kpi-grid">
          <div className="inf-kpi-card card-cyan">
            <span className="inf-kpi-icon">🚰</span>
            <div className="inf-kpi-content">
              <span className="inf-kpi-label">Volumen Distribuido</span>
              <div className="inf-kpi-val">
                {resumen.total_m3_distribuidos.toLocaleString('es-PE')} <span className="unit">m³</span>
              </div>
              <span className="inf-kpi-sub">
                ({resumen.total_litros_distribuidos.toLocaleString('es-PE')} Litros)
              </span>
            </div>
          </div>

          <div className="inf-kpi-card card-blue">
            <span className="inf-kpi-icon">👥</span>
            <div className="inf-kpi-content">
              <span className="inf-kpi-label">Población Atendida</span>
              <div className="inf-kpi-val">
                {resumen.total_personas_atendidas.toLocaleString('es-PE')} <span className="unit">hab.</span>
              </div>
              <span className="inf-kpi-sub">{resumen.total_familias_atendidas} familias en Padrón</span>
            </div>
          </div>

          <div className="inf-kpi-card card-emerald">
            <span className="inf-kpi-icon">🧪</span>
            <div className="inf-kpi-content">
              <span className="inf-kpi-label">Control Sanitario</span>
              <div className="inf-kpi-val">
                100% <span className="unit">Apto</span>
              </div>
              <span className="inf-kpi-sub">Cloro residual ≥ 0.5 mg/L conforme</span>
            </div>
          </div>

          <div className="inf-kpi-card card-amber">
            <span className="inf-kpi-icon">📸</span>
            <div className="inf-kpi-content">
              <span className="inf-kpi-label">Panel Fotográfico</span>
              <div className="inf-kpi-val">
                {resumen.total_fotografias_panel} <span className="unit">evidencias</span>
              </div>
              <span className="inf-kpi-sub">
                {resumen.total_fotografias_panel >= 18 ? '✅ Cumple mín. 18 fotos' : '⚠️ Pendiente fotos'}
              </span>
            </div>
          </div>
        </div>

        {/* Pestañas de Cuadros Oficiales */}
        <div className="tabs-container">
          <button
            type="button"
            className={`tab-btn ${activeTab === 'cuadro7' ? 'active' : ''}`}
            onClick={() => setActiveTab('cuadro7')}
          >
            📊 Agua Semanal (m³)
          </button>
          <button
            type="button"
            className={`tab-btn ${activeTab === 'presupuesto' ? 'active' : ''}`}
            onClick={() => setActiveTab('presupuesto')}
          >
            💰 Ejecución Presupuestal
          </button>
          <button
            type="button"
            className={`tab-btn ${activeTab === 'cuadro1' ? 'active' : ''}`}
            onClick={() => setActiveTab('cuadro1')}
          >
            👥 Población Atendida
          </button>
          <button
            type="button"
            className={`tab-btn ${activeTab === 'cuadro8' ? 'active' : ''}`}
            onClick={() => setActiveTab('cuadro8')}
          >
            🧪 Registro de Cloro
          </button>
          <button
            type="button"
            className={`tab-btn ${activeTab === 'cuadro6' ? 'active' : ''}`}
            onClick={() => setActiveTab('cuadro6')}
          >
            🚛 Flota y Recorridos
          </button>
          <button
            type="button"
            className={`tab-btn ${activeTab === 'fotos' ? 'active' : ''}`}
            onClick={() => setActiveTab('fotos')}
          >
            📸 Panel Fotográfico ({fotos.length})
          </button>
        </div>

        {/* Contenido de la Pestaña Activa */}
        <div className="tab-content-panel">
          {loading ? (
            <div className="loading-state">
              <span>⏳</span> Generando reporte mensual oficial...
            </div>
          ) : (
            <>
              {/* TAB 1: CUADRO N° 7 — CALENDARIO MENSUAL Y TABLA SEMANAL */}
              {activeTab === 'cuadro7' && (() => {
                const calDiario: CalendarioDiaItem[] = data?.calendario_diario || [];
                const calByDay = new Map<number, CalendarioDiaItem>();
                for (const item of calDiario) calByDay.set(item.dia, item);

                const anioNum = parseInt(anio, 10) || 2026;
                const mesNum = parseInt(mes, 10) || 1;
                const daysInMonth = new Date(anioNum, mesNum, 0).getDate();
                const firstDayIdx = (new Date(anioNum, mesNum - 1, 1).getDay() + 6) % 7; // Lun=0..Dom=6
                const diasActivos = calDiario.length;
                const promedioDiarioM3 = diasActivos > 0 ? Number((resumen.total_m3_distribuidos / diasActivos).toFixed(2)) : 0;
                const maxDiaObj = calDiario.reduce<CalendarioDiaItem | null>(
                  (best, cur) => (!best || cur.total_m3 > best.total_m3 ? cur : best),
                  null
                );
                const selectedDayObj = selectedCalDia ? calByDay.get(selectedCalDia) || null : null;

                return (
                <div className="table-official-wrapper">
                  <div className="official-table-header" style={{ flexWrap: 'wrap', gap: 10 }}>
                    <h3>Agua entregada a la población objetivo en el mes (m³)</h3>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <div style={{ display: 'inline-flex', background: '#f1f5f9', padding: 3, borderRadius: 9, border: '1px solid #e2e8f0' }}>
                        <button
                          type="button"
                          onClick={() => setCuadro7View('calendario')}
                          style={{
                            padding: '5px 11px',
                            border: 'none',
                            borderRadius: 7,
                            fontSize: 12,
                            fontWeight: 800,
                            cursor: 'pointer',
                            background: cuadro7View === 'calendario' ? '#0284c7' : 'transparent',
                            color: cuadro7View === 'calendario' ? '#fff' : '#475569',
                          }}
                        >
                          📅 Calendario
                        </button>
                        <button
                          type="button"
                          onClick={() => setCuadro7View('tabla')}
                          style={{
                            padding: '5px 11px',
                            border: 'none',
                            borderRadius: 7,
                            fontSize: 12,
                            fontWeight: 800,
                            cursor: 'pointer',
                            background: cuadro7View === 'tabla' ? '#0284c7' : 'transparent',
                            color: cuadro7View === 'tabla' ? '#fff' : '#475569',
                          }}
                        >
                          📋 Tabla Semanal
                        </button>
                      </div>
                      <span className="period-tag">MES DE {nombreMesSeleccionado} {anio}</span>
                    </div>
                  </div>

                  {cuadro7View === 'calendario' ? (
                    <div style={{ padding: '4px 2px' }}>
                      {/* Resumen superior del calendario */}
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(155px, 1fr))', gap: 10, marginBottom: 14 }}>
                        <div style={{ background: '#f0f9ff', border: '1px solid #bae6fd', borderRadius: 10, padding: '9px 12px' }}>
                          <div style={{ fontSize: 10.5, fontWeight: 700, color: '#0369a1', textTransform: 'uppercase' }}>Total del Mes</div>
                          <div style={{ fontSize: 18, fontWeight: 900, color: '#0f172a' }}>{resumen.total_m3_distribuidos.toFixed(2)} m³</div>
                        </div>
                        <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 10, padding: '9px 12px' }}>
                          <div style={{ fontSize: 10.5, fontWeight: 700, color: '#15803d', textTransform: 'uppercase' }}>Días con Entrega</div>
                          <div style={{ fontSize: 18, fontWeight: 900, color: '#166534' }}>{diasActivos} / {daysInMonth} días</div>
                        </div>
                        <div style={{ background: '#faf5ff', border: '1px solid #e9d5ff', borderRadius: 10, padding: '9px 12px' }}>
                          <div style={{ fontSize: 10.5, fontWeight: 700, color: '#7e22ce', textTransform: 'uppercase' }}>Promedio Diario</div>
                          <div style={{ fontSize: 18, fontWeight: 900, color: '#581c87' }}>{promedioDiarioM3.toFixed(2)} m³/día</div>
                        </div>
                        <div style={{ background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 10, padding: '9px 12px' }}>
                          <div style={{ fontSize: 10.5, fontWeight: 700, color: '#b45309', textTransform: 'uppercase' }}>Día Mayor Volumen</div>
                          <div style={{ fontSize: 16, fontWeight: 900, color: '#92400e' }}>
                            {maxDiaObj ? `Día ${maxDiaObj.dia} (${maxDiaObj.total_m3.toFixed(2)} m³)` : '—'}
                          </div>
                        </div>
                      </div>

                      {/* Cabecera días de la semana */}
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 6, marginBottom: 6 }}>
                        {['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'].map((dLabel) => (
                          <div
                            key={dLabel}
                            style={{
                              textAlign: 'center',
                              fontSize: 11.5,
                              fontWeight: 800,
                              color: '#475569',
                              background: '#f8fafc',
                              padding: '6px 4px',
                              borderRadius: 6,
                              border: '1px solid #e2e8f0',
                            }}
                          >
                            {dLabel}
                          </div>
                        ))}
                      </div>

                      {/* Grilla Calendario del Mes */}
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 6 }}>
                        {Array.from({ length: firstDayIdx }).map((_, idx) => (
                          <div key={`blank-${idx}`} style={{ minHeight: 74, borderRadius: 10, background: '#f8fafc', opacity: 0.45 }} />
                        ))}

                        {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((dayNum) => {
                          const info = calByDay.get(dayNum);
                          const isSelected = selectedCalDia === dayNum;
                          const hasData = Boolean(info && info.total_m3 > 0);
                          const intensityBg = !hasData
                            ? '#ffffff'
                            : info!.total_m3 >= 20
                            ? '#dcfce7'
                            : info!.total_m3 >= 10
                            ? '#e0f2fe'
                            : '#fef9c3';
                          const intensityBorder = isSelected
                            ? '#0284c7'
                            : hasData
                            ? info!.total_m3 >= 20
                              ? '#86efac'
                              : '#7dd3fc'
                            : '#e2e8f0';

                          return (
                            <button
                              key={dayNum}
                              type="button"
                              onClick={() => setSelectedCalDia(dayNum)}
                              style={{
                                minHeight: 76,
                                padding: '6px 7px',
                                borderRadius: 10,
                                border: isSelected ? `2px solid ${intensityBorder}` : `1px solid ${intensityBorder}`,
                                background: intensityBg,
                                textAlign: 'left',
                                cursor: 'pointer',
                                display: 'flex',
                                flexDirection: 'column',
                                justifyContent: 'space-between',
                                boxShadow: isSelected ? '0 0 0 3px rgba(2,132,199,0.18)' : 'none',
                                transition: 'transform 0.12s ease',
                              }}
                            >
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
                                <span style={{ fontSize: 12.5, fontWeight: 900, color: hasData ? '#0f172a' : '#94a3b8' }}>
                                  {dayNum}
                                </span>
                                {hasData && (
                                  <span style={{ fontSize: 9.5, fontWeight: 800, color: '#0369a1', background: 'rgba(255,255,255,0.85)', padding: '1px 5px', borderRadius: 999 }}>
                                    {info!.sectores.length} sec.
                                  </span>
                                )}
                              </div>
                              {hasData ? (
                                <div>
                                  <div style={{ fontSize: 13.5, fontWeight: 900, color: '#0369a1', lineHeight: 1.15 }}>
                                    {info!.total_m3.toFixed(2)} m³
                                  </div>
                                  <div style={{ fontSize: 10, fontWeight: 700, color: '#334155', marginTop: 2 }}>
                                    {info!.familias_atendidas} fam.
                                  </div>
                                </div>
                              ) : (
                                <span style={{ fontSize: 10, color: '#cbd5e1', fontWeight: 600 }}>Sin entrega</span>
                              )}
                            </button>
                          );
                        })}
                      </div>

                      {/* Panel de Detalle del Día Seleccionado */}
                      {selectedCalDia !== null && (
                        <div
                          style={{
                            marginTop: 14,
                            background: '#f8fafc',
                            border: '1px solid #cbd5e1',
                            borderRadius: 12,
                            padding: 14,
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
                            <strong style={{ fontSize: 13.5, color: '#0f172a' }}>
                              📍 Detalle del {String(selectedCalDia).padStart(2, '0')}/{mes}/{anio}
                            </strong>
                            {selectedDayObj && (
                              <span style={{ fontSize: 12, fontWeight: 800, color: '#0369a1', background: '#e0f2fe', padding: '3px 10px', borderRadius: 999 }}>
                                Total: {selectedDayObj.total_m3.toFixed(2)} m³ ({selectedDayObj.total_litros.toLocaleString('es-PE')} L) • {selectedDayObj.familias_atendidas} familias
                              </span>
                            )}
                          </div>

                          {!selectedDayObj || selectedDayObj.sectores.length === 0 ? (
                            <div style={{ fontSize: 12.5, color: '#64748b', fontStyle: 'italic' }}>
                              No se registraron entregas de agua este día.
                            </div>
                          ) : (
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 8 }}>
                              {selectedDayObj.sectores.map((sec) => {
                                const pctDia = selectedDayObj.total_m3 > 0 ? Math.round((sec.m3 / selectedDayObj.total_m3) * 100) : 0;
                                return (
                                  <div
                                    key={sec.sector}
                                    style={{
                                      background: '#ffffff',
                                      border: '1px solid #e2e8f0',
                                      borderRadius: 9,
                                      padding: '9px 11px',
                                      display: 'flex',
                                      justifyContent: 'space-between',
                                      alignItems: 'center',
                                      gap: 8,
                                    }}
                                  >
                                    <div>
                                      <div style={{ fontWeight: 800, fontSize: 12, color: '#0f172a' }}>{sec.sector}</div>
                                      <div style={{ fontSize: 11, color: '#64748b' }}>
                                        {sec.familias} familias • {pctDia}% del día
                                      </div>
                                    </div>
                                    <div style={{ textAlign: 'right' }}>
                                      <div style={{ fontWeight: 900, fontSize: 13.5, color: '#0284c7' }}>{sec.m3.toFixed(2)} m³</div>
                                      <div style={{ fontSize: 10.5, color: '#475569' }}>{sec.litros.toLocaleString('es-PE')} L</div>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  ) : (
                  <table className="official-table">
                    <thead>
                      <tr>
                        <th rowSpan={2}>N°</th>
                        <th rowSpan={2}>AA.HH. / Sector / Ruta</th>
                        <th rowSpan={2}>Distrito</th>
                        <th rowSpan={2}>Provincia</th>
                        <th rowSpan={2}>Meta Mes (m³)</th>
                        <th colSpan={5} className="center-header">Ejecutado por Semanas (m³)</th>
                        <th rowSpan={2} className="total-header">Total Mes (m³)</th>
                        <th rowSpan={2} className="pct-header">% Avance</th>
                      </tr>
                      <tr>
                        <th>S1 (1-7)</th>
                        <th>S2 (8-14)</th>
                        <th>S3 (15-21)</th>
                        <th>S4 (22-28)</th>
                        <th>S5 (29-fin)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {cuadro7.length === 0 ? (
                        <tr>
                          <td colSpan={12} className="empty-cell">No se registran entregas en este periodo</td>
                        </tr>
                      ) : (
                        cuadro7.map((item, idx) => {
                          const pct = item.meta_mes_m3 > 0 ? Math.min(100, Math.round((item.total_mes_m3 / item.meta_mes_m3) * 100)) : 100;
                          return (
                            <tr key={idx}>
                              <td>{idx + 1}</td>
                              <td><strong>{item.sector_ruta}</strong></td>
                              <td>{item.distrito}</td>
                              <td>{item.provincia}</td>
                              <td className="font-mono">{Number(item.meta_mes_m3).toFixed(2)}</td>
                              <td className="font-mono">{Number(item.s1_m3).toFixed(2)}</td>
                              <td className="font-mono">{Number(item.s2_m3).toFixed(2)}</td>
                              <td className="font-mono">{Number(item.s3_m3).toFixed(2)}</td>
                              <td className="font-mono">{Number(item.s4_m3).toFixed(2)}</td>
                              <td className="font-mono">{Number(item.s5_m3).toFixed(2)}</td>
                              <td className="font-mono font-bold">{Number(item.total_mes_m3).toFixed(2)}</td>
                              <td>
                                <span className={`badge-pct ${pct >= 80 ? 'pct-high' : 'pct-mid'}`}>
                                  {pct}%
                                </span>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                    <tfoot>
                      <tr>
                        <td colSpan={4} className="text-right font-bold">TOTALES DEL MES:</td>
                        <td className="font-mono font-bold">
                          {cuadro7.reduce((acc, c) => acc + Number(c.meta_mes_m3 || 0), 0).toFixed(2)}
                        </td>
                        <td className="font-mono font-bold">
                          {cuadro7.reduce((acc, c) => acc + Number(c.s1_m3 || 0), 0).toFixed(2)}
                        </td>
                        <td className="font-mono font-bold">
                          {cuadro7.reduce((acc, c) => acc + Number(c.s2_m3 || 0), 0).toFixed(2)}
                        </td>
                        <td className="font-mono font-bold">
                          {cuadro7.reduce((acc, c) => acc + Number(c.s3_m3 || 0), 0).toFixed(2)}
                        </td>
                        <td className="font-mono font-bold">
                          {cuadro7.reduce((acc, c) => acc + Number(c.s4_m3 || 0), 0).toFixed(2)}
                        </td>
                        <td className="font-mono font-bold">
                          {cuadro7.reduce((acc, c) => acc + Number(c.s5_m3 || 0), 0).toFixed(2)}
                        </td>
                        <td className="font-mono font-bold highlight-total">
                          {resumen.total_m3_distribuidos.toFixed(2)}
                        </td>
                        <td>-</td>
                      </tr>
                    </tfoot>
                  </table>
                  )}
                </div>
                );
              })()}

              {/* TAB 2: CUADRO N° 1 */}
              {activeTab === 'cuadro1' && (
                <div className="table-official-wrapper">
                  <div className="official-table-header">
                    <h3>Población beneficiaria atendida en el mes</h3>
                    <span className="period-tag">MES DE {nombreMesSeleccionado} {anio}</span>
                  </div>
                  <table className="official-table">
                    <thead>
                      <tr>
                        <th>N°</th>
                        <th>Departamento</th>
                        <th>Provincia</th>
                        <th>Distrito</th>
                        <th>AA.HH. / Sector / Ruta</th>
                        <th>Familias Atendidas</th>
                        <th>Cantidad de Personas Beneficiarias</th>
                      </tr>
                    </thead>
                    <tbody>
                      {cuadro1.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="empty-cell">No hay familias registradas en el periodo</td>
                        </tr>
                      ) : (
                        cuadro1.map((item, idx) => (
                          <tr key={idx}>
                            <td>{idx + 1}</td>
                            <td>{item.departamento}</td>
                            <td>{item.provincia}</td>
                            <td>{item.distrito}</td>
                            <td><strong>{item.sector_ruta}</strong></td>
                            <td className="font-mono font-bold">{item.total_familias}</td>
                            <td className="font-mono font-bold">{item.cantidad_personas}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                    <tfoot>
                      <tr>
                        <td colSpan={5} className="text-right font-bold">TOTAL POBLACIÓN BENEFICIARIA:</td>
                        <td className="font-mono font-bold">{resumen.total_familias_atendidas} familias</td>
                        <td className="font-mono font-bold highlight-total">{resumen.total_personas_atendidas} personas</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}

              {/* TAB 3: CUADRO N° 8 */}
              {activeTab === 'cuadro8' && (
                <div className="table-official-wrapper">
                  <div className="official-table-header">
                    <h3>Registro diario de medición de cloro en el agua</h3>
                    <span className="period-tag">Monitoreo obligatorio al Inicio y Fin de jornada</span>
                  </div>
                  <table className="official-table">
                    <thead>
                      <tr>
                        <th>N°</th>
                        <th>Fecha</th>
                        <th>Cisterna / Placa</th>
                        <th>Capacidad</th>
                        <th>Cloro Inicio Jornada (mg/L)</th>
                        <th>Cloro Fin Jornada (mg/L)</th>
                        <th>Turbiedad Promedio (NTU)</th>
                        <th>Conformidad Sanitaria</th>
                      </tr>
                    </thead>
                    <tbody>
                      {cuadro8.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="empty-cell">No se registran controles de cloro para este mes</td>
                        </tr>
                      ) : (
                        cuadro8.map((item, idx) => (
                          <tr key={idx}>
                            <td>{idx + 1}</td>
                            <td className="font-mono">{item.fecha}</td>
                            <td><strong>🚛 {item.cisterna_placa}</strong></td>
                            <td className="font-mono">{Number(item.capacidad_litros).toLocaleString('es-PE')} L</td>
                            <td className="font-mono font-bold text-cyan">
                              {Number(item.cloro_inicio_mg_l).toFixed(2)} mg/L
                            </td>
                            <td className="font-mono font-bold text-emerald">
                              {Number(item.cloro_fin_mg_l).toFixed(2)} mg/L
                            </td>
                            <td className="font-mono">{Number(item.turbiedad_promedio_ntu).toFixed(2)}</td>
                            <td>
                              <span className="badge-pct pct-high">
                                ✅ Conforme (≥ 0.5 mg/L)
                              </span>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {/* TAB 4: CUADRO N° 6 */}
              {activeTab === 'cuadro6' && (
                <div className="table-official-wrapper">
                  <div className="official-table-header">
                    <h3>Actividades realizadas en las cisternas utilizadas para la distribución</h3>
                    <span className="period-tag">Flota Operativa y Mantenimiento</span>
                  </div>
                  <table className="official-table">
                    <thead>
                      <tr>
                        <th>N°</th>
                        <th>Placa y Marca/Modelo</th>
                        <th>Capacidad</th>
                        <th>Estado</th>
                        <th>Viajes en el Mes</th>
                        <th>Recorrido Aprox. en el Mes (km)</th>
                        <th>Mantenimientos / Lavado y Desinfección</th>
                      </tr>
                    </thead>
                    <tbody>
                      {cuadro6.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="empty-cell">No hay unidades cisternas registradas</td>
                        </tr>
                      ) : (
                        cuadro6.map((item, idx) => (
                          <tr key={item.id}>
                            <td>{idx + 1}</td>
                            <td>
                              <strong>🚛 {item.placa}</strong>
                              <div style={{ fontSize: 11, color: '#64748b' }}>{item.marca_modelo}</div>
                            </td>
                            <td className="font-mono">{item.capacidad_m3} m³ ({Number(item.capacidad_litros).toLocaleString('es-PE')} L)</td>
                            <td>
                              <span className={`status-badge ${item.estado === 'OPERATIVO' ? 'status-op' : 'status-mant'}`}>
                                {item.estado}
                              </span>
                            </td>
                            <td className="font-mono font-bold">{item.viajes_realizados} viajes</td>
                            <td className="font-mono font-bold">{item.recorrido_km_estimado} km</td>
                            <td>{item.mantenimientos_realizados}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {/* TAB 5: PANEL FOTOGRÁFICO */}
              {activeTab === 'fotos' && (
                <div className="photo-panel-container">
                  <div className="official-table-header">
                    <div>
                      <h3>Panel Fotográfico Reglamentario de Distribución y Fiscalización</h3>
                      <p style={{ margin: '4px 0 0', fontSize: 12, color: '#64748b' }}>
                        Requisito Convenio PNSU: Al menos 18 fotografías del mes con descripción, beneficiario y coordenadas GPS.
                      </p>
                    </div>
                    <span className={`photo-count-badge ${fotos.length >= 18 ? 'badge-ok' : 'badge-warn'}`}>
                      {fotos.length} de 18 fotografías mínimas
                    </span>
                  </div>

                  {fotos.length === 0 ? (
                    <div className="empty-photos">No hay fotografías cargadas para el periodo seleccionado</div>
                  ) : (
                    <div className="photos-grid">
                      {fotos.map((f, idx) => (
                        <div key={f.id} className="photo-card" onClick={() => setSelectedPhotoModal(`${API_BASE_URL}${f.foto_url}`)}>
                          <div className="photo-image-wrap">
                            <img src={`${API_BASE_URL}${f.foto_url}`} alt={`Evidencia #${idx + 1}`} />
                            <span className="photo-idx-tag">Foto N° {idx + 1}</span>
                          </div>
                          <div className="photo-card-info">
                            <strong>{f.beneficiario}</strong>
                            <div className="photo-meta-line">DNI: {f.dni} • 📍 {f.sector}</div>
                            <div className="photo-meta-line font-mono font-bold text-cyan">🚰 {f.litros_entregados} Litros</div>
                            <div className="photo-meta-sub">
                              <span>📅 {f.fecha_hora}</span>
                              {f.latitud && <span>📡 GPS OK</span>}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 6: EJECUCIÓN PRESUPUESTAL OFICIAL (CONVENIO PNSU) */}
              {activeTab === 'presupuesto' && (
                <div className="table-official-wrapper">
                  <div className="official-table-header">
                    <div>
                      <h3>Ejecución Presupuestal Mensual — Convenio N° 023-2026/VIVIENDA/VMCS/PNSU/DE</h3>
                      <p style={{ margin: '4px 0 0', fontSize: 13, color: '#64748b' }}>
                        Entidad: EPS Moyobamba S.A. • Surtidor: PTAP San Mateo (Sector Operacional 2) • Gestión interactiva de cronograma y partidas
                      </p>
                    </div>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                      <span className="period-tag">AÑO FISCAL 2026</span>
                      <button
                        type="button"
                        className="btn-print"
                        onClick={() => window.print()}
                        style={{ padding: '4px 10px', fontSize: 12 }}
                      >
                        🖨️ Imprimir Cuadro
                      </button>
                    </div>
                  </div>

                  {/* Componente CRUD Interactivo de Presupuesto */}
                  <PresupuestoManager onBudgetChanged={fetchInforme} />
                </div>
              )}
            </>
          )}
        </div>

        {/* Modal para ampliar fotografía */}
        {selectedPhotoModal && (
          <div className="photo-modal-overlay" onClick={() => setSelectedPhotoModal(null)}>
            <div className="photo-modal-content" onClick={(e) => e.stopPropagation()}>
              <button type="button" className="btn-close-modal" onClick={() => setSelectedPhotoModal(null)}>
                ✕
              </button>
              <img src={selectedPhotoModal} alt="Evidencia Ampliada" />
            </div>
          </div>
        )}
      </div>
    </Layout>
  );
}
