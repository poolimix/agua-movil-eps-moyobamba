import React, { useEffect, useState } from 'react';
import api from '../../config/api';
import { dialogAlert } from '../../context/DialogContext';

interface FilaPlanilla {
  id?: number;
  sector: string;
  surtidor: string;
  hora: string;
  cloro_recarga: string;
  cloro_descarga: string;
  turbiedad_recarga: string;
  turbiedad_entrega: string;
  operador: string;
  observaciones: string;
}

const SECTORES_DEFAULT = [
  { sector: 'BRISAS DEL MAYO', hora: '08:40' },
  { sector: 'EUCALIPTO', hora: '09:30' },
  { sector: 'SAN BORJA', hora: '11:20' },
  { sector: 'SOL DE INDAÑE', hora: '11:50' },
  { sector: 'SANTIAGO DE 8 VALLES', hora: '14:30' },
];

const getTodayIso = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

const createEmptyFilas = (surtidor: string, operador: string): FilaPlanilla[] =>
  SECTORES_DEFAULT.map((s) => ({
    sector: s.sector,
    surtidor,
    hora: s.hora,
    cloro_recarga: '',
    cloro_descarga: '',
    turbiedad_recarga: '',
    turbiedad_entrega: '',
    operador,
    observaciones: '',
  }));

interface Props {
  isOpen: boolean;
  initialFecha?: string;
  cisternas: any[];
  onClose: () => void;
  onSaved: () => void;
}

