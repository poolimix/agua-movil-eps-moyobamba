import { useState } from 'react';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  ReferenceArea,
  ReferenceLine,
} from 'recharts';

export interface CalidadItem {
  id: number;
  fecha: string;
  fecha_raw?: string;
  sector?: string;
  surtidor?: string;
  cisterna_placa: string;
  cloro_residual_ppm: number | string;
  cloro_recarga_ppm?: number | string | null;
  turbiedad_ntu: number | string;
  turbiedad_recarga_ntu?: number | string | null;
  aspecto_organoleptico?: string;
  conforme_sanitario: boolean;
}

export interface CalidadDiariaItem {
  fecha_raw: string;
  fecha: string;
  cloro_residual_ppm: number;
  cloro_recarga_ppm?: number | null;
  turbiedad_ntu: number;
  turbiedad_recarga_ntu?: number | null;
  muestras: number;
  conformes: number;
  conforme_sanitario: boolean;
}

interface Props {
  historico: CalidadItem[];
  serieDiaria?: CalidadDiariaItem[];
  promedioCloro: number;
  promedioTurbiedad: number;
  pctCumplimiento: number;
  totalConformes: number;
  totalControles: number;
}

const CustomizedCloroDot = (props: any) => {
  const { cx, cy, payload } = props;
  if (cx == null || cy == null) return null;
  const val = Number(payload.cloro_residual_ppm);
  const isOutOfRange = val < 0.5 || val > 5.0;

  if (isOutOfRange) {
    return (
      <g>
        <circle cx={cx} cy={cy} r={8} fill="#ef4444" opacity={0.3} className="alert-ping-dot" />
        <circle cx={cx} cy={cy} r={4.5} fill="#dc2626" stroke="#ffffff" strokeWidth={1.5} />
      </g>
    );
  }
  return <circle cx={cx} cy={cy} r={3.5} fill="#0284c7" stroke="#ffffff" strokeWidth={1.5} />;
};

const CustomTooltip = ({ active, payload, label }: any) => {
  if (active && payload && payload.length) {
    const data = payload[0].payload;
    const cloro = Number(data.cloro_residual_ppm || 0);
    const turb = Number(data.turbiedad_ntu || 0);
    const cloroRec = data.cloro_recarga_ppm != null ? Number(data.cloro_recarga_ppm) : null;
    const turbRec = data.turbiedad_recarga_ntu != null ? Number(data.turbiedad_recarga_ntu) : null;
    const cloroOk = cloro >= 0.5 && cloro <= 5.0;
    const turbOk = turb <= 5.0;
    const isConforme = cloroOk && turbOk;

    return (
      <div
        style={{
          background: '#0f172a',
          border: '1px solid #334155',
          borderRadius: 10,
          padding: '8px 12px',
          color: '#fff',
          fontSize: 12,
          boxShadow: '0 8px 20px rgba(0,0,0,0.3)',
        }}
      >
        <div style={{ fontWeight: 800, color: '#94a3b8', borderBottom: '1px solid #1e293b', paddingBottom: 4, marginBottom: 6 }}>
          Fecha: <span style={{ color: '#f8fafc' }}>{data.fecha_raw || label}</span>
          {data.muestras ? ` • ${data.muestras} muestras` : data.sector ? ` • ${data.sector}` : ''}
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 14, marginBottom: 3 }}>
          <span>Cloro Entrega:</span>
          <strong style={{ color: cloroOk ? '#38bdf8' : '#f87171' }}>
            {cloro.toFixed(2)} mg/L
          </strong>
        </div>
        {cloroRec !== null && (
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 14, marginBottom: 3, color: '#cbd5e1', fontSize: 11 }}>
            <span>Cloro Recarga:</span>
            <span>{cloroRec.toFixed(2)} mg/L</span>
          </div>
        )}
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 14, marginBottom: 3 }}>
          <span>Turbiedad Entrega:</span>
          <strong style={{ color: turbOk ? '#fbbf24' : '#f87171' }}>
            {turb.toFixed(2)} UNT
          </strong>
        </div>
        {turbRec !== null && (
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 14, marginBottom: 4, color: '#cbd5e1', fontSize: 11 }}>
            <span>Turbiedad Recarga:</span>
            <span>{turbRec.toFixed(2)} UNT</span>
          </div>
        )}
        <div
          style={{
            marginTop: 4,
            paddingTop: 4,
            borderTop: '1px solid #1e293b',
            fontSize: 11,
            fontWeight: 700,
            color: isConforme ? '#22c55e' : '#ef4444',
          }}
        >
          {isConforme ? '✓ Conforme (D.S. 031-2010-SA)' : '⚠️ Fuera de Rango Normativo'}
        </div>
      </div>
    );
  }
  return null;
};

