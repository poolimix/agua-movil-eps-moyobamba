import { useState, useEffect } from 'react';
import api from '../../config/api';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  CartesianGrid,
} from 'recharts';

interface SectorItem {
  sector_nombre: string;
  litros_entregados: number;
  m3_entregados: number;
  meta_m3: number;
  total_beneficiarios: number;
  cumplimiento_pct: number;
}

interface MetasBeneficiarios {
  total: number;
  cumplidos: number;
  parciales: number;
  pendientes: number;
  pct_cumplimiento: number;
  volumen_entregado_semana_lts: number;
  volumen_meta_semana_lts: number;
}

interface ObjetivoGlobal {
  meta_convenio_m3: number;
  total_entregado_m3: number;
  saldo_m3: number;
  avance_pct: number;
  presupuesto_total_soles: number;
  dotacion_diaria_litros?: number;
  dias_entrega_semanal?: number;
}

interface ProgramacionAvance {
  id: number;
  fecha_label: string;
  zona: string;
  estado_display: string;
  cisterna_placa: string;
  conductor_nombre: string;
  m3_programados: number;
  m3_entregados: number;
  cumplimiento_pct: number;
  viajes_estimados: number;
  familias_atendidas: number;
  es_proyeccion: boolean;
}

export interface MesPresupuesto {
  mes: string;
  programado: number;
  comprometido: number;
  girado: number;
}

export interface EjecucionPresupuestal {
  total_programado: number;
  total_comprometido: number;
  total_devengado?: number;
  total_girado: number;
  saldo_por_ejecutar: number;
  pct_comprometido: number;
  pct_devengado?: number;
  pct_girado: number;
  meses: MesPresupuesto[];
  partidas?: any[];
}

export const DEFAULT_PRESUPUESTO: EjecucionPresupuestal = {
  total_programado: 586912.74,
  total_comprometido: 202067.64,
  total_devengado: 134801.00,
  total_girado: 134801.00,
  saldo_por_ejecutar: 452111.74,
  pct_comprometido: 34.4,
  pct_devengado: 23.0,
  pct_girado: 23.0,
  meses: [
    { mes: 'MARZO', programado: 0.00, comprometido: 0.00, girado: 0.00 },
    { mes: 'ABRIL', programado: 0.00, comprometido: 0.00, girado: 0.00 },
    { mes: 'MAYO', programado: 4000.00, comprometido: 4000.00, girado: 0.00 },
    { mes: 'JUNIO', programado: 4000.00, comprometido: 4000.00, girado: 4000.00 },
    { mes: 'JULIO', programado: 4000.00, comprometido: 4000.00, girado: 4000.00 },
    { mes: 'AGOSTO', programado: 14051.78, comprometido: 9005.75, girado: 4000.00 },
    { mes: 'SETIEMBRE', programado: 102791.68, comprometido: 66460.89, girado: 8200.00 },
    { mes: 'OCTUBRE', programado: 65645.84, comprometido: 31825.00, girado: 31825.00 },
    { mes: 'NOVIEMBRE', programado: 63791.68, comprometido: 82776.00, girado: 82776.00 },
    { mes: 'DICIEMBRE', programado: 65645.84, comprometido: 0.00, girado: 0.00 },
  ],
  partidas: [
    { partida: 'Alquiler de camión cisterna y equipos :', programado: 433785.60, unidad: 'M3', cantidad: 6777.90, devengado: 0.00 },
    { partida: 'Gastos de personal:', programado: 80000.00, unidad: 'glb', cantidad: 10, devengado: 31000.00 },
    { partida: 'Repuestos, accesorios e insumos químicos', programado: 4500.00, unidad: 'caja', cantidad: 3, devengado: 4200.00 },
    { partida: 'Gastos administrativos', programado: 51700.00, unidad: 'glb', cantidad: 1, devengado: 97765.00 },
    { partida: 'Equipos de protección personal (EPP)', programado: 1880.20, unidad: 'glb', cantidad: 1, devengado: 1836.00 },
    { partida: 'Costo de producción de agua', programado: 15046.94, unidad: 'm3', cantidad: 6777.90, devengado: 0.00 },
  ]
};

