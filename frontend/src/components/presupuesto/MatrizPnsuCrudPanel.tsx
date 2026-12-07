import React, { useEffect, useState } from 'react';
import api from '../../config/api';
import { dialogAlert, dialogConfirm } from '../../context/DialogContext';

export interface MatrizVolumenRow {
  id: number;
  anio: number;
  mes_numero: number;
  mes: string;
  sector: string;
  coord_x?: string | null;
  coord_y?: string | null;
  meta_m3: number;
  ejecutado_m3: number;
  hab_programados: number;
  hab_atendidos: number;
  notas?: string | null;
}

export interface MatrizConvenioConfig {
  anio: number;
  meta_convenio_m3: number;
  plazo_ejecucion: string;
  num_camiones: number;
  num_zonas: number;
  modalidad: string;
  fecha_inicio: string;
  fecha_corte: string;
  surtidor_nombre: string;
  surtidor_ubicacion: string;
  surtidor_coord_x: string;
  surtidor_coord_y: string;
  actividad_operativa: string;
}

const MESES_LIST = [
  { num: 1, nombre: 'ENERO' },
  { num: 2, nombre: 'FEBRERO' },
  { num: 3, nombre: 'MARZO' },
  { num: 4, nombre: 'ABRIL' },
  { num: 5, nombre: 'MAYO' },
  { num: 6, nombre: 'JUNIO' },
  { num: 7, nombre: 'JULIO' },
  { num: 8, nombre: 'AGOSTO' },
  { num: 9, nombre: 'SETIEMBRE' },
  { num: 10, nombre: 'OCTUBRE' },
  { num: 11, nombre: 'NOVIEMBRE' },
  { num: 12, nombre: 'DICIEMBRE' },
];

const SECTORES_BASE = [
  { nombre: 'Zona 18M AA.HH Sol de Indañe', x: '-76.999416', y: '-6.017905', hab: 144 },
  { nombre: 'Zona 18M Sector Santiago de los 8 Valles', x: '-76.999771', y: '-6.014156', hab: 88 },
  { nombre: 'AA.HH San Borja', x: '-76.994000', y: '-6.006800', hab: 19 },
  { nombre: 'AA.HH San Lorenzo', x: '-76.936500', y: '-6.052200', hab: 24 },
  { nombre: 'URB Los Eucaliptos', x: '-76.990462', y: '-6.039319', hab: 70 },
  { nombre: 'URB. Las Brisas del Mayo', x: '-76.973760', y: '-6.074017', hab: 98 },
];

interface Props {
  mode: 'volumenes' | 'convenio';
  anio?: number;
  onChanged?: () => void;
}

