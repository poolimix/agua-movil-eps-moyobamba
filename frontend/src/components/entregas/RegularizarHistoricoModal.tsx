import React, { useEffect, useRef, useState } from 'react';
import api from '../../config/api';
import { dialogAlert, dialogConfirm } from '../../context/DialogContext';

interface DiaPreview {
  fecha: string;
  mes: string;
  mesLabel: string;
  totalExcelM3: number;
  yaRegistradoM3: number;
  yaRegistradoCount: number;
  tieneImportados: boolean;
  yaTieneEntregas: boolean;
  sectores: Array<{ sector: string; m3: number }>;
}

interface ResumenMes {
  mes: string;
  mesLabel: string;
  excelM3: number;
  sistemaM3: number;
  diasExcel: number;
  diasSinRegistro: number;
}

interface LoteImportado {
  lote_id: string;
  total_registros: number;
  total_m3: number;
  fecha_min: string;
  fecha_max: string;
  dias: Array<{ fecha: string; registros: number; m3: number }>;
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onCompleted: () => void;
}

export default function RegularizarHistoricoModal({ isOpen, onClose, onCompleted }: Props) {
  const [tab, setTab] = useState<'importar' | 'revertir'>('importar');
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [applying, setApplying] = useState(false);
  const [totalSistemaActualM3, setTotalSistemaActualM3] = useState(0);
  const [resumenMeses, setResumenMeses] = useState<ResumenMes[]>([]);
  const [dias, setDias] = useState<DiaPreview[]>([]);
  const [selectedFechas, setSelectedFechas] = useState<Set<string>>(new Set());
  const [filtroMes, setFiltroMes] = useState<string>('TODOS');
  const [fileName, setFileName] = useState<string>('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Lotes importados (para revertir)
  const [lotes, setLotes] = useState<LoteImportado[]>([]);
  const [loadingLotes, setLoadingLotes] = useState(false);
  const [expandedLote, setExpandedLote] = useState<string | null>(null);

  const fetchLotes = async () => {
    try {
      setLoadingLotes(true);
      const res = await api.get('/entregas/regularizar/lotes');
      setLotes(res.data?.lotes || []);
    } catch (err) {
      console.warn('Error consultando lotes de regularización:', err);
    } finally {
      setLoadingLotes(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      fetchLotes();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleUploadPreview = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    setFileName(file.name);

    try {
      setLoadingPreview(true);
      const fd = new FormData();
      fd.append('file', file);
      const res = await api.post('/entregas/regularizar/preview', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });

      const fetchedDias: DiaPreview[] = res.data?.dias || [];
      const fetchedMeses: ResumenMes[] = res.data?.resumenMeses || [];
      setTotalSistemaActualM3(Number(res.data?.totalSistemaActualM3 || 0));
      setResumenMeses(fetchedMeses);
      setDias(fetchedDias);
      setFiltroMes('TODOS');

      // Selección inteligente inicial: marcar SOLO días sin entregas de meses donde el sistema tiene menos del 80% del Excel
      const mesesPorCompletar = new Set(
        fetchedMeses.filter((m) => m.sistemaM3 < m.excelM3 * 0.8).map((m) => m.mes)
      );
      const initSelected = new Set<string>();
      for (const d of fetchedDias) {
        if (!d.yaTieneEntregas && mesesPorCompletar.has(d.mes)) {
          initSelected.add(d.fecha);
        }
      }
      setSelectedFechas(initSelected);
    } catch (err: any) {
      dialogAlert({
        title: 'Error leyendo Excel',
        message: err.response?.data?.message || 'No se pudo analizar el archivo Excel.',
        type: 'danger',
      });
    } finally {
      setLoadingPreview(false);
    }
  };

  const toggleFecha = (fecha: string) => {
    setSelectedFechas((prev) => {
      const next = new Set(prev);
      if (next.has(fecha)) next.delete(fecha);
      else next.add(fecha);
      return next;
    });
  };

  const selectMonth = (mes: string, onlyWithoutDeliveries: boolean) => {
    setSelectedFechas((prev) => {
      const next = new Set(prev);
      for (const d of dias) {
        if (d.mes === mes) {
          if (!onlyWithoutDeliveries || !d.yaTieneEntregas) {
            next.add(d.fecha);
          }
        }
      }
      return next;
    });
  };

  const unselectMonth = (mes: string) => {
    setSelectedFechas((prev) => {
      const next = new Set(prev);
      for (const d of dias) {
        if (d.mes === mes) next.delete(d.fecha);
      }
      return next;
    });
  };

  const handleApply = async () => {
    const diasSeleccionados = dias
      .filter((d) => selectedFechas.has(d.fecha))
      .map((d) => ({ fecha: d.fecha, sectores: d.sectores }));

    if (diasSeleccionados.length === 0) {
      dialogAlert({
        title: 'Sin días seleccionados',
        message: 'Marque al menos un día para regularizar.',
        type: 'warning',
      });
      return;
    }

    const totalAddM3 = dias
      .filter((d) => selectedFechas.has(d.fecha))
      .reduce((acc, d) => acc + d.totalExcelM3, 0);

    const ok = await dialogConfirm({
      title: 'Confirmar Regularización Histórica',
      message: `Se agregarán ${diasSeleccionados.length} días (+${totalAddM3.toFixed(2)} m³) sin borrar ni modificar ninguna entrega ya existente.\n\nPodrás revertir este lote o cualquier día específico en cualquier momento desde la pestaña "Revertir".`,
      confirmText: 'Sí, Aplicar',
      type: 'info',
    });
    if (!ok) return;

    try {
      setApplying(true);
      const res = await api.post('/entregas/regularizar/aplicar', { diasSeleccionados });
      await dialogAlert({
        title: 'Regularización Completada',
        message: res.data?.message || '✅ Fechas pasadas regularizadas correctamente.',
        type: 'success',
      });
      await fetchLotes();
      onCompleted();
      setTab('revertir');
    } catch (err: any) {
      dialogAlert({
        title: 'Error',
        message: err.response?.data?.message || 'No se pudo aplicar la regularización.',
        type: 'danger',
      });
    } finally {
      setApplying(false);
    }
  };

  const handleRevertLote = async (lote: LoteImportado) => {
    const ok = await dialogConfirm({
      title: 'Revertir Lote Importado',
      message: `¿Eliminar los ${lote.total_registros} registros (${lote.total_m3} m³) del lote ${lote.lote_id}?\n\nLas entregas reales registradas en campo/app NO se tocarán.`,
      confirmText: 'Sí, Revertir Lote',
      type: 'danger',
    });
    if (!ok) return;

    try {
      const res = await api.delete(`/entregas/regularizar/lote/${encodeURIComponent(lote.lote_id)}`);
      await dialogAlert({
        title: 'Lote Revertido',
        message: res.data?.message || '✅ Lote revertido correctamente.',
        type: 'success',
      });
      await fetchLotes();
      onCompleted();
    } catch (err: any) {
      dialogAlert({
        title: 'Error',
        message: err.response?.data?.message || 'No se pudo revertir el lote.',
        type: 'danger',
      });
    }
  };

  const handleRevertDia = async (fecha: string) => {
    const ok = await dialogConfirm({
      title: 'Revertir Día Importado',
      message: `¿Eliminar solo los registros importados del día ${fecha}? (No afecta entregas reales de campo)`,
      confirmText: 'Sí, Quitar Día',
      type: 'danger',
    });
    if (!ok) return;

    try {
      const res = await api.delete(`/entregas/regularizar/dia/${fecha}`);
      await dialogAlert({
        title: 'Día Revertido',
        message: res.data?.message || `✅ Día ${fecha} revertido.`,
        type: 'success',
      });
      await fetchLotes();
      onCompleted();
    } catch (err: any) {
      dialogAlert({
        title: 'Error',
        message: err.response?.data?.message || 'No se pudo revertir el día.',
        type: 'danger',
      });
    }
  };

  const handleRedistribuirHorarios = async () => {
    const ok = await dialogConfirm({
      title: '🕘 Ajustar horarios (9:00 AM - 5:00 PM)',
      message: 'Se asignarán horarios distintos entre 9:00 AM y 5:00 PM a cada sector en todos los registros regularizados existentes (sin alterar litros ni fechas). ¿Continuar?',
      type: 'info',
      confirmText: 'Sí, ajustar horarios',
      cancelText: 'Cancelar',
    });
    if (!ok) return;

    try {
      const res = await api.post('/entregas/regularizar/redistribuir-horarios');
      await dialogAlert({
        title: 'Horarios Actualizados',
        message: res.data?.message || 'Horarios redistribuidos entre 9:00 AM y 5:00 PM.',
        type: 'success',
      });
      onCompleted();
    } catch (err: any) {
      dialogAlert({
        title: 'Error',
        message: err.response?.data?.message || 'No se pudieron ajustar los horarios.',
        type: 'danger',
      });
    }
  };

  const diasFiltrados = filtroMes === 'TODOS' ? dias : dias.filter((d) => d.mes === filtroMes);
  const selectedM3 = dias
    .filter((d) => selectedFechas.has(d.fecha))
    .reduce((acc, d) => acc + d.totalExcelM3, 0);

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(15, 23, 42, 0.62)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1100,
        padding: 12,
      }}
    >
      <div
        style={{
          background: '#ffffff',
          borderRadius: 16,
          width: '100%',
          maxWidth: 920,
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
            padding: '15px 20px',
            background: 'linear-gradient(135deg, #0f172a 0%, #0369a1 100%)',
            color: '#ffffff',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <div>
            <h2 style={{ margin: 0, fontSize: 16.5, fontWeight: 900 }}>
              📥 Regularizar Entregas Pasadas (y Reversión Segura)
            </h2>
            <p style={{ margin: '2px 0 0', fontSize: 12, color: '#bae6fd' }}>
              Elige exactamente qué días importar desde Excel sin borrar entregas existentes, o revierte cualquier lote/día.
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

        {/* Tabs */}
        <div style={{ display: 'flex', gap: 8, padding: '12px 20px 0', borderBottom: '1px solid #e2e8f0', background: '#f8fafc' }}>
          <button
            type="button"
            onClick={() => setTab('importar')}
            style={{
              padding: '8px 16px',
              border: 'none',
              borderBottom: tab === 'importar' ? '3px solid #0284c7' : '3px solid transparent',
              background: 'transparent',
              fontWeight: 800,
              fontSize: 13,
              color: tab === 'importar' ? '#0284c7' : '#64748b',
              cursor: 'pointer',
            }}
          >
            📥 Subir Excel y Elegir Días
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('revertir');
              fetchLotes();
            }}
            style={{
              padding: '8px 16px',
              border: 'none',
              borderBottom: tab === 'revertir' ? '3px solid #dc2626' : '3px solid transparent',
              background: 'transparent',
              fontWeight: 800,
              fontSize: 13,
              color: tab === 'revertir' ? '#dc2626' : '#64748b',
              cursor: 'pointer',
            }}
          >
            ↩️ Revertir Importaciones ({lotes.length})
          </button>
        </div>

        {/* Body */}
        <div style={{ padding: 18, overflowY: 'auto', flex: 1 }}>
          {tab === 'importar' ? (
            <div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls"
                style={{ display: 'none' }}
                onChange={handleUploadPreview}
              />

              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 10,
                  background: '#f0f9ff',
                  border: '1px dashed #38bdf8',
                  borderRadius: 12,
                  padding: '12px 16px',
                  marginBottom: 14,
                }}
              >
                <div>
                  <strong style={{ fontSize: 13, color: '#0369a1', display: 'block' }}>
                    {fileName ? `📄 Archivo cargado: ${fileName}` : '1. Sube tu archivo FACTURACION DE AGUA.xlsx'}
                  </strong>
                  <span style={{ fontSize: 11.5, color: '#475569' }}>
                    El sistema detecta automáticamente qué días ya tienen entregas para evitar duplicados.
                  </span>
                </div>
                <button
                  type="button"
                  disabled={loadingPreview}
                  onClick={() => fileInputRef.current?.click()}
                  style={{
                    background: '#0284c7',
                    color: '#ffffff',
                    border: 'none',
                    borderRadius: 8,
                    padding: '8px 16px',
                    fontSize: 12.5,
                    fontWeight: 700,
                    cursor: loadingPreview ? 'wait' : 'pointer',
                  }}
                >
                  {loadingPreview ? '⏳ Analizando...' : '📂 Seleccionar Excel'}
                </button>
              </div>

              {resumenMeses.length > 0 && (
                <>
                  {/* Resumen por Mes con botones rápidos */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10, marginBottom: 14 }}>
                    {resumenMeses.map((m) => (
                      <div
                        key={m.mes}
                        style={{
                          background: '#ffffff',
                          border: '1px solid #e2e8f0',
                          borderRadius: 10,
                          padding: 10,
                        }}
                      >
                        <div style={{ fontSize: 12, fontWeight: 800, color: '#0f172a' }}>{m.mesLabel}</div>
                        <div style={{ fontSize: 11.5, color: '#475569', marginTop: 3 }}>
                          Sistema: <strong>{m.sistemaM3} m³</strong> • Excel: <strong>{m.excelM3} m³</strong>
                        </div>
                        <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
                          <button
                            type="button"
                            onClick={() => selectMonth(m.mes, true)}
                            style={{ flex: 1, fontSize: 11, fontWeight: 700, padding: '4px 6px', borderRadius: 6, border: '1px solid #bae6fd', background: '#f0f9ff', color: '#0369a1', cursor: 'pointer' }}
                          >
                            + Faltantes
                          </button>
                          <button
                            type="button"
                            onClick={() => unselectMonth(m.mes)}
                            style={{ flex: 1, fontSize: 11, fontWeight: 700, padding: '4px 6px', borderRadius: 6, border: '1px solid #e2e8f0', background: '#f8fafc', color: '#64748b', cursor: 'pointer' }}
                          >
                            Quitar
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Controles de selección */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
                    <select
                      value={filtroMes}
                      onChange={(e) => setFiltroMes(e.target.value)}
                      style={{ padding: '6px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12.5, fontWeight: 600 }}
                    >
                      <option value="TODOS">Todos los meses ({dias.length} días)</option>
                      {resumenMeses.map((m) => (
                        <option key={m.mes} value={m.mes}>{m.mesLabel} ({m.diasExcel} días)</option>
                      ))}
                    </select>

                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        onClick={() => setSelectedFechas(new Set(dias.filter((d) => !d.yaTieneEntregas).map((d) => d.fecha)))}
                        style={{ padding: '6px 10px', borderRadius: 8, border: '1px solid #bae6fd', background: '#f0f9ff', color: '#0369a1', fontSize: 11.5, fontWeight: 700, cursor: 'pointer' }}
                      >
                        ✓ Solo días sin entregas
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedFechas(new Set())}
                        style={{ padding: '6px 10px', borderRadius: 8, border: '1px solid #e2e8f0', background: '#f8fafc', color: '#475569', fontSize: 11.5, fontWeight: 700, cursor: 'pointer' }}
                      >
                        Desmarcar todos
                      </button>
                    </div>
                  </div>

                  {/* Lista Día por Día */}
                  <div style={{ border: '1px solid #e2e8f0', borderRadius: 10, maxHeight: 320, overflowY: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                      <thead>
                        <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', position: 'sticky', top: 0 }}>
                          <th style={{ padding: '8px 10px', width: 36, textAlign: 'center' }}>Sí</th>
                          <th style={{ padding: '8px 10px', textAlign: 'left' }}>Fecha</th>
                          <th style={{ padding: '8px 10px', textAlign: 'left' }}>Sectores en Excel</th>
                          <th style={{ padding: '8px 10px', textAlign: 'right' }}>Excel (m³)</th>
                          <th style={{ padding: '8px 10px', textAlign: 'right' }}>En Sistema</th>
                        </tr>
                      </thead>
                      <tbody>
                        {diasFiltrados.map((d) => {
                          const checked = selectedFechas.has(d.fecha);
                          return (
                            <tr
                              key={d.fecha}
                              onClick={() => toggleFecha(d.fecha)}
                              style={{
                                borderBottom: '1px solid #f1f5f9',
                                background: checked ? '#f0fdf4' : (d.yaTieneEntregas ? '#fffbeb' : '#ffffff'),
                                cursor: 'pointer',
                              }}
                            >
                              <td style={{ padding: '7px 10px', textAlign: 'center' }}>
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => {}}
                                  style={{ cursor: 'pointer' }}
                                />
                              </td>
                              <td style={{ padding: '7px 10px', fontWeight: 800, whiteSpace: 'nowrap' }}>{d.fecha}</td>
                              <td style={{ padding: '7px 10px', color: '#475569', fontSize: 11.5 }}>
                                {d.sectores.map((s) => `${s.sector} (${s.m3})`).join(' • ')}
                              </td>
                              <td style={{ padding: '7px 10px', textAlign: 'right', fontWeight: 800, color: '#0284c7', whiteSpace: 'nowrap' }}>
                                +{d.totalExcelM3.toFixed(2)} m³
                              </td>
                              <td style={{ padding: '7px 10px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                                {d.yaTieneEntregas ? (
                                  <span style={{ background: '#fef3c7', color: '#92400e', padding: '2px 7px', borderRadius: 999, fontWeight: 700, fontSize: 11 }}>
                                    Ya tiene {d.yaRegistradoM3} m³
                                  </span>
                                ) : (
                                  <span style={{ color: '#94a3b8', fontSize: 11 }}>0 m³</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          ) : (
            /* PESTAÑA REVERTIR IMPORTACIONES */
            <div>
              {loadingLotes ? (
                <div style={{ padding: 30, textAlign: 'center', color: '#64748b' }}>⏳ Cargando lotes importados...</div>
              ) : lotes.length === 0 ? (
                <div style={{ padding: 36, textAlign: 'center', color: '#64748b', background: '#f8fafc', borderRadius: 12, border: '1px dashed #cbd5e1' }}>
                  No hay lotes de regularización histórica activos. Todas las entregas actuales son registros directos de campo/web.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: 10,
                      background: '#f0f9ff',
                      border: '1px solid #bae6fd',
                      borderRadius: 10,
                      padding: '10px 14px',
                    }}
                  >
                    <span style={{ fontSize: 12, color: '#0369a1', fontWeight: 600 }}>
                      🕘 ¿Tus registros anteriores quedaron con la misma hora (12:00)? Redistribúyelos por sector entre 9:00 AM y 5:00 PM.
                    </span>
                    <button
                      type="button"
                      onClick={handleRedistribuirHorarios}
                      style={{
                        background: '#0284c7',
                        color: '#ffffff',
                        border: 'none',
                        borderRadius: 8,
                        padding: '6px 12px',
                        fontSize: 12,
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      🕘 Horarios 9am–5pm
                    </button>
                  </div>

                  {lotes.map((lote) => {
                    const isOpenLote = expandedLote === lote.lote_id;
                    return (
                      <div key={lote.lote_id} style={{ border: '1px solid #e2e8f0', borderRadius: 12, overflow: 'hidden' }}>
                        <div
                          style={{
                            padding: '12px 16px',
                            background: '#f8fafc',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            flexWrap: 'wrap',
                            gap: 10,
                          }}
                        >
                          <div>
                            <div style={{ fontWeight: 800, fontSize: 13.5, color: '#0f172a' }}>
                              📦 {lote.lote_id}
                            </div>
                            <div style={{ fontSize: 12, color: '#475569', marginTop: 2 }}>
                              Del <strong>{lote.fecha_min}</strong> al <strong>{lote.fecha_max}</strong> •{' '}
                              <strong>{lote.dias.length} días</strong> ({lote.total_registros} reg.) •{' '}
                              <strong style={{ color: '#0284c7' }}>{lote.total_m3} m³</strong>
                            </div>
                          </div>
                          <div style={{ display: 'flex', gap: 8 }}>
                            <button
                              type="button"
                              onClick={() => setExpandedLote(isOpenLote ? null : lote.lote_id)}
                              style={{ padding: '6px 12px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
                            >
                              {isOpenLote ? '▲ Ocultar días' : '▼ Ver / Quitar por día'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRevertLote(lote)}
                              style={{ padding: '6px 12px', borderRadius: 8, border: '1px solid #fca5a5', background: '#fef2f2', color: '#dc2626', fontSize: 12, fontWeight: 800, cursor: 'pointer' }}
                            >
                              ↩️ Revertir Lote Completo
                            </button>
                          </div>
                        </div>

                        {isOpenLote && (
                          <div style={{ padding: 12, maxHeight: 240, overflowY: 'auto', background: '#ffffff' }}>
                            {lote.dias.map((d) => (
                              <div
                                key={d.fecha}
                                style={{
                                  display: 'flex',
                                  justifyContent: 'space-between',
                                  alignItems: 'center',
                                  padding: '6px 10px',
                                  borderBottom: '1px solid #f1f5f9',
                                  fontSize: 12.5,
                                }}
                              >
                                <span>
                                  <strong>{d.fecha}</strong> — {d.registros} sectores ({d.m3} m³)
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleRevertDia(d.fecha)}
                                  style={{ background: '#fef2f2', border: '1px solid #fecaca', color: '#dc2626', borderRadius: 6, padding: '3px 8px', fontSize: 11.5, fontWeight: 700, cursor: 'pointer' }}
                                >
                                  🗑️ Quitar día
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        {tab === 'importar' && (
          <div
            style={{
              padding: '12px 20px',
              borderTop: '1px solid #e2e8f0',
              background: '#f8fafc',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 10,
            }}
          >
            <div style={{ fontSize: 12.5, color: '#334155' }}>
              Seleccionados: <strong>{selectedFechas.size} días</strong> (
              <strong style={{ color: '#059669' }}>+{selectedM3.toFixed(2)} m³</strong>)
              {dias.length > 0 && (
                <span>
                  {' '}➔ Nuevo total sistema:{' '}
                  <strong style={{ color: '#0284c7' }}>
                    {(totalSistemaActualM3 + selectedM3).toFixed(2)} m³
                  </strong>
                </span>
              )}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                onClick={onClose}
                style={{ padding: '8px 14px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#fff', fontWeight: 700, cursor: 'pointer' }}
              >
                Cerrar
              </button>
              <button
                type="button"
                disabled={applying || selectedFechas.size === 0}
                onClick={handleApply}
                style={{
                  padding: '8px 18px',
                  borderRadius: 8,
                  border: 'none',
                  background: selectedFechas.size === 0 ? '#94a3b8' : '#059669',
                  color: '#fff',
                  fontWeight: 800,
                  cursor: applying || selectedFechas.size === 0 ? 'not-allowed' : 'pointer',
                }}
              >
                {applying ? '⏳ Aplicando...' : '✅ Aplicar Regularización'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