interface Props {
  sectoresSemanal?: SectorItem[];
  sectoresMensual?: SectorItem[];
  metasBeneficiarios?: MetasBeneficiarios;
  objetivoGlobal?: ObjetivoGlobal;
  programacionesAvance?: ProgramacionAvance[];
  ejecucionPresupuestal?: EjecucionPresupuestal;
}

export default function AnalyticsMetasYProyecciones({
  sectoresSemanal = [],
  sectoresMensual = [],
  metasBeneficiarios,
  objetivoGlobal,
  ejecucionPresupuestal
}: Props) {
  const [sectorViewMode, setSectorViewMode] = useState<'semanal' | 'mensual'>('semanal');
  const [dynamicBudget, setDynamicBudget] = useState<EjecucionPresupuestal | null>(null);

  useEffect(() => {
    if (!ejecucionPresupuestal) {
      api.get('/presupuesto?anio=2026')
        .then(res => {
          if (res.data?.data) {
            setDynamicBudget(res.data.data);
          }
        })
        .catch(err => console.warn('Error loading dashboard budget:', err));
    }
  }, [ejecucionPresupuestal]);

  const presupuestoActual = ejecucionPresupuestal || dynamicBudget || DEFAULT_PRESUPUESTO;
  const totalDevengado =
    presupuestoActual.total_devengado ??
    Number(
      (presupuestoActual.partidas || [])
        .reduce((acc: number, p: any) => acc + (Number(p.devengado) || 0), 0)
        .toFixed(2)
    );
  const pctDevengado =
    presupuestoActual.pct_devengado ??
    (presupuestoActual.total_programado > 0
      ? Number(((totalDevengado / presupuestoActual.total_programado) * 100).toFixed(1))
      : 0);

  const currentSectoresData = sectorViewMode === 'semanal' ? sectoresSemanal : sectoresMensual;
  const totalBens = metasBeneficiarios?.total || 0;

  // Global Goal calculation
  const metaGlobalM3 = Number(objetivoGlobal?.meta_convenio_m3 ?? 15000);
  const entregadoGlobalM3 = Number(objetivoGlobal?.total_entregado_m3 ?? 0);
  const avanceGlobalPct = metaGlobalM3 > 0 ? Math.min(100, Math.round((entregadoGlobalM3 / metaGlobalM3) * 100)) : 0;

  return (
    <div style={{ marginTop: 24, marginBottom: 28 }}>
      {/* ─── BANNER SUPERIOR: OBJETIVO GLOBAL DEL CONVENIO ─── */}
      <div style={{
        background: 'linear-gradient(135deg, #0f172a 0%, #1e293b 50%, #0369a1 100%)',
        borderRadius: 16,
        padding: '22px 26px',
        color: '#ffffff',
        marginBottom: 24,
        boxShadow: '0 10px 25px -5px rgba(2, 132, 199, 0.25)',
        position: 'relative',
        overflow: 'hidden'
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 16, marginBottom: 16 }}>
          <div>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, background: 'rgba(255,255,255,0.15)', backdropFilter: 'blur(8px)', padding: '4px 12px', borderRadius: 999, fontSize: 11.5, fontWeight: 700, letterSpacing: 0.5, marginBottom: 8 }}>
              <span>🎯 METAS Y PROYECCIONES OPERATIVAS</span>
              <span>•</span>
              <span>CONVENIO PNSU N° 023-2026/VIVIENDA</span>
            </div>
            <h2 style={{ margin: 0, fontSize: 22, fontWeight: 900, color: '#ffffff' }}>
              Objetivo Global de Distribución y Abastecimiento Gratuito
            </h2>
            <p style={{ margin: '4px 0 0', fontSize: 13, color: '#cbd5e1' }}>
              Meta reglamentaria: <strong>{objetivoGlobal?.dotacion_diaria_litros ?? 50} L/hab/día</strong> ({(objetivoGlobal?.dotacion_diaria_litros ?? 50) * (objetivoGlobal?.dias_entrega_semanal ?? 7)} L/semana por vale de {objetivoGlobal?.dias_entrega_semanal ?? 7} días) • Total Presupuestado: <strong>S/. {presupuestoActual.total_programado.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
            </p>
          </div>

          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: 12, color: '#93c5fd', fontWeight: 700, textTransform: 'uppercase' }}>Avance Acumulado del Convenio</div>
            <div style={{ fontSize: 36, fontWeight: 900, color: '#38bdf8', lineHeight: 1 }}>{avanceGlobalPct}%</div>
            <div style={{ fontSize: 12, color: '#cbd5e1' }}>{entregadoGlobalM3.toLocaleString()} m³ de {metaGlobalM3.toLocaleString()} m³ meta</div>
          </div>
        </div>

        {/* Barra de Progreso Dinámica con Marcadores */}
        <div style={{ background: 'rgba(255,255,255,0.15)', height: 14, borderRadius: 999, overflow: 'hidden', position: 'relative', marginBottom: 16 }}>
          <div style={{
            width: `${avanceGlobalPct}%`,
            height: '100%',
            background: 'linear-gradient(90deg, #10b981 0%, #38bdf8 70%, #60a5fa 100%)',
            borderRadius: 999,
            transition: 'width 0.8s cubic-bezier(0.4, 0, 0.2, 1)'
          }} />
        </div>

        {/* Grid de 2 KPIs Resumen */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
          <div style={{ background: 'rgba(255,255,255,0.08)', padding: '10px 14px', borderRadius: 10 }}>
            <div style={{ fontSize: 11, color: '#94a3b8', fontWeight: 700 }}>VOLUMEN EJECUTADO</div>
            <div style={{ fontSize: 18, fontWeight: 900, color: '#34d399' }}>{entregadoGlobalM3.toLocaleString()} m³</div>
            <div style={{ fontSize: 11, color: '#cbd5e1' }}>{(entregadoGlobalM3 * 1000).toLocaleString()} Litros certificados</div>
          </div>

          <div style={{ background: 'rgba(255,255,255,0.08)', padding: '10px 14px', borderRadius: 10 }}>
            <div style={{ fontSize: 11, color: '#94a3b8', fontWeight: 700 }}>FAMILIAS BENEFICIARIAS</div>
            <div style={{ fontSize: 18, fontWeight: 900, color: '#60a5fa' }}>{totalBens} Hogares</div>
            <div style={{ fontSize: 11, color: '#cbd5e1' }}>Moyobamba Focos Vulnerables</div>
          </div>
        </div>
      </div>

      {/* ─── EJECUCIÓN PRESUPUESTAL CONVENIO PNSU (SOLES) ──────────────────── */}
      <div style={{ background: '#ffffff', borderRadius: 16, border: '1px solid #e2e8f0', padding: 22, marginBottom: 24, boxShadow: '0 4px 15px -2px rgba(0,0,0,0.04)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 18 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 20 }}>💰</span>
              <h3 style={{ margin: 0, fontSize: 17, fontWeight: 900, color: '#0f172a' }}>
                Ejecución Presupuestal Oficial (Convenio PNSU - EPS Moyobamba)
              </h3>
            </div>
            <p style={{ margin: '3px 0 0', fontSize: 12.5, color: '#64748b' }}>
              Seguimiento financiero mensual en Soles: Programado vs. Comprometido vs. Girado / Devengado
            </p>
          </div>

          <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            <span style={{ fontSize: 11, fontWeight: 800, background: '#f0fdf4', color: '#166534', border: '1px solid #bbf7d0', padding: '4px 12px', borderRadius: 20 }}>
              Convenio N° 023-2026/VIVIENDA/VMCS/PNSU/DE
            </span>
            <a
              href="/informes"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '5px 12px',
                background: '#0284c7',
                color: '#ffffff',
                borderRadius: 8,
                fontSize: 12,
                fontWeight: 700,
                textDecoration: 'none',
                boxShadow: '0 2px 4px rgba(2, 132, 199, 0.25)'
              }}
            >
              💼 Gestionar Presupuesto (CRUD)
            </a>
          </div>
        </div>

        {/* 4 TARJETAS PRINCIPALES */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 14, marginBottom: 20 }}>
          {/* CARD 1: PROGRAMADO */}
          <div style={{ background: '#f8fafc', border: '1.5px solid #cbd5e1', borderRadius: 12, padding: '16px 18px', textAlign: 'center' }}>
            <div style={{ fontSize: 11.5, fontWeight: 800, color: '#64748b', letterSpacing: 0.5, textTransform: 'uppercase' }}>
              PROGRAMADO
            </div>
            <div style={{ fontSize: 26, fontWeight: 900, color: '#0f172a', marginTop: 4 }}>
              S/. {presupuestoActual.total_programado.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
            <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>
              Presupuesto Total Convenio
            </div>
          </div>

          {/* CARD 2: COMPROMETIDO */}
          <div style={{ background: '#faf5ff', border: '1.5px solid #d8b4fe', borderRadius: 12, padding: '16px 18px', textAlign: 'center' }}>
            <div style={{ fontSize: 11.5, fontWeight: 800, color: '#7e22ce', letterSpacing: 0.5, textTransform: 'uppercase' }}>
              COMPROMETIDO
            </div>
            <div style={{ fontSize: 26, fontWeight: 900, color: '#7e22ce', marginTop: 4 }}>
              S/. {presupuestoActual.total_comprometido.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
            <div style={{ fontSize: 11, color: '#9333ea', fontWeight: 700, marginTop: 2 }}>
              {presupuestoActual.pct_comprometido}% del programado
            </div>
          </div>

          {/* CARD 3: DEVENGADO */}
          <div style={{ background: '#f0fdf4', border: '1.5px solid #bbf7d0', borderRadius: 12, padding: '16px 18px', textAlign: 'center' }}>
            <div style={{ fontSize: 11.5, fontWeight: 800, color: '#166534', letterSpacing: 0.5, textTransform: 'uppercase' }}>
              DEVENGADO
            </div>
            <div style={{ fontSize: 26, fontWeight: 900, color: '#16a34a', marginTop: 4 }}>
              S/. {totalDevengado.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
            <div style={{ fontSize: 11, color: '#166534', fontWeight: 700, marginTop: 2 }}>
              {pctDevengado}% del programado
            </div>
          </div>

          {/* CARD 4: GIRADO */}
          <div style={{ background: '#fff7ed', border: '1.5px solid #fed7aa', borderRadius: 12, padding: '16px 18px', textAlign: 'center' }}>
            <div style={{ fontSize: 11.5, fontWeight: 800, color: '#c2410c', letterSpacing: 0.5, textTransform: 'uppercase' }}>
              GIRADO
            </div>
            <div style={{ fontSize: 26, fontWeight: 900, color: '#ea580c', marginTop: 4 }}>
              S/. {presupuestoActual.total_girado.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
            <div style={{ fontSize: 11, color: '#c2410c', fontWeight: 700, marginTop: 2 }}>
              {presupuestoActual.pct_girado}% pagado / girado
            </div>
          </div>
        </div>

        {/* GRÁFICO DE BARRAS AGRUPADAS: PROGRAMADO (AZUL), GIRADO (NARANJA), COMPROMETIDO (PÚRPURA) */}
        <div style={{ height: 320, width: '100%', marginBottom: 18 }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={presupuestoActual.meses} margin={{ top: 15, right: 15, left: 10, bottom: 15 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
              <XAxis
                dataKey="mes"
                tick={{ fontSize: 11, fill: '#475569', fontWeight: 700 }}
              />
              <YAxis
                tick={{ fontSize: 11, fill: '#64748b' }}
                tickFormatter={(v) => `S/. ${v >= 1000 ? `${(v/1000).toFixed(0)}k` : v}`}
              />
              <Tooltip
                formatter={(val: any, name: any) => [
                  `S/. ${Number(val).toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
                  name
                ]}
                contentStyle={{ borderRadius: 10, border: '1px solid #cbd5e1', fontSize: 12, boxShadow: '0 4px 12px rgba(0,0,0,0.08)' }}
              />
              <Legend
                verticalAlign="top"
                align="center"
                wrapperStyle={{ fontSize: 12, paddingBottom: 12 }}
              />
              <Bar dataKey="programado" name="PROGRAMADO" fill="#2563eb" radius={[4, 4, 0, 0]} />
              <Bar dataKey="girado" name="GIRADO" fill="#f97316" radius={[4, 4, 0, 0]} />
              <Bar dataKey="comprometido" name="COMPROMETIDO" fill="#a855f7" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>

        {/* TABLA COMPARATIVA MES A MES */}
        <div style={{ overflowX: 'auto', border: '1px solid #e2e8f0', borderRadius: 10 }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
            <thead>
              <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569', textAlign: 'left' }}>
                <th style={{ padding: '9px 12px' }}>MES</th>
                <th style={{ padding: '9px 12px', textAlign: 'right' }}>PROGRAMADO (S/.)</th>
                <th style={{ padding: '9px 12px', textAlign: 'right' }}>COMPROMETIDO (S/.)</th>
                <th style={{ padding: '9px 12px', textAlign: 'right' }}>GIRADO (S/.)</th>
                <th style={{ padding: '9px 12px', textAlign: 'center' }}>% COMPR.</th>
                <th style={{ padding: '9px 12px', textAlign: 'center' }}>% GIRADO</th>
                <th style={{ padding: '9px 12px', textAlign: 'center' }}>ESTADO</th>
              </tr>
            </thead>
            <tbody>
              {presupuestoActual.meses.map((m) => {
                const pctCompr = m.programado > 0 ? Math.round((m.comprometido / m.programado) * 100) : 0;
                const pctGir = m.programado > 0 ? Math.round((m.girado / m.programado) * 100) : 0;
                const esSetiembre = m.mes === 'SETIEMBRE';
                return (
                  <tr key={m.mes} style={{ borderBottom: '1px solid #f1f5f9', background: esSetiembre ? '#eff6ff' : 'transparent' }}>
                    <td style={{ padding: '9px 12px', fontWeight: 800, color: '#0f172a' }}>
                      {m.mes} {esSetiembre && <span style={{ fontSize: 9.5, background: '#0284c7', color: '#fff', padding: '1px 6px', borderRadius: 4, marginLeft: 4 }}>Mes Pico</span>}
                    </td>
                    <td style={{ padding: '9px 12px', textAlign: 'right', fontWeight: 700, color: '#0f172a' }}>
                      S/. {m.programado.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                    <td style={{ padding: '9px 12px', textAlign: 'right', fontWeight: 700, color: '#7e22ce' }}>
                      S/. {m.comprometido.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                    <td style={{ padding: '9px 12px', textAlign: 'right', fontWeight: 700, color: '#ea580c' }}>
                      S/. {m.girado.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                    <td style={{ padding: '9px 12px', textAlign: 'center' }}>
                      <span style={{ fontWeight: 800, color: pctCompr >= 50 ? '#16a34a' : (pctCompr > 0 ? '#b45309' : '#94a3b8') }}>
                        {pctCompr}%
                      </span>
                    </td>
                    <td style={{ padding: '9px 12px', textAlign: 'center' }}>
                      <span style={{ fontWeight: 800, color: pctGir >= 50 ? '#16a34a' : (pctGir > 0 ? '#b45309' : '#94a3b8') }}>
                        {pctGir}%
                      </span>
                    </td>
                    <td style={{ padding: '9px 12px', textAlign: 'center' }}>
                      {m.girado > 0 ? (
                        <span style={{ background: '#dcfce7', color: '#166534', padding: '2px 7px', borderRadius: 4, fontSize: 10.5, fontWeight: 700 }}>
                          ✓ Con Giro
                        </span>
                      ) : m.comprometido > 0 ? (
                        <span style={{ background: '#f3e8ff', color: '#7e22ce', padding: '2px 7px', borderRadius: 4, fontSize: 10.5, fontWeight: 700 }}>
                          ⏳ Comprometido
                        </span>
                      ) : m.programado > 0 ? (
                        <span style={{ background: '#f1f5f9', color: '#64748b', padding: '2px 7px', borderRadius: 4, fontSize: 10.5, fontWeight: 700 }}>
                          ⚪ Por Ejecutar
                        </span>
                      ) : (
                        <span style={{ color: '#cbd5e1', fontSize: 11 }}>-</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* ─── GRÁFICO: ENTREGAS POR SECTORES CON TOGGLE SEMANAL / MENSUAL ─── */}
      <div style={{ marginBottom: 24 }}>
        <div style={{ background: '#ffffff', borderRadius: 16, border: '1px solid #e2e8f0', padding: 22, boxShadow: '0 4px 15px -2px rgba(0,0,0,0.04)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 18 }}>
            <div>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: '#0f172a' }}>
                📊 Entregas Realizadas por Sectores / AA.HH.
              </h3>
              <p style={{ margin: '3px 0 0', fontSize: 12, color: '#64748b' }}>
                Comparativa de volumen entregado (m³) vs Meta de abastecimiento
              </p>
            </div>

            {/* Selector interactivo Semanal / Mensual */}
            <div style={{ display: 'inline-flex', background: '#f1f5f9', padding: 3, borderRadius: 8 }}>
              <button
                type="button"
                onClick={() => setSectorViewMode('semanal')}
                style={{
                  border: 'none',
                  padding: '6px 14px',
                  borderRadius: 6,
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                  background: sectorViewMode === 'semanal' ? '#0284c7' : 'transparent',
                  color: sectorViewMode === 'semanal' ? '#ffffff' : '#64748b',
                  transition: 'all 0.2s ease'
                }}
              >
                📅 Semanal
              </button>
              <button
                type="button"
                onClick={() => setSectorViewMode('mensual')}
                style={{
                  border: 'none',
                  padding: '6px 14px',
                  borderRadius: 6,
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                  background: sectorViewMode === 'mensual' ? '#0284c7' : 'transparent',
                  color: sectorViewMode === 'mensual' ? '#ffffff' : '#64748b',
                  transition: 'all 0.2s ease'
                }}
              >
                📆 Mensual
              </button>
            </div>
          </div>

          <div style={{ height: 290, width: '100%' }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={currentSectoresData} margin={{ top: 10, right: 10, left: -10, bottom: 25 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                <XAxis
                  dataKey="sector_nombre"
                  tick={{ fontSize: 11, fill: '#64748b', fontWeight: 600 }}
                  interval={0}
                  angle={-15}
                  textAnchor="end"
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  unit=" m³"
                />
                <Tooltip
                  formatter={(val: any, name: any) => [
                    `${Number(val).toLocaleString()} m³ (${(Number(val) * 1000).toLocaleString()} L)`,
                    name === 'm3_entregados' ? 'Volumen Entregado' : 'Meta Asignada'
                  ]}
                  contentStyle={{ borderRadius: 10, border: '1px solid #cbd5e1', boxShadow: '0 4px 12px rgba(0,0,0,0.08)', fontSize: 12 }}
                />
                <Legend
                  verticalAlign="top"
                  align="right"
                  wrapperStyle={{ fontSize: 12, paddingBottom: 10 }}
                  formatter={(v) => v === 'm3_entregados' ? 'Entregado (m³)' : 'Meta (m³)'}
                />
                <Bar dataKey="m3_entregados" fill="#0284c7" radius={[6, 6, 0, 0]} name="m3_entregados" />
                <Bar dataKey="meta_m3" fill="#cbd5e1" radius={[6, 6, 0, 0]} name="meta_m3" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
}