export default function SanitaryControlRunChart({
  historico,
  serieDiaria = [],
  promedioCloro,
  promedioTurbiedad,
  pctCumplimiento,
  totalConformes,
  totalControles,
}: Props) {
  const [viewMode, setViewMode] = useState<'chart' | 'table'>('chart');
  const [metricMode, setMetricMode] = useState<'both' | 'cloro' | 'turbiedad'>('both');

  // Usar la serie diaria cronológica si viene del backend; sino fallback a historico invertido
  const chartData =
    serieDiaria.length > 0
      ? serieDiaria.map((d) => ({
          fecha: d.fecha,
          fecha_raw: d.fecha_raw,
          sector: '',
          cloro_residual_ppm: Number(d.cloro_residual_ppm || 0),
          cloro_recarga_ppm: d.cloro_recarga_ppm ?? null,
          turbiedad_ntu: Number(d.turbiedad_ntu || 0),
          turbiedad_recarga_ntu: d.turbiedad_recarga_ntu ?? null,
          muestras: d.muestras,
          ppm: Number(d.cloro_residual_ppm || 0),
          ntu: Number(d.turbiedad_ntu || 0),
        }))
      : [...historico].reverse().map((h) => ({
          fecha: h.fecha,
          fecha_raw: h.fecha_raw || h.fecha,
          sector: h.sector || h.cisterna_placa || '',
          cloro_residual_ppm: Number(h.cloro_residual_ppm || 0),
          cloro_recarga_ppm: h.cloro_recarga_ppm != null ? Number(h.cloro_recarga_ppm) : null,
          turbiedad_ntu: Number(h.turbiedad_ntu || 0),
          turbiedad_recarga_ntu: h.turbiedad_recarga_ntu != null ? Number(h.turbiedad_recarga_ntu) : null,
          muestras: 0,
          ppm: Number(h.cloro_residual_ppm || 0),
          ntu: Number(h.turbiedad_ntu || 0),
        }));

  const showDot = chartData.length <= 20;

  return (
    <div className="sanitary-control-widget">
      {/* Header con métricas compactas */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12, alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <div style={{ background: '#f0f9ff', border: '1px solid #bae6fd', borderRadius: 10, padding: '6px 11px', textAlign: 'center' }}>
            <span style={{ display: 'block', fontSize: 10, color: '#0369a1', fontWeight: 700, textTransform: 'uppercase' }}>Cloro Prom.</span>
            <strong style={{ fontSize: 14, color: '#0f172a' }}>{Number(promedioCloro || 0).toFixed(2)} mg/L</strong>
          </div>

          <div style={{ background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 10, padding: '6px 11px', textAlign: 'center' }}>
            <span style={{ display: 'block', fontSize: 10, color: '#b45309', fontWeight: 700, textTransform: 'uppercase' }}>Turbiedad</span>
            <strong style={{ fontSize: 14, color: '#d97706' }}>{Number(promedioTurbiedad || 0).toFixed(2)} UNT</strong>
          </div>

          <div
            style={{
              background: totalControles === 0 ? '#f8fafc' : pctCumplimiento >= 80 ? '#ecfdf5' : '#fef2f2',
              border: `1px solid ${totalControles === 0 ? '#e2e8f0' : pctCumplimiento >= 80 ? '#a7f3d0' : '#fecaca'}`,
              borderRadius: 10,
              padding: '6px 11px',
              textAlign: 'center',
            }}
          >
            <span
              style={{
                display: 'block',
                fontSize: 10,
                color: totalControles === 0 ? '#64748b' : pctCumplimiento >= 80 ? '#065f46' : '#991b1b',
                fontWeight: 700,
                textTransform: 'uppercase',
              }}
            >
              Aptitud
            </span>
            <strong
              style={{
                fontSize: 13.5,
                color: totalControles === 0 ? '#64748b' : pctCumplimiento >= 80 ? '#059669' : '#dc2626',
              }}
            >
              {totalControles === 0 ? 'Sin datos' : `${pctCumplimiento}% (${totalConformes}/${totalControles})`}
            </strong>
          </div>
        </div>

        {/* Toggle gráfica / tabla */}
        <div style={{ display: 'flex', gap: 4, background: '#f1f5f9', padding: 2, borderRadius: 8 }}>
          <button
            type="button"
            onClick={() => setViewMode('chart')}
            style={{
              padding: '4px 10px',
              fontSize: 11,
              fontWeight: 700,
              borderRadius: 6,
              border: 'none',
              cursor: 'pointer',
              background: viewMode === 'chart' ? '#fff' : 'transparent',
              color: viewMode === 'chart' ? '#0f172a' : '#64748b',
              boxShadow: viewMode === 'chart' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
            }}
          >
            📈 Gráfica
          </button>
          <button
            type="button"
            onClick={() => setViewMode('table')}
            style={{
              padding: '4px 10px',
              fontSize: 11,
              fontWeight: 700,
              borderRadius: 6,
              border: 'none',
              cursor: 'pointer',
              background: viewMode === 'table' ? '#fff' : 'transparent',
              color: viewMode === 'table' ? '#0f172a' : '#64748b',
              boxShadow: viewMode === 'table' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
            }}
          >
            📋 Ensayos ({historico.length})
          </button>
        </div>
      </div>

      {viewMode === 'chart' ? (
        <div>
          {/* Selector de parámetro: Ambos / Solo Cloro / Solo Turbiedad */}
          <div style={{ display: 'flex', gap: 6, marginBottom: 8, flexWrap: 'wrap' }}>
            {([
              { id: 'both', label: 'Cloro + Turbiedad' },
              { id: 'cloro', label: '💧 Cloro (mg/L)' },
              { id: 'turbiedad', label: '🌫️ Turbiedad (UNT)' },
            ] as const).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setMetricMode(opt.id)}
                style={{
                  padding: '3px 9px',
                  borderRadius: 999,
                  fontSize: 11,
                  fontWeight: 700,
                  cursor: 'pointer',
                  border: metricMode === opt.id ? '1px solid #0284c7' : '1px solid #e2e8f0',
                  background: metricMode === opt.id ? '#e0f2fe' : '#ffffff',
                  color: metricMode === opt.id ? '#0369a1' : '#64748b',
                }}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div style={{ width: '100%', height: 215 }}>
            {chartData.length === 0 ? (
              <div style={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#94a3b8', fontStyle: 'italic' }}>
                No hay mediciones de cloro ni turbiedad en el rango seleccionado
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData} margin={{ top: 8, right: metricMode === 'both' ? 4 : 12, left: -18, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />

                  <XAxis
                    dataKey="fecha"
                    tickLine={false}
                    axisLine={{ stroke: '#cbd5e1' }}
                    tick={{ fill: '#64748b', fontSize: 10, fontWeight: 600 }}
                    minTickGap={16}
                  />

                  <YAxis
                    yAxisId="left"
                    domain={[0, 5.5]}
                    tickLine={false}
                    axisLine={false}
                    tick={{ fill: '#64748b', fontSize: 10 }}
                    ticks={[0, 0.5, 1.0, 2.0, 3.0, 4.0, 5.0]}
                    tickFormatter={(v) => `${v}`}
                  />

                  <Tooltip content={<CustomTooltip />} />

                  {metricMode !== 'turbiedad' && (
                    <ReferenceArea
                      yAxisId="left"
                      y1={0.5}
                      y2={2.0}
                      fill="#22c55e"
                      fillOpacity={0.1}
                      stroke="#86efac"
                      strokeDasharray="2 2"
                    />
                  )}

                  {metricMode !== 'turbiedad' && (
                    <ReferenceLine yAxisId="left" y={0.5} stroke="#16a34a" strokeDasharray="3 3" />
                  )}

                  {metricMode !== 'cloro' && (
                    <ReferenceLine yAxisId="left" y={5.0} stroke="#dc2626" strokeDasharray="4 3" />
                  )}

                  {metricMode !== 'turbiedad' && (
                    <Line
                      yAxisId="left"
                      type="monotone"
                      dataKey="ppm"
                      name="Cloro Residual (mg/L)"
                      stroke="#0284c7"
                      strokeWidth={2.4}
                      dot={showDot ? <CustomizedCloroDot /> : false}
                      activeDot={{ r: 6 }}
                    />
                  )}

                  {metricMode !== 'cloro' && (
                    <Line
                      yAxisId="left"
                      type="monotone"
                      dataKey="ntu"
                      name="Turbiedad (UNT)"
                      stroke="#f59e0b"
                      strokeWidth={2.2}
                      dot={showDot ? { r: 3, fill: '#f59e0b', stroke: '#fff', strokeWidth: 1.5 } : false}
                      activeDot={{ r: 6 }}
                    />
                  )}
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, fontSize: 10.5, color: '#64748b', marginTop: 6 }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              <span style={{ width: 10, height: 3, backgroundColor: '#0284c7', borderRadius: 2 }}></span>
              Cloro Entrega (LMP: 0.5–5.0 mg/L)
            </span>
            <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              <span style={{ width: 10, height: 3, backgroundColor: '#f59e0b', borderRadius: 2 }}></span>
              Turbiedad Entrega (VMP ≤ 5.0 UNT)
            </span>
          </div>
        </div>
      ) : (
        <div style={{ maxHeight: 245, overflowY: 'auto' }}>
          {historico.length === 0 ? (
            <div style={{ padding: 28, textAlign: 'center', color: '#94a3b8', fontSize: 12 }}>
              No hay ensayos registrados en el rango de fechas seleccionado.
            </div>
          ) : (
            <table className="mini-data-table" style={{ width: '100%', fontSize: 11 }}>
              <thead>
                <tr>
                  <th>Fecha</th>
                  <th>Sector</th>
                  <th>Cloro (mg/L)</th>
                  <th>Turb. (UNT)</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                {historico.map((q) => {
                  const cloro = Number(q.cloro_residual_ppm || 0);
                  const turb = Number(q.turbiedad_ntu || 0);
                  const isGood = cloro >= 0.5 && cloro <= 5.0 && turb <= 5.0;
                  return (
                    <tr key={q.id}>
                      <td style={{ whiteSpace: 'nowrap' }}>{q.fecha}</td>
                      <td>
                        <strong style={{ color: '#0369a1' }}>{q.sector || q.cisterna_placa}</strong>
                      </td>
                      <td>
                        <span
                          style={{
                            fontWeight: 700,
                            color: cloro >= 0.5 && cloro <= 5.0 ? '#16a34a' : '#dc2626',
                            background: cloro >= 0.5 && cloro <= 5.0 ? '#dcfce7' : '#fee2e2',
                            padding: '1px 6px',
                            borderRadius: 4,
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {cloro.toFixed(2)}
                        </span>
                      </td>
                      <td style={{ fontWeight: 700, color: turb <= 5.0 ? '#b45309' : '#dc2626' }}>
                        {turb.toFixed(2)}
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        {isGood ? (
                          <span style={{ color: '#15803d', fontWeight: 700 }}>✓ Apto</span>
                        ) : (
                          <span style={{ color: '#b91c1c', fontWeight: 800 }}>⚠️ Alerta</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}

      <style>{`
        .alert-ping-dot {
          animation: ping 1.5s cubic-bezier(0, 0, 0.2, 1) infinite;
        }
        @keyframes ping {
          75%, 100% {
            transform: scale(1.6);
            opacity: 0;
          }
        }
      `}</style>
    </div>
  );
}