export default function MatrizPnsuCrudPanel({ mode, anio = 2026, onChanged }: Props) {
  const [volumenes, setVolumenes] = useState<MatrizVolumenRow[]>([]);
  const [loadingVol, setLoadingVol] = useState(false);
  const [filtroMes, setFiltroMes] = useState<string>('TODOS');
  const [filtroSector, setFiltroSector] = useState<string>('TODOS');

  // Modal CRUD Volúmenes
  const [volModalOpen, setVolModalOpen] = useState(false);
  const [editingVol, setEditingVol] = useState<MatrizVolumenRow | null>(null);
  const [savingVol, setSavingVol] = useState(false);
  const [volForm, setVolForm] = useState({
    mes_numero: 11,
    mes: 'NOVIEMBRE',
    sector: SECTORES_BASE[0].nombre,
    coord_x: SECTORES_BASE[0].x,
    coord_y: SECTORES_BASE[0].y,
    meta_m3: '216',
    ejecutado_m3: '0',
    hab_programados: '144',
    hab_atendidos: '0',
    notas: '',
  });

  // Config Convenio
  const [config, setConfig] = useState<MatrizConvenioConfig>({
    anio: 2026,
    meta_convenio_m3: 6777.9,
    plazo_ejecucion: '8 meses (MAY-JUL; AGO-DIC)',
    num_camiones: 1,
    num_zonas: 6,
    modalidad: 'TERCERIZADA',
    fecha_inicio: '2026-08-31',
    fecha_corte: '2026-11-30',
    surtidor_nombre: 'PTAP San Mateo',
    surtidor_ubicacion: 'Sector Operacional 2 – San Mateo',
    surtidor_coord_x: '-76.972879',
    surtidor_coord_y: '-6.071229',
    actividad_operativa:
      'Meta 228. Actividad Operativa: AOI00108502201 TRANSFERENCIA PARA FINANCIAR LA DISTRIBUCIÓN DE AGUA POTABLE MEDIANTE CAMIONES CISTERNA EN ZONAS DEL ÁMBITO URBANO (EPS MOYOBAMBA S.A.) - Recursos Ordinarios.',
  });
  const [loadingCfg, setLoadingCfg] = useState(false);
  const [savingCfg, setSavingCfg] = useState(false);

  const fetchVolumenes = async () => {
    try {
      setLoadingVol(true);
      const res = await api.get(`/presupuesto/matriz-volumenes?anio=${anio}`);
      if (res.data?.data) setVolumenes(res.data.data);
    } catch (err) {
      console.error('Error cargando matriz de volúmenes:', err);
    } finally {
      setLoadingVol(false);
    }
  };

  const fetchConfig = async () => {
    try {
      setLoadingCfg(true);
      const res = await api.get(`/presupuesto/matriz-config?anio=${anio}`);
      if (res.data?.data) setConfig(res.data.data);
    } catch (err) {
      console.error('Error cargando configuración del convenio:', err);
    } finally {
      setLoadingCfg(false);
    }
  };

  useEffect(() => {
    if (mode === 'volumenes') fetchVolumenes();
    if (mode === 'convenio') fetchConfig();
  }, [mode, anio]);

  const handleOpenCreateVol = () => {
    setEditingVol(null);
    setVolForm({
      mes_numero: 12,
      mes: 'DICIEMBRE',
      sector: SECTORES_BASE[0].nombre,
      coord_x: SECTORES_BASE[0].x,
      coord_y: SECTORES_BASE[0].y,
      meta_m3: '223.20',
      ejecutado_m3: '0',
      hab_programados: '144',
      hab_atendidos: '0',
      notas: '',
    });
    setVolModalOpen(true);
  };

  const handleOpenEditVol = (row: MatrizVolumenRow) => {
    setEditingVol(row);
    setVolForm({
      mes_numero: row.mes_numero,
      mes: row.mes,
      sector: row.sector,
      coord_x: row.coord_x || '',
      coord_y: row.coord_y || '',
      meta_m3: String(row.meta_m3),
      ejecutado_m3: String(row.ejecutado_m3),
      hab_programados: String(row.hab_programados),
      hab_atendidos: String(row.hab_atendidos),
      notas: row.notas || '',
    });
    setVolModalOpen(true);
  };

  const handleSaveVol = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSavingVol(true);
      const payload = {
        anio,
        mes_numero: volForm.mes_numero,
        mes: volForm.mes,
        sector: volForm.sector,
        coord_x: volForm.coord_x,
        coord_y: volForm.coord_y,
        meta_m3: parseFloat(volForm.meta_m3) || 0,
        ejecutado_m3: parseFloat(volForm.ejecutado_m3) || 0,
        hab_programados: parseInt(volForm.hab_programados, 10) || 0,
        hab_atendidos: parseInt(volForm.hab_atendidos, 10) || 0,
        notas: volForm.notas,
      };
      if (editingVol) {
        await api.put(`/presupuesto/matriz-volumenes/${editingVol.id}`, payload);
      } else {
        await api.post('/presupuesto/matriz-volumenes', payload);
      }
      setVolModalOpen(false);
      await fetchVolumenes();
      if (onChanged) onChanged();
    } catch (err: any) {
      dialogAlert({
        title: 'Error',
        message: err.response?.data?.message || 'No se pudo guardar el registro.',
        type: 'danger',
      });
    } finally {
      setSavingVol(false);
    }
  };

  const handleDeleteVol = async (row: MatrizVolumenRow) => {
    const ok = await dialogConfirm({
      title: 'Eliminar Registro',
      message: `¿Desea eliminar el registro de ${row.sector} (${row.mes})?`,
      type: 'danger',
    });
    if (!ok) return;
    try {
      await api.delete(`/presupuesto/matriz-volumenes/${row.id}`);
      await fetchVolumenes();
      if (onChanged) onChanged();
    } catch (err: any) {
      dialogAlert({
        title: 'Error',
        message: err.response?.data?.message || 'No se pudo eliminar el registro.',
        type: 'danger',
      });
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSavingCfg(true);
      await api.put('/presupuesto/matriz-config', { ...config, anio });
      await dialogAlert({
        title: 'Datos Guardados',
        message: '✅ Los datos generales del Convenio y la Meta Global se actualizaron correctamente.',
        type: 'success',
      });
      if (onChanged) onChanged();
    } catch (err: any) {
      dialogAlert({
        title: 'Error',
        message: err.response?.data?.message || 'No se pudo actualizar la configuración.',
        type: 'danger',
      });
    } finally {
      setSavingCfg(false);
    }
  };

  if (mode === 'convenio') {
    if (loadingCfg) {
      return <div style={{ padding: 30, textAlign: 'center', color: '#64748b' }}>⏳ Cargando datos del convenio...</div>;
    }

    return (
      <form
        onSubmit={handleSaveConfig}
        style={{
          background: '#ffffff',
          border: '1px solid #e2e8f0',
          borderRadius: 12,
          padding: 20,
          boxShadow: '0 2px 6px rgba(0,0,0,0.03)',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, flexWrap: 'wrap', gap: 10 }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: '#0f172a' }}>
              ⚙️ Datos Generales del Convenio PNSU y Meta Global
            </h3>
            <p style={{ margin: '3px 0 0', fontSize: 12, color: '#64748b' }}>
              La Meta Global (m³) se refleja automáticamente en el Dashboard Principal y Portal Público.
            </p>
          </div>
          <button
            type="submit"
            disabled={savingCfg}
            style={{
              background: '#0284c7',
              color: '#ffffff',
              border: 'none',
              padding: '8px 16px',
              borderRadius: 8,
              fontSize: 13,
              fontWeight: 700,
              cursor: savingCfg ? 'wait' : 'pointer',
            }}
          >
            {savingCfg ? '⏳ Guardando...' : '💾 Guardar Datos del Convenio'}
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
              Meta Global de Volumen (m³)
            </label>
            <input
              type="number"
              step="0.01"
              value={config.meta_convenio_m3}
              onChange={(e) => setConfig({ ...config, meta_convenio_m3: parseFloat(e.target.value) || 0 })}
              style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13, fontWeight: 700 }}
              required
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
              Plazo de Ejecución
            </label>
            <input
              type="text"
              value={config.plazo_ejecucion}
              onChange={(e) => setConfig({ ...config, plazo_ejecucion: e.target.value })}
              style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }}
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
              Modalidad
            </label>
            <input
              type="text"
              value={config.modalidad}
              onChange={(e) => setConfig({ ...config, modalidad: e.target.value })}
              style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }}
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
              N° Camiones Cisterna
            </label>
            <input
              type="number"
              value={config.num_camiones}
              onChange={(e) => setConfig({ ...config, num_camiones: parseInt(e.target.value, 10) || 1 })}
              style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }}
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
              N° Zonas / Sectores
            </label>
            <input
              type="number"
              value={config.num_zonas}
              onChange={(e) => setConfig({ ...config, num_zonas: parseInt(e.target.value, 10) || 6 })}
              style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }}
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
              Fecha Inicio de Reparto
            </label>
            <input
              type="date"
              value={config.fecha_inicio}
              onChange={(e) => setConfig({ ...config, fecha_inicio: e.target.value })}
              style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }}
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
              Fecha de Corte Matriz
            </label>
            <input
              type="date"
              value={config.fecha_corte}
              onChange={(e) => setConfig({ ...config, fecha_corte: e.target.value })}
              style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }}
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
              Fuente / Surtidor
            </label>
            <input
              type="text"
              value={config.surtidor_nombre}
              onChange={(e) => setConfig({ ...config, surtidor_nombre: e.target.value })}
              style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }}
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
              Ubicación del Surtidor
            </label>
            <input
              type="text"
              value={config.surtidor_ubicacion}
              onChange={(e) => setConfig({ ...config, surtidor_ubicacion: e.target.value })}
              style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }}
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
              Coordenada X (Longitud)
            </label>
            <input
              type="text"
              value={config.surtidor_coord_x}
              onChange={(e) => setConfig({ ...config, surtidor_coord_x: e.target.value })}
              style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }}
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
              Coordenada Y (Latitud)
            </label>
            <input
              type="text"
              value={config.surtidor_coord_y}
              onChange={(e) => setConfig({ ...config, surtidor_coord_y: e.target.value })}
              style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }}
            />
          </div>
        </div>

        <div style={{ marginTop: 14 }}>
          <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
            Meta SIAF / Actividad Operativa (Identificación de Recursos Financieros)
          </label>
          <textarea
            rows={2}
            value={config.actividad_operativa}
            onChange={(e) => setConfig({ ...config, actividad_operativa: e.target.value })}
            style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }}
          />
        </div>
      </form>
    );
  }

  // MODO: VOLÚMENES Y POBLACIÓN POR SECTOR (CRUD)
  const sectoresUnicos = Array.from(new Set(volumenes.map((v) => v.sector))).sort();
  const filtered = volumenes.filter((v) => {
    const matchMes = filtroMes === 'TODOS' || v.mes === filtroMes;
    const matchSec = filtroSector === 'TODOS' || v.sector === filtroSector;
    return matchMes && matchSec;
  });

  const sumMeta = filtered.reduce((acc, r) => acc + Number(r.meta_m3 || 0), 0);
  const sumEjec = filtered.reduce((acc, r) => acc + Number(r.ejecutado_m3 || 0), 0);
  const pctTotal = sumMeta > 0 ? ((sumEjec / sumMeta) * 100).toFixed(1) : '0.0';

  return (
    <div>
      {/* Barra de filtros + botón crear */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <select
            value={filtroMes}
            onChange={(e) => setFiltroMes(e.target.value)}
            style={{ padding: '7px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12.5, fontWeight: 600 }}
          >
            <option value="TODOS">📅 Todos los meses</option>
            {MESES_LIST.map((m) => (
              <option key={m.num} value={m.nombre}>{m.nombre}</option>
            ))}
          </select>

          <select
            value={filtroSector}
            onChange={(e) => setFiltroSector(e.target.value)}
            style={{ padding: '7px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12.5, fontWeight: 600 }}
          >
            <option value="TODOS">📍 Todos los sectores</option>
            {sectoresUnicos.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>

          <span style={{ background: '#eff6ff', color: '#1d4ed8', border: '1px solid #bfdbfe', padding: '5px 12px', borderRadius: 8, fontSize: 12, fontWeight: 700 }}>
            Ejecutado: {sumEjec.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m³ / {sumMeta.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m³ ({pctTotal}%)
          </span>
        </div>

        <button
          type="button"
          onClick={handleOpenCreateVol}
          style={{
            background: '#0284c7',
            color: '#ffffff',
            border: 'none',
            padding: '7px 14px',
            borderRadius: 8,
            fontSize: 12.5,
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          ➕ Registrar Volumen / Población
        </button>
      </div>

      {/* Tabla CRUD */}
      <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 12, overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
          <thead>
            <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569', textAlign: 'left' }}>
              <th style={{ padding: '10px 12px' }}>MES</th>
              <th style={{ padding: '10px 12px' }}>SECTOR / ZONA</th>
              <th style={{ padding: '10px 12px', textAlign: 'right' }}>META (m³)</th>
              <th style={{ padding: '10px 12px', textAlign: 'right' }}>EJECUTADO (m³)</th>
              <th style={{ padding: '10px 12px', textAlign: 'center' }}>% VOL</th>
              <th style={{ padding: '10px 12px', textAlign: 'center' }}>HAB. PROG</th>
              <th style={{ padding: '10px 12px', textAlign: 'center' }}>HAB. ATENDIDOS</th>
              <th style={{ padding: '10px 12px', textAlign: 'right' }}>ACCIONES</th>
            </tr>
          </thead>
          <tbody>
            {loadingVol ? (
              <tr><td colSpan={8} style={{ padding: 24, textAlign: 'center', color: '#64748b' }}>⏳ Cargando registros...</td></tr>
            ) : filtered.length === 0 ? (
              <tr><td colSpan={8} style={{ padding: 24, textAlign: 'center', color: '#64748b' }}>No hay registros para el filtro seleccionado.</td></tr>
            ) : (
              filtered.map((row) => {
                const pct = row.meta_m3 > 0 ? Math.round((row.ejecutado_m3 / row.meta_m3) * 100) : 0;
                return (
                  <tr key={row.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                    <td style={{ padding: '9px 12px', fontWeight: 800, color: '#0f172a' }}>{row.mes}</td>
                    <td style={{ padding: '9px 12px', color: '#334155', fontWeight: 600 }}>{row.sector}</td>
                    <td style={{ padding: '9px 12px', textAlign: 'right' }}>{Number(row.meta_m3).toFixed(2)}</td>
                    <td style={{ padding: '9px 12px', textAlign: 'right', fontWeight: 800, color: '#0284c7' }}>
                      {Number(row.ejecutado_m3).toFixed(2)}
                    </td>
                    <td style={{ padding: '9px 12px', textAlign: 'center' }}>
                      <span style={{ background: pct >= 100 ? '#dcfce7' : '#e0f2fe', color: pct >= 100 ? '#15803d' : '#0369a1', padding: '2px 8px', borderRadius: 999, fontWeight: 700, fontSize: 11 }}>
                        {pct}%
                      </span>
                    </td>
                    <td style={{ padding: '9px 12px', textAlign: 'center', color: '#64748b' }}>{row.hab_programados}</td>
                    <td style={{ padding: '9px 12px', textAlign: 'center', fontWeight: 800, color: '#15803d' }}>{row.hab_atendidos}</td>
                    <td style={{ padding: '9px 12px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <button
                        type="button"
                        onClick={() => handleOpenEditVol(row)}
                        style={{ background: '#f1f5f9', border: '1px solid #cbd5e1', borderRadius: 6, padding: '4px 8px', cursor: 'pointer', marginRight: 6, fontSize: 12 }}
                        title="Editar"
                      >
                        ✏️
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteVol(row)}
                        style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 6, padding: '4px 8px', cursor: 'pointer', fontSize: 12 }}
                        title="Eliminar"
                      >
                        🗑️
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Modal Crear / Editar Volumen y Población */}
      {volModalOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.55)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
            padding: 16,
          }}
        >
          <form
            onSubmit={handleSaveVol}
            style={{
              background: '#ffffff',
              borderRadius: 14,
              padding: 22,
              width: '100%',
              maxWidth: 520,
              boxShadow: '0 20px 40px rgba(0,0,0,0.2)',
            }}
          >
            <h3 style={{ margin: '0 0 14px', fontSize: 16, fontWeight: 800, color: '#0f172a' }}>
              {editingVol ? '✏️ Editar Registro de Volumen y Población' : '➕ Nuevo Registro de Volumen y Población'}
            </h3>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Mes</label>
                <select
                  value={volForm.mes_numero}
                  onChange={(e) => {
                    const num = parseInt(e.target.value, 10);
                    const found = MESES_LIST.find((m) => m.num === num);
                    setVolForm({ ...volForm, mes_numero: num, mes: found?.nombre || 'NOVIEMBRE' });
                  }}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }}
                >
                  {MESES_LIST.map((m) => (
                    <option key={m.num} value={m.num}>{m.nombre}</option>
                  ))}
                </select>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Sector / Zona</label>
                <input
                  list="sectores-matriz-list"
                  value={volForm.sector}
                  onChange={(e) => {
                    const val = e.target.value;
                    const base = SECTORES_BASE.find((s) => s.nombre === val);
                    setVolForm({
                      ...volForm,
                      sector: val,
                      coord_x: base ? base.x : volForm.coord_x,
                      coord_y: base ? base.y : volForm.coord_y,
                      hab_programados: base ? String(base.hab) : volForm.hab_programados,
                    });
                  }}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }}
                  required
                />
                <datalist id="sectores-matriz-list">
                  {SECTORES_BASE.map((s) => (
                    <option key={s.nombre} value={s.nombre} />
                  ))}
                </datalist>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Volumen Meta (m³)</label>
                <input
                  type="number"
                  step="0.01"
                  value={volForm.meta_m3}
                  onChange={(e) => setVolForm({ ...volForm, meta_m3: e.target.value })}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }}
                  required
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Volumen Ejecutado / Facturado (m³)</label>
                <input
                  type="number"
                  step="0.01"
                  value={volForm.ejecutado_m3}
                  onChange={(e) => setVolForm({ ...volForm, ejecutado_m3: e.target.value })}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }}
                  required
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Habitantes Programados</label>
                <input
                  type="number"
                  value={volForm.hab_programados}
                  onChange={(e) => setVolForm({ ...volForm, hab_programados: e.target.value })}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Habitantes Atendidos</label>
                <input
                  type="number"
                  value={volForm.hab_atendidos}
                  onChange={(e) => setVolForm({ ...volForm, hab_atendidos: e.target.value })}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Coordenada X</label>
                <input
                  type="text"
                  value={volForm.coord_x}
                  onChange={(e) => setVolForm({ ...volForm, coord_x: e.target.value })}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Coordenada Y</label>
                <input
                  type="text"
                  value={volForm.coord_y}
                  onChange={(e) => setVolForm({ ...volForm, coord_y: e.target.value })}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }}
                />
              </div>
            </div>

            <div style={{ marginTop: 12 }}>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Notas / Observaciones</label>
              <input
                type="text"
                value={volForm.notas}
                onChange={(e) => setVolForm({ ...volForm, notas: e.target.value })}
                placeholder="Ej. Corte quincenal 30/11/2026"
                style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 18 }}>
              <button
                type="button"
                onClick={() => setVolModalOpen(false)}
                style={{ padding: '8px 14px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#f8fafc', fontWeight: 700, cursor: 'pointer' }}
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingVol}
                style={{ padding: '8px 16px', borderRadius: 8, border: 'none', background: '#0284c7', color: '#fff', fontWeight: 700, cursor: 'pointer' }}
              >
                {savingVol ? 'Guardando...' : '💾 Guardar'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