export default function PlanillaCloroTurbidezModal({
  isOpen,
  initialFecha,
  cisternas,
  onClose,
  onSaved,
}: Props) {
  const hoyIso = getTodayIso();
  const [fecha, setFecha] = useState<string>(initialFecha || hoyIso);
  const [surtidor, setSurtidor] = useState<string>('SAN MATEO');
  const [controlador, setControlador] = useState<string>('CARLOS MANUEL DEL AGUILA RIVA');
  const [cisternaId, setCisternaId] = useState<string>('');
  const [formatoTab, setFormatoTab] = useState<'cloro' | 'turbidez'>('cloro');
  const [filas, setFilas] = useState<FilaPlanilla[]>(() =>
    createEmptyFilas('SAN MATEO', 'CARLOS MANUEL DEL AGUILA RIVA')
  );
  const [loadingFecha, setLoadingFecha] = useState(false);
  const [saving, setSaving] = useState(false);
  const [existingCount, setExistingCount] = useState(0);

  useEffect(() => {
    if (isOpen && initialFecha) {
      setFecha(initialFecha);
    }
  }, [isOpen, initialFecha]);

  useEffect(() => {
    if (isOpen && cisternas.length > 0 && !cisternaId) {
      setCisternaId(String(cisternas[0].id));
    }
  }, [isOpen, cisternas]);

  // Cargar automáticamente los registros existentes para la fecha seleccionada
  useEffect(() => {
    if (!isOpen || !fecha) return;
    let cancelled = false;

    const loadFecha = async () => {
      try {
        setLoadingFecha(true);
        const res = await api.get(`/calidad/calidad/planilla-diaria?fecha=${fecha}`);
        if (cancelled) return;
        const regs: any[] = res.data?.registros || [];
        setExistingCount(regs.length);

        if (regs.length === 0) {
          setFilas(createEmptyFilas(surtidor, controlador));
          return;
        }

        const firstSurt = regs[0]?.surtidor || 'SAN MATEO';
        const firstCtrl = regs[0]?.registrado_por || regs[0]?.conductor_nombre || 'CARLOS MANUEL DEL AGUILA RIVA';
        setSurtidor(firstSurt);
        setControlador(firstCtrl);

        // Combinar los 5 sectores base con lo guardado en BD (más cualquier sector extra)
        const usados = new Set<number>();
        const merged: FilaPlanilla[] = SECTORES_DEFAULT.map((base) => {
          const match = regs.find(
            (r) =>
              !usados.has(r.id) &&
              String(r.sector || '')
                .toUpperCase()
                .trim()
                .includes(base.sector.replace('EUCALIPTO', 'EUCALIPTO').split(' ')[0])
          );
          if (match) {
            usados.add(match.id);
            return {
              id: match.id,
              sector: match.sector || base.sector,
              surtidor: match.surtidor || firstSurt,
              hora: match.hora_medicion || base.hora,
              cloro_recarga: match.cloro_recarga_ppm !== null && match.cloro_recarga_ppm !== undefined ? String(match.cloro_recarga_ppm) : '',
              cloro_descarga: match.cloro_residual_ppm !== null && match.cloro_residual_ppm !== undefined ? String(match.cloro_residual_ppm) : '',
              turbiedad_recarga: match.turbiedad_recarga_ntu !== null && match.turbiedad_recarga_ntu !== undefined ? String(match.turbiedad_recarga_ntu) : '',
              turbiedad_entrega: match.turbiedad_ntu !== null && match.turbiedad_ntu !== undefined ? String(match.turbiedad_ntu) : '',
              operador: match.conductor_nombre || firstCtrl,
              observaciones: match.observaciones || '',
            };
          }
          return {
            sector: base.sector,
            surtidor: firstSurt,
            hora: base.hora,
            cloro_recarga: '',
            cloro_descarga: '',
            turbiedad_recarga: '',
            turbiedad_entrega: '',
            operador: firstCtrl,
            observaciones: '',
          };
        });

        // Agregar cualquier otro registro de esa fecha que no coincidió con los 5 sectores base
        for (const r of regs) {
          if (!usados.has(r.id)) {
            merged.push({
              id: r.id,
              sector: r.sector || r.punto_muestreo || 'OTRO SECTOR',
              surtidor: r.surtidor || firstSurt,
              hora: r.hora_medicion || '08:00',
              cloro_recarga: r.cloro_recarga_ppm !== null && r.cloro_recarga_ppm !== undefined ? String(r.cloro_recarga_ppm) : '',
              cloro_descarga: r.cloro_residual_ppm !== null && r.cloro_residual_ppm !== undefined ? String(r.cloro_residual_ppm) : '',
              turbiedad_recarga: r.turbiedad_recarga_ntu !== null && r.turbiedad_recarga_ntu !== undefined ? String(r.turbiedad_recarga_ntu) : '',
              turbiedad_entrega: r.turbiedad_ntu !== null && r.turbiedad_ntu !== undefined ? String(r.turbiedad_ntu) : '',
              operador: r.conductor_nombre || firstCtrl,
              observaciones: r.observaciones || '',
            });
          }
        }

        setFilas(merged);
      } catch (err) {
        console.warn('Error cargando planilla por fecha:', err);
        setFilas(createEmptyFilas(surtidor, controlador));
      } finally {
        if (!cancelled) setLoadingFecha(false);
      }
    };

    loadFecha();
    return () => {
      cancelled = true;
    };
  }, [isOpen, fecha]);

  if (!isOpen) return null;

  const updateFila = (idx: number, field: keyof FilaPlanilla, value: string) => {
    setFilas((prev) => prev.map((f, i) => (i === idx ? { ...f, [field]: value } : f)));
  };

  const handleCopyRecargaAll = (field: 'cloro_recarga' | 'turbiedad_recarga') => {
    const firstVal = filas.find((f) => f[field].trim() !== '')?.[field];
    if (!firstVal) return;
    setFilas((prev) => prev.map((f) => ({ ...f, [field]: firstVal })));
  };

  const handleAddFila = () => {
    setFilas((prev) => [
      ...prev,
      {
        sector: '',
        surtidor,
        hora: '08:00',
        cloro_recarga: prev[0]?.cloro_recarga || '',
        cloro_descarga: '',
        turbiedad_recarga: prev[0]?.turbiedad_recarga || '',
        turbiedad_entrega: '',
        operador: controlador,
        observaciones: '',
      },
    ]);
  };

  const handleRemoveFila = (idx: number) => {
    setFilas((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fecha) {
      dialogAlert({ title: 'Fecha requerida', message: 'Seleccione una fecha válida.', type: 'warning' });
      return;
    }

    const filasConDatos = filas.filter(
      (f) =>
        f.sector.trim() !== '' &&
        (f.cloro_recarga.trim() !== '' ||
          f.cloro_descarga.trim() !== '' ||
          f.turbiedad_recarga.trim() !== '' ||
          f.turbiedad_entrega.trim() !== '')
    );

    if (filasConDatos.length === 0) {
      dialogAlert({
        title: 'Sin valores ingresados',
        message: 'Ingrese al menos un valor de Cloro Residual o Turbidez en alguno de los sectores.',
        type: 'warning',
      });
      return;
    }

    try {
      setSaving(true);
      const res = await api.post('/calidad/calidad/planilla-diaria', {
        fecha,
        surtidor,
        controlador_campo: controlador,
        cisterna_id: cisternaId ? Number(cisternaId) : null,
        filas: filasConDatos,
      });

      await dialogAlert({
        title: 'Planilla Guardada',
        message: res.data?.message || `✅ Datos del ${fecha} registrados/actualizados correctamente.`,
        type: 'success',
      });

      onSaved();
      onClose();
    } catch (err: any) {
      dialogAlert({
        title: 'Error al guardar',
        message: err.response?.data?.message || 'No se pudo guardar la planilla diaria.',
        type: 'danger',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(15, 23, 42, 0.6)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1100,
        padding: 16,
      }}
    >
      <form
        onSubmit={handleSave}
        style={{
          background: '#ffffff',
          borderRadius: 16,
          width: '100%',
          maxWidth: 980,
          maxHeight: '92vh',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          boxShadow: '0 24px 48px rgba(15, 23, 42, 0.28)',
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: '16px 22px',
            background: 'linear-gradient(135deg, #0f172a 0%, #0369a1 100%)',
            color: '#ffffff',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
          }}
        >
          <div>
            <h2 style={{ margin: 0, fontSize: 17, fontWeight: 900 }}>
              📋 Registro / Actualización de Cloro Residual y Turbidez por Fecha
            </h2>
            <p style={{ margin: '3px 0 0', fontSize: 12, color: '#bae6fd' }}>
              Ingrese o actualice los formatos oficiales desde fechas anteriores hasta hoy (sin firma de responsable).
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{
              background: 'rgba(255,255,255,0.18)',
              color: '#fff',
              border: 'none',
              borderRadius: 8,
              width: 32,
              height: 32,
              fontSize: 16,
              cursor: 'pointer',
              fontWeight: 800,
            }}
          >
            ✕
          </button>
        </div>

        {/* Body */}
        <div style={{ padding: 20, overflowY: 'auto', flex: 1 }}>
          {/* Cabecera del Formato: Fecha, Controlador, Surtidor, Cisterna */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
              gap: 12,
              background: '#f8fafc',
              border: '1px solid #e2e8f0',
              borderRadius: 12,
              padding: 14,
              marginBottom: 16,
            }}
          >
            <div>
              <label style={{ display: 'block', fontSize: 11, fontWeight: 800, color: '#334155', marginBottom: 4 }}>
                FECHA (Hasta hoy) *
              </label>
              <input
                type="date"
                max={hoyIso}
                value={fecha}
                onChange={(e) => setFecha(e.target.value)}
                required
                style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1.5px solid #0284c7', fontSize: 13, fontWeight: 700 }}
              />
              {existingCount > 0 && (
                <span style={{ fontSize: 11, color: '#059669', fontWeight: 700, display: 'block', marginTop: 3 }}>
                  ✓ {existingCount} registro(s) cargados para editar
                </span>
              )}
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 11, fontWeight: 800, color: '#334155', marginBottom: 4 }}>
                CONTROLADOR DE CAMPO / OPERADOR
              </label>
              <input
                type="text"
                value={controlador}
                onChange={(e) => {
                  const val = e.target.value;
                  setControlador(val);
                  setFilas((prev) => prev.map((f) => ({ ...f, operador: val })));
                }}
                style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12.5 }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 11, fontWeight: 800, color: '#334155', marginBottom: 4 }}>
                SURTIDOR
              </label>
              <input
                type="text"
                value={surtidor}
                onChange={(e) => {
                  const val = e.target.value;
                  setSurtidor(val);
                  setFilas((prev) => prev.map((f) => ({ ...f, surtidor: val })));
                }}
                style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12.5 }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 11, fontWeight: 800, color: '#334155', marginBottom: 4 }}>
                CISTERNA (OPCIONAL)
              </label>
              <select
                value={cisternaId}
                onChange={(e) => setCisternaId(e.target.value)}
                style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12.5 }}
              >
                <option value="">-- Seleccionar --</option>
                {cisternas.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.placa} ({c.capacidad_m3 || 19} m³)
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Selector entre Formato 1 (Cloro Residual) y Formato 2 (Turbidez) */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
            <div style={{ display: 'inline-flex', background: '#f1f5f9', padding: 4, borderRadius: 10, gap: 4 }}>
              <button
                type="button"
                onClick={() => setFormatoTab('cloro')}
                style={{
                  padding: '7px 16px',
                  borderRadius: 8,
                  border: 'none',
                  fontSize: 12.5,
                  fontWeight: 800,
                  cursor: 'pointer',
                  background: formatoTab === 'cloro' ? '#0284c7' : 'transparent',
                  color: formatoTab === 'cloro' ? '#ffffff' : '#475569',
                }}
              >
                🧪 Formato de Cloro Residual (mg/L)
              </button>
              <button
                type="button"
                onClick={() => setFormatoTab('turbidez')}
                style={{
                  padding: '7px 16px',
                  borderRadius: 8,
                  border: 'none',
                  fontSize: 12.5,
                  fontWeight: 800,
                  cursor: 'pointer',
                  background: formatoTab === 'turbidez' ? '#0284c7' : 'transparent',
                  color: formatoTab === 'turbidez' ? '#ffffff' : '#475569',
                }}
              >
                💧 Formato de Turbidez (UNT)
              </button>
            </div>

            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                onClick={() =>
                  handleCopyRecargaAll(formatoTab === 'cloro' ? 'cloro_recarga' : 'turbiedad_recarga')
                }
                style={{
                  background: '#f0f9ff',
                  color: '#0369a1',
                  border: '1px solid #bae6fd',
                  borderRadius: 8,
                  padding: '6px 12px',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
                title="Copia el primer valor de Recarga a todos los sectores"
              >
                📋 Repetir Recarga en todos
              </button>
              <button
                type="button"
                onClick={handleAddFila}
                style={{
                  background: '#f8fafc',
                  color: '#334155',
                  border: '1px solid #cbd5e1',
                  borderRadius: 8,
                  padding: '6px 12px',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                ➕ Agregar Sector
              </button>
            </div>
          </div>

          {loadingFecha ? (
            <div style={{ padding: 36, textAlign: 'center', color: '#64748b' }}>
              ⏳ Consultando registros del {fecha}...
            </div>
          ) : formatoTab === 'cloro' ? (
            /* FORMATO 1: CLORO RESIDUAL (SIN FIRMA DEL RESPONSABLE) */
            <div style={{ border: '1px solid #cbd5e1', borderRadius: 10, overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                <thead>
                  <tr style={{ background: '#fed7aa', color: '#431407' }}>
                    <th rowSpan={2} style={{ padding: '8px 10px', border: '1px solid #fdba74', textAlign: 'center', width: 40 }}>N°</th>
                    <th rowSpan={2} style={{ padding: '8px 10px', border: '1px solid #fdba74', textAlign: 'left' }}>SECTOR</th>
                    <th rowSpan={2} style={{ padding: '8px 10px', border: '1px solid #fdba74', textAlign: 'center', width: 125 }}>LMP (mg/L)</th>
                    <th rowSpan={2} style={{ padding: '8px 10px', border: '1px solid #fdba74', textAlign: 'center', width: 130 }}>SURTIDOR</th>
                    <th colSpan={2} style={{ padding: '6px 10px', border: '1px solid #fdba74', textAlign: 'center' }}>
                      CLORO RESIDUAL (MG/L CL2)
                    </th>
                    <th rowSpan={2} style={{ padding: '8px 6px', border: '1px solid #fdba74', width: 40 }}></th>
                  </tr>
                  <tr style={{ background: '#ffedd5', color: '#7c2d12' }}>
                    <th style={{ padding: '6px 10px', border: '1px solid #fdba74', textAlign: 'center', width: 120 }}>RECARGA</th>
                    <th style={{ padding: '6px 10px', border: '1px solid #fdba74', textAlign: 'center', width: 120 }}>DESCARGA</th>
                  </tr>
                </thead>
                <tbody>
                  {filas.map((fila, idx) => (
                    <tr key={idx} style={{ borderBottom: '1px solid #e2e8f0' }}>
                      <td style={{ padding: '7px 10px', textAlign: 'center', fontWeight: 800 }}>{idx + 1}</td>
                      <td style={{ padding: '6px 8px' }}>
                        <input
                          type="text"
                          value={fila.sector}
                          onChange={(e) => updateFila(idx, 'sector', e.target.value)}
                          placeholder="Nombre del sector"
                          style={{ width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12.5, fontWeight: 600 }}
                        />
                      </td>
                      <td style={{ padding: '6px 8px', textAlign: 'center', fontSize: 11.5, color: '#475569', fontWeight: 700 }}>
                        (0.5 a 5.0 mg/L)
                      </td>
                      <td style={{ padding: '6px 8px' }}>
                        <input
                          type="text"
                          value={fila.surtidor}
                          onChange={(e) => updateFila(idx, 'surtidor', e.target.value)}
                          style={{ width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12, textAlign: 'center' }}
                        />
                      </td>
                      <td style={{ padding: '6px 8px' }}>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          placeholder="Ej. 2.90"
                          value={fila.cloro_recarga}
                          onChange={(e) => updateFila(idx, 'cloro_recarga', e.target.value)}
                          style={{ width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid #93c5fd', fontSize: 13, textAlign: 'center', fontWeight: 700 }}
                        />
                      </td>
                      <td style={{ padding: '6px 8px' }}>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          placeholder="Ej. 0.75"
                          value={fila.cloro_descarga}
                          onChange={(e) => updateFila(idx, 'cloro_descarga', e.target.value)}
                          style={{ width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid #6ee7b7', fontSize: 13, textAlign: 'center', fontWeight: 700 }}
                        />
                      </td>
                      <td style={{ padding: '6px', textAlign: 'center' }}>
                        <button
                          type="button"
                          onClick={() => handleRemoveFila(idx)}
                          style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 14 }}
                          title="Quitar fila"
                        >
                          🗑️
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            /* FORMATO 2: TURBIDEZ (SIN FIRMA DEL RESPONSABLE) */
            <div style={{ border: '1px solid #cbd5e1', borderRadius: 10, overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                <thead>
                  <tr style={{ background: '#fed7aa', color: '#431407' }}>
                    <th rowSpan={2} style={{ padding: '8px 8px', border: '1px solid #fdba74', textAlign: 'center', width: 36 }}>N°</th>
                    <th rowSpan={2} style={{ padding: '8px 10px', border: '1px solid #fdba74', textAlign: 'left' }}>SECTOR</th>
                    <th rowSpan={2} style={{ padding: '8px 8px', border: '1px solid #fdba74', textAlign: 'center', width: 92 }}>Hora</th>
                    <th rowSpan={2} style={{ padding: '8px 8px', border: '1px solid #fdba74', textAlign: 'center', width: 85 }}>VMP (UNT)</th>
                    <th colSpan={2} style={{ padding: '6px 8px', border: '1px solid #fdba74', textAlign: 'center' }}>
                      Valor Obtenido (UNT)
                    </th>
                    <th rowSpan={2} style={{ padding: '8px 10px', border: '1px solid #fdba74', textAlign: 'left', width: 170 }}>Nombre del Operador</th>
                    <th rowSpan={2} style={{ padding: '8px 10px', border: '1px solid #fdba74', textAlign: 'left', width: 150 }}>Observaciones</th>
                    <th rowSpan={2} style={{ padding: '8px 6px', border: '1px solid #fdba74', width: 36 }}></th>
                  </tr>
                  <tr style={{ background: '#ffedd5', color: '#7c2d12' }}>
                    <th style={{ padding: '6px 8px', border: '1px solid #fdba74', textAlign: 'center', width: 105 }}>Punto de recarga</th>
                    <th style={{ padding: '6px 8px', border: '1px solid #fdba74', textAlign: 'center', width: 105 }}>Punto de entrega</th>
                  </tr>
                </thead>
                <tbody>
                  {filas.map((fila, idx) => (
                    <tr key={idx} style={{ borderBottom: '1px solid #e2e8f0' }}>
                      <td style={{ padding: '7px 8px', textAlign: 'center', fontWeight: 800 }}>{idx + 1}</td>
                      <td style={{ padding: '6px 6px' }}>
                        <input
                          type="text"
                          value={fila.sector}
                          onChange={(e) => updateFila(idx, 'sector', e.target.value)}
                          style={{ width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12, fontWeight: 600 }}
                        />
                      </td>
                      <td style={{ padding: '6px 6px' }}>
                        <input
                          type="time"
                          value={fila.hora}
                          onChange={(e) => updateFila(idx, 'hora', e.target.value)}
                          style={{ width: '100%', padding: '5px 6px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12 }}
                        />
                      </td>
                      <td style={{ padding: '6px 6px', textAlign: 'center', fontSize: 11.5, color: '#475569', fontWeight: 700 }}>
                        5.00 UNT
                      </td>
                      <td style={{ padding: '6px 6px' }}>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          placeholder="Ej. 2.90"
                          value={fila.turbiedad_recarga}
                          onChange={(e) => updateFila(idx, 'turbiedad_recarga', e.target.value)}
                          style={{ width: '100%', padding: '6px 6px', borderRadius: 6, border: '1px solid #93c5fd', fontSize: 12.5, textAlign: 'center', fontWeight: 700 }}
                        />
                      </td>
                      <td style={{ padding: '6px 6px' }}>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          placeholder="Ej. 3.24"
                          value={fila.turbiedad_entrega}
                          onChange={(e) => updateFila(idx, 'turbiedad_entrega', e.target.value)}
                          style={{ width: '100%', padding: '6px 6px', borderRadius: 6, border: '1px solid #6ee7b7', fontSize: 12.5, textAlign: 'center', fontWeight: 700 }}
                        />
                      </td>
                      <td style={{ padding: '6px 6px' }}>
                        <input
                          type="text"
                          value={fila.operador}
                          onChange={(e) => updateFila(idx, 'operador', e.target.value)}
                          style={{ width: '100%', padding: '6px 6px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 11.5 }}
                        />
                      </td>
                      <td style={{ padding: '6px 6px' }}>
                        <input
                          type="text"
                          value={fila.observaciones}
                          onChange={(e) => updateFila(idx, 'observaciones', e.target.value)}
                          placeholder="Opcional"
                          style={{ width: '100%', padding: '6px 6px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 11.5 }}
                        />
                      </td>
                      <td style={{ padding: '6px', textAlign: 'center' }}>
                        <button
                          type="button"
                          onClick={() => handleRemoveFila(idx)}
                          style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 14 }}
                          title="Quitar fila"
                        >
                          🗑️
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          style={{
            padding: '14px 22px',
            borderTop: '1px solid #e2e8f0',
            background: '#f8fafc',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <span style={{ fontSize: 12, color: '#64748b' }}>
            💡 Puede llenar ambos formatos (Cloro y Turbidez) para la fecha <strong>{fecha}</strong> y guardar todo de una vez.
          </span>
          <div style={{ display: 'flex', gap: 10 }}>
            <button
              type="button"
              onClick={onClose}
              style={{
                padding: '9px 16px',
                borderRadius: 8,
                border: '1px solid #cbd5e1',
                background: '#ffffff',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              style={{
                padding: '9px 20px',
                borderRadius: 8,
                border: 'none',
                background: '#059669',
                color: '#ffffff',
                fontWeight: 800,
                cursor: saving ? 'wait' : 'pointer',
              }}
            >
              {saving ? '⏳ Guardando...' : '💾 Guardar / Actualizar Planilla'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
