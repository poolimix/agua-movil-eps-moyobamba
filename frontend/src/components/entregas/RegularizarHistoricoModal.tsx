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

interface BeneficiarioFaltante {
  key: string;
  nombre: string;
  dni: string;
  sector: string;
  habitantes: number;
  mz: string;
  lt: string;
  direccion: string;
  totalEntregas: number;
  totalLitros: number;
}

interface EntregaDiaBeneficiario {
  beneficiarioId: number | null;
  nombre: string;
  dni: string;
  sector: string;
  habitantes: number;
  mz: string;
  lt: string;
  direccion: string;
  litros: number;
  esNuevo: boolean;
}

interface DiaBeneficiarioPreview {
  fecha: string;
  totalExcelM3: number;
  totalBeneficiarios: number;
  faltantesEnDia: number;
  sectoresResumen: Array<{ sector: string; m3: number }>;
  yaRegistradoRealM3: number;
  yaRegistradoImportadoM3: number;
  yaRegistradoM3: number;
  yaTieneEntregasReales: boolean;
  entregas: EntregaDiaBeneficiario[];
}

const MESES_NOMBRE = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Setiembre', 'Octubre', 'Noviembre', 'Diciembre',
];

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onCompleted: () => void;
}

export default function RegularizarHistoricoModal({ isOpen, onClose, onCompleted }: Props) {
  const [tab, setTab] = useState<'beneficiarios' | 'importar' | 'revertir'>('beneficiarios');
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [applying, setApplying] = useState(false);
  const [totalSistemaActualM3, setTotalSistemaActualM3] = useState(0);
  const [resumenMeses, setResumenMeses] = useState<ResumenMes[]>([]);
  const [dias, setDias] = useState<DiaPreview[]>([]);
  const [selectedFechas, setSelectedFechas] = useState<Set<string>>(new Set());
  const [filtroMes, setFiltroMes] = useState<string>('TODOS');
  const [fileName, setFileName] = useState<string>('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Estado para importación por BENEFICIARIO (Anexo 2 / Quincenal)
  const benFileInputRef = useRef<HTMLInputElement>(null);
  const [benFile, setBenFile] = useState<File | null>(null);
  const [benFileName, setBenFileName] = useState<string>('');
  const [benLoading, setBenLoading] = useState(false);
  const [benApplying, setBenApplying] = useState(false);
  const [benFormato, setBenFormato] = useState<string>('');
  const [benAnio, setBenAnio] = useState<number>(2026);
  const [benMes, setBenMes] = useState<number>(9);
  const [benDiaUnico, setBenDiaUnico] = useState<number>(31);
  const [benDiaInicio, setBenDiaInicio] = useState<number>(1);
  const [benDiaFin, setBenDiaFin] = useState<number>(14);
  const [benDias, setBenDias] = useState<DiaBeneficiarioPreview[]>([]);
  const [benSelectedFechas, setBenSelectedFechas] = useState<Set<string>>(new Set());
  const [benFaltantes, setBenFaltantes] = useState<BeneficiarioFaltante[]>([]);
  const [benEncontradosCount, setBenEncontradosCount] = useState<number>(0);
  const [benTotalArchivoM3, setBenTotalArchivoM3] = useState<number>(0);
  const [benCrearFaltantes, setBenCrearFaltantes] = useState<boolean>(true);
  const [benReemplazarHistorico, setBenReemplazarHistorico] = useState<boolean>(true);
  const [benConciliarExistentes, setBenConciliarExistentes] = useState<boolean>(true);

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

  const handleRecalcularPorHabitantes = async () => {
    const ok = await dialogConfirm({
      title: '👥 Ajustar Distribución a 50 L/hab/día',
      message:
        'Se recalcularán las entregas grupales existentes (depósitos por sector y lotes diarios) proporcionalmente al N° de integrantes de cada familia (50 L por persona/día).\n\n• El volumen total de cada día, mes y sector se mantiene 100% EXACTO.\n• Todas las fotos y firmas quedan intactas.\n\n¿Ejecutar ajuste proporcional?',
      type: 'info',
      confirmText: 'Sí, Ajustar por Habitantes',
      cancelText: 'Cancelar',
    });
    if (!ok) return;

    try {
      setApplying(true);
      const res = await api.post('/entregas/regularizar/recalcular-por-habitantes');
      await dialogAlert({
        title: 'Distribución Ajustada',
        message: res.data?.message || '✅ Entregas ajustadas proporcionalmente por número de habitantes.',
        type: 'success',
      });
      await fetchLotes();
      onCompleted();
    } catch (err: any) {
      dialogAlert({
        title: 'Error',
        message: err.response?.data?.message || 'No se pudo recalcular por habitantes.',
        type: 'danger',
      });
    } finally {
      setApplying(false);
    }
  };

  const handleCuadrarMatrizOficial = async () => {
    const ok = await dialogConfirm({
      title: '⚖️ Cuadrar Ago–16 Dic 2026 con Matriz Oficial PNSU',
      message:
        'Se ajustarán automáticamente los volúmenes de Agosto (12.95 m³), Setiembre (647.70 m³), Octubre (688.35 m³), Noviembre (695.70 m³) y 1.ª Quincena de Diciembre 01–16 Dic (361.00 m³) = 2,405.70 m³ por cada uno de los 6 sectores.\n\n• Completa los días faltantes del 01 al 16 de diciembre (ej. días 2–7) proporcionalmente por habitantes.\n• Conserva TODAS las entregas con foto y firma intactas.\n• No toca entregas del 17 de diciembre en adelante.\n\n¿Ejecutar cuadre automático ahora?',
      type: 'info',
      confirmText: 'Sí, Cuadrar Exacto',
      cancelText: 'Cancelar',
    });
    if (!ok) return;

    try {
      setApplying(true);
      const res = await api.post('/entregas/regularizar/cuadrar-matriz');
      await dialogAlert({
        title: 'Cuadre Completado',
        message: res.data?.message || '✅ Entregas cuadradas exactamente con la Matriz Oficial.',
        type: 'success',
      });
      await fetchLotes();
      onCompleted();
    } catch (err: any) {
      dialogAlert({
        title: 'Error en Cuadre',
        message: err.response?.data?.message || 'No se pudo ejecutar el cuadre con la matriz.',
        type: 'danger',
      });
    } finally {
      setApplying(false);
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

  const runBeneficiarioPreview = async (
    file: File,
    overrides?: { anio?: number; mes?: number; diaUnico?: number; diaInicio?: number; diaFin?: number }
  ) => {
    try {
      setBenLoading(true);
      const fd = new FormData();
      fd.append('file', file);
      if (overrides?.anio) fd.append('anio', String(overrides.anio));
      if (overrides?.mes) fd.append('mes', String(overrides.mes));
      if (overrides?.diaUnico) fd.append('diaUnico', String(overrides.diaUnico));
      if (overrides?.diaInicio) fd.append('diaInicio', String(overrides.diaInicio));
      if (overrides?.diaFin) fd.append('diaFin', String(overrides.diaFin));

      const res = await api.post('/entregas/regularizar/preview-formato', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });

      const fetchedDias: DiaBeneficiarioPreview[] = res.data?.dias || [];
      setBenFormato(res.data?.formatoDetectado || '');
      if (res.data?.anioDetectado) setBenAnio(res.data.anioDetectado);
      if (res.data?.mesDetectado) setBenMes(res.data.mesDetectado);
      if (res.data?.diaUnicoDetectado) setBenDiaUnico(res.data.diaUnicoDetectado);
      if (Array.isArray(res.data?.rangoDiasDetectado)) {
        setBenDiaInicio(res.data.rangoDiasDetectado[0]);
        setBenDiaFin(res.data.rangoDiasDetectado[1]);
      }
      setTotalSistemaActualM3(Number(res.data?.totalSistemaActualM3 || 0));
      setBenTotalArchivoM3(Number(res.data?.totalArchivoM3 || 0));
      setBenEncontradosCount(Number(res.data?.beneficiariosEncontradosCount || 0));
      setBenFaltantes(res.data?.beneficiariosFaltantes || []);
      setBenDias(fetchedDias);

      // Seleccionar todos los días del archivo por defecto (las entregas con foto conservan su foto intacta y solo ajustan litros)
      setBenSelectedFechas(new Set(fetchedDias.map((d) => d.fecha)));
    } catch (err: any) {
      dialogAlert({
        title: 'Error leyendo formato Excel',
        message: err.response?.data?.message || 'No se pudo analizar el archivo de entregas por beneficiario.',
        type: 'danger',
      });
    } finally {
      setBenLoading(false);
    }
  };

  const handleUploadBeneficiarioFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    setBenFile(file);
    setBenFileName(file.name);
    await runBeneficiarioPreview(file);
  };

  const toggleBenFecha = (fecha: string) => {
    setBenSelectedFechas((prev) => {
      const next = new Set(prev);
      if (next.has(fecha)) next.delete(fecha);
      else next.add(fecha);
      return next;
    });
  };

  const handleApplyBeneficiarios = async () => {
    const diasSeleccionados = benDias
      .filter((d) => benSelectedFechas.has(d.fecha))
      .map((d) => ({ fecha: d.fecha, entregas: d.entregas }));

    if (diasSeleccionados.length === 0) {
      dialogAlert({
        title: 'Sin días seleccionados',
        message: 'Marque al menos un día para importar.',
        type: 'warning',
      });
      return;
    }

    const totalReg = diasSeleccionados.reduce((acc, d) => acc + d.entregas.length, 0);
    const totalM3 = benDias
      .filter((d) => benSelectedFechas.has(d.fecha))
      .reduce((acc, d) => acc + d.totalExcelM3, 0);

    const faltantesAviso =
      benFaltantes.length > 0
        ? benCrearFaltantes
          ? `\n\n⚠️ Se crearán automáticamente ${benFaltantes.length} beneficiario(s) nuevo(s) que no existían en el padrón.`
          : `\n\n⚠️ Se omitirán las entregas de ${benFaltantes.length} beneficiario(s) no encontrados en el padrón.`
        : '';

    const replaceAviso = benReemplazarHistorico
      ? '\n• Se reemplazará cualquier regularización previa (IMP-HIST) de esos mismos días (las entregas reales de campo NO se tocan).'
      : '';

    const ok = await dialogConfirm({
      title: 'Confirmar Importación por Beneficiario',
      message: `Se importarán ${totalReg} entregas diarias en ${diasSeleccionados.length} día(s) (+${totalM3.toFixed(2)} m³) con horarios escalonados entre 9:00 AM y 5:00 PM.${replaceAviso}${faltantesAviso}\n\nPodrás revertir este lote o cualquier día desde "Revertir Importaciones".`,
      confirmText: 'Sí, Importar por Día',
      type: 'info',
    });
    if (!ok) return;

    try {
      setBenApplying(true);
      const res = await api.post('/entregas/regularizar/aplicar-formato', {
        diasSeleccionados,
        crearFaltantes: benCrearFaltantes,
        reemplazarHistorico: benReemplazarHistorico,
        conciliarExistentes: benConciliarExistentes,
      });

      const creados: Array<{ nombre: string; dni: string; sector: string }> =
        res.data?.beneficiariosCreados || [];
      const listaCreados =
        creados.length > 0
          ? `\n\nBeneficiarios creados en padrón (${creados.length}):\n` +
            creados
              .slice(0, 12)
              .map((c) => `• ${c.nombre} (DNI: ${c.dni || 'S/D'} • ${c.sector})`)
              .join('\n') +
            (creados.length > 12 ? `\n... y ${creados.length - 12} más.` : '')
          : '';

      await dialogAlert({
        title: 'Importación Completada',
        message: (res.data?.message || '✅ Entregas por beneficiario importadas correctamente.') + listaCreados,
        type: 'success',
      });
      await fetchLotes();
      onCompleted();
      setTab('revertir');
    } catch (err: any) {
      dialogAlert({
        title: 'Error al importar',
        message: err.response?.data?.message || 'No se pudo aplicar la importación por beneficiario.',
        type: 'danger',
      });
    } finally {
      setBenApplying(false);
    }
  };

  const benSelectedM3 = benDias
    .filter((d) => benSelectedFechas.has(d.fecha))
    .reduce((acc, d) => acc + d.totalExcelM3, 0);
  const benSelectedRegCount = benDias
    .filter((d) => benSelectedFechas.has(d.fecha))
    .reduce((acc, d) => acc + d.totalBeneficiarios, 0);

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
        <div style={{ display: 'flex', gap: 6, padding: '12px 20px 0', borderBottom: '1px solid #e2e8f0', background: '#f8fafc', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => setTab('beneficiarios')}
            style={{
              padding: '8px 14px',
              border: 'none',
              borderBottom: tab === 'beneficiarios' ? '3px solid #059669' : '3px solid transparent',
              background: 'transparent',
              fontWeight: 800,
              fontSize: 12.5,
              color: tab === 'beneficiarios' ? '#059669' : '#64748b',
              cursor: 'pointer',
            }}
          >
            📋 Por Beneficiario (Anexo 2 / Quincenal)
          </button>
          <button
            type="button"
            onClick={() => setTab('importar')}
            style={{
              padding: '8px 14px',
              border: 'none',
              borderBottom: tab === 'importar' ? '3px solid #0284c7' : '3px solid transparent',
              background: 'transparent',
              fontWeight: 800,
              fontSize: 12.5,
              color: tab === 'importar' ? '#0284c7' : '#64748b',
              cursor: 'pointer',
            }}
          >
            📊 Por Sector (Facturación)
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('revertir');
              fetchLotes();
            }}
            style={{
              padding: '8px 14px',
              border: 'none',
              borderBottom: tab === 'revertir' ? '3px solid #dc2626' : '3px solid transparent',
              background: 'transparent',
              fontWeight: 800,
              fontSize: 12.5,
              color: tab === 'revertir' ? '#dc2626' : '#64748b',
              cursor: 'pointer',
            }}
          >
            ↩️ Revertir Importaciones ({lotes.length})
          </button>
        </div>

        {/* Body */}
        <div style={{ padding: 18, overflowY: 'auto', flex: 1 }}>
          {tab === 'beneficiarios' ? (
            <div>
              <input
                ref={benFileInputRef}
                type="file"
                accept=".xlsx,.xls"
                style={{ display: 'none' }}
                onChange={handleUploadBeneficiarioFile}
              />

              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 10,
                  background: '#ecfdf5',
                  border: '1px dashed #10b981',
                  borderRadius: 12,
                  padding: '12px 16px',
                  marginBottom: 14,
                }}
              >
                <div>
                  <strong style={{ fontSize: 13, color: '#065f46', display: 'block' }}>
                    {benFileName
                      ? `📄 Archivo cargado: ${benFileName}`
                      : '1. Sube tu formato Excel de entrega por beneficiario (Anexo 2 o Quincenal)'}
                  </strong>
                  <span style={{ fontSize: 11.5, color: '#047857' }}>
                    Divide automáticamente las columnas de 2 días (01-02, 03-04...) en entregas diarias individuales y te avisa si falta algún beneficiario en el padrón.
                  </span>
                </div>
                <button
                  type="button"
                  disabled={benLoading}
                  onClick={() => benFileInputRef.current?.click()}
                  style={{
                    background: '#059669',
                    color: '#ffffff',
                    border: 'none',
                    borderRadius: 8,
                    padding: '8px 16px',
                    fontSize: 12.5,
                    fontWeight: 700,
                    cursor: benLoading ? 'wait' : 'pointer',
                  }}
                >
                  {benLoading ? '⏳ Analizando...' : '📂 Seleccionar Formato Excel'}
                </button>
              </div>

              {benDias.length > 0 && (
                <>
                  {/* Selector de Periodo (Mes / Año / Días) */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: 10,
                      background: '#f8fafc',
                      border: '1px solid #e2e8f0',
                      borderRadius: 10,
                      padding: '10px 14px',
                      marginBottom: 12,
                      fontSize: 12,
                    }}
                  >
                    <span style={{ fontWeight: 800, color: '#0f172a' }}>
                      📅 Periodo ({benFormato === 'ANEXO_2' ? 'Anexo 2 — Día único' : benFormato === 'VOL_RANGO_DIAS' ? 'Rango de días' : 'Quincenal por pares'}):
                    </span>
                    <select
                      value={benMes}
                      onChange={(e) => setBenMes(Number(e.target.value))}
                      style={{ padding: '4px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontWeight: 700, fontSize: 12 }}
                    >
                      {MESES_NOMBRE.map((m, i) => (
                        <option key={m} value={i + 1}>{m}</option>
                      ))}
                    </select>
                    <input
                      type="number"
                      value={benAnio}
                      min={2020}
                      max={2035}
                      onChange={(e) => setBenAnio(Number(e.target.value) || 2026)}
                      style={{ width: 70, padding: '4px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontWeight: 700, fontSize: 12 }}
                    />
                    {benFormato === 'ANEXO_2' && (
                      <label style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        Día:
                        <input
                          type="number"
                          value={benDiaUnico}
                          min={1}
                          max={31}
                          onChange={(e) => setBenDiaUnico(Number(e.target.value) || 1)}
                          style={{ width: 52, padding: '4px 6px', borderRadius: 6, border: '1px solid #cbd5e1', fontWeight: 700, fontSize: 12 }}
                        />
                      </label>
                    )}
                    {benFormato === 'VOL_RANGO_DIAS' && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        <span>Del día</span>
                        <input
                          type="number"
                          value={benDiaInicio}
                          min={1}
                          max={31}
                          onChange={(e) => setBenDiaInicio(Number(e.target.value) || 1)}
                          style={{ width: 48, padding: '4px 6px', borderRadius: 6, border: '1px solid #cbd5e1', fontWeight: 700, fontSize: 12 }}
                        />
                        <span>al</span>
                        <input
                          type="number"
                          value={benDiaFin}
                          min={1}
                          max={31}
                          onChange={(e) => setBenDiaFin(Number(e.target.value) || 14)}
                          style={{ width: 48, padding: '4px 6px', borderRadius: 6, border: '1px solid #cbd5e1', fontWeight: 700, fontSize: 12 }}
                        />
                      </div>
                    )}
                    {benFile && (
                      <button
                        type="button"
                        disabled={benLoading}
                        onClick={() =>
                          runBeneficiarioPreview(benFile, {
                            anio: benAnio,
                            mes: benMes,
                            diaUnico: benFormato === 'ANEXO_2' ? benDiaUnico : undefined,
                            diaInicio: benFormato === 'VOL_RANGO_DIAS' ? benDiaInicio : undefined,
                            diaFin: benFormato === 'VOL_RANGO_DIAS' ? benDiaFin : undefined,
                          })
                        }
                        style={{
                          padding: '5px 10px',
                          borderRadius: 6,
                          border: '1px solid #0284c7',
                          background: '#e0f2fe',
                          color: '#0369a1',
                          fontWeight: 700,
                          fontSize: 11.5,
                          cursor: 'pointer',
                        }}
                      >
                        🔄 Aplicar fecha
                      </button>
                    )}
                  </div>

                  {/* KPIs rápidos del archivo */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 8, marginBottom: 12 }}>
                    <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 10, padding: '8px 12px' }}>
                      <div style={{ fontSize: 11, color: '#64748b', fontWeight: 700 }}>Volumen en Excel</div>
                      <div style={{ fontSize: 16, fontWeight: 900, color: '#0284c7' }}>{benTotalArchivoM3.toFixed(2)} m³</div>
                    </div>
                    <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 10, padding: '8px 12px' }}>
                      <div style={{ fontSize: 11, color: '#64748b', fontWeight: 700 }}>Días Detectados</div>
                      <div style={{ fontSize: 16, fontWeight: 900, color: '#0f172a' }}>{benDias.length} días</div>
                    </div>
                    <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 10, padding: '8px 12px' }}>
                      <div style={{ fontSize: 11, color: '#166534', fontWeight: 700 }}>Encontrados en Padrón</div>
                      <div style={{ fontSize: 16, fontWeight: 900, color: '#15803d' }}>{benEncontradosCount} familias</div>
                    </div>
                    <div
                      style={{
                        background: benFaltantes.length > 0 ? '#fffbeb' : '#f8fafc',
                        border: `1px solid ${benFaltantes.length > 0 ? '#fde68a' : '#e2e8f0'}`,
                        borderRadius: 10,
                        padding: '8px 12px',
                      }}
                    >
                      <div style={{ fontSize: 11, color: benFaltantes.length > 0 ? '#92400e' : '#64748b', fontWeight: 700 }}>
                        No Encontrados en Padrón
                      </div>
                      <div style={{ fontSize: 16, fontWeight: 900, color: benFaltantes.length > 0 ? '#d97706' : '#0f172a' }}>
                        {benFaltantes.length} familias
                      </div>
                    </div>
                  </div>

                  {/* Aviso explícito de Beneficiarios Faltantes */}
                  {benFaltantes.length > 0 && (
                    <div
                      style={{
                        background: '#fffbeb',
                        border: '1px solid #f59e0b',
                        borderRadius: 10,
                        padding: 12,
                        marginBottom: 12,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
                        <strong style={{ fontSize: 12.5, color: '#92400e' }}>
                          ⚠️ {benFaltantes.length} beneficiario(s) del Excel no aparecen en el padrón actual:
                        </strong>
                        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700, color: '#78350f', cursor: 'pointer' }}>
                          <input
                            type="checkbox"
                            checked={benCrearFaltantes}
                            onChange={(e) => setBenCrearFaltantes(e.target.checked)}
                          />
                          Crear e importar automáticamente estos beneficiarios
                        </label>
                      </div>
                      <div style={{ maxHeight: 135, overflowY: 'auto', background: '#ffffff', borderRadius: 8, border: '1px solid #fde68a' }}>
                        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11.5 }}>
                          <thead>
                            <tr style={{ background: '#fef3c7', color: '#78350f', position: 'sticky', top: 0 }}>
                              <th style={{ padding: '5px 8px', textAlign: 'left' }}>Jefe de Familia</th>
                              <th style={{ padding: '5px 8px', textAlign: 'left' }}>DNI</th>
                              <th style={{ padding: '5px 8px', textAlign: 'left' }}>Sector</th>
                              <th style={{ padding: '5px 8px', textAlign: 'center' }}>Hab.</th>
                              <th style={{ padding: '5px 8px', textAlign: 'right' }}>Volumen</th>
                            </tr>
                          </thead>
                          <tbody>
                            {benFaltantes.map((f) => (
                              <tr key={f.key} style={{ borderBottom: '1px solid #fef3c7' }}>
                                <td style={{ padding: '5px 8px', fontWeight: 700, color: '#0f172a' }}>{f.nombre}</td>
                                <td style={{ padding: '5px 8px', color: '#475569' }}>{f.dni || '(Sin DNI)'}</td>
                                <td style={{ padding: '5px 8px', color: '#475569' }}>{f.sector}</td>
                                <td style={{ padding: '5px 8px', textAlign: 'center' }}>{f.habitantes}</td>
                                <td style={{ padding: '5px 8px', textAlign: 'right', fontWeight: 700, color: '#b45309' }}>
                                  {f.totalLitros.toLocaleString()} L ({f.totalEntregas}d)
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {/* Opciones de seguridad y selección */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700, color: '#065f46', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={benConciliarExistentes}
                          onChange={(e) => setBenConciliarExistentes(e.target.checked)}
                        />
                        📸 Conciliar entregas existentes (actualiza solo el volumen y conserva intactas las fotos)
                      </label>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700, color: '#334155', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={benReemplazarHistorico}
                          onChange={(e) => setBenReemplazarHistorico(e.target.checked)}
                        />
                        Reemplazar importaciones anteriores sin foto (IMP-HIST) de los días marcados
                      </label>
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        onClick={() => setBenSelectedFechas(new Set(benDias.filter((d) => !d.yaTieneEntregasReales).map((d) => d.fecha)))}
                        style={{ padding: '5px 10px', borderRadius: 8, border: '1px solid #a7f3d0', background: '#ecfdf5', color: '#047857', fontSize: 11.5, fontWeight: 700, cursor: 'pointer' }}
                      >
                        ✓ Sin entregas reales
                      </button>
                      <button
                        type="button"
                        onClick={() => setBenSelectedFechas(new Set(benDias.map((d) => d.fecha)))}
                        style={{ padding: '5px 10px', borderRadius: 8, border: '1px solid #bae6fd', background: '#f0f9ff', color: '#0369a1', fontSize: 11.5, fontWeight: 700, cursor: 'pointer' }}
                      >
                        Todos ({benDias.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setBenSelectedFechas(new Set())}
                        style={{ padding: '5px 10px', borderRadius: 8, border: '1px solid #e2e8f0', background: '#f8fafc', color: '#475569', fontSize: 11.5, fontWeight: 700, cursor: 'pointer' }}
                      >
                        Ninguno
                      </button>
                    </div>
                  </div>

                  {/* Tabla Día por Día */}
                  <div style={{ border: '1px solid #e2e8f0', borderRadius: 10, maxHeight: 270, overflowY: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                      <thead>
                        <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', position: 'sticky', top: 0 }}>
                          <th style={{ padding: '8px 10px', width: 34, textAlign: 'center' }}>Sí</th>
                          <th style={{ padding: '8px 10px', textAlign: 'left' }}>Fecha</th>
                          <th style={{ padding: '8px 10px', textAlign: 'center' }}>Familias</th>
                          <th style={{ padding: '8px 10px', textAlign: 'left' }}>Sectores</th>
                          <th style={{ padding: '8px 10px', textAlign: 'right' }}>Excel (m³)</th>
                          <th style={{ padding: '8px 10px', textAlign: 'right' }}>En Sistema</th>
                        </tr>
                      </thead>
                      <tbody>
                        {benDias.map((d) => {
                          const checked = benSelectedFechas.has(d.fecha);
                          return (
                            <tr
                              key={d.fecha}
                              onClick={() => toggleBenFecha(d.fecha)}
                              style={{
                                borderBottom: '1px solid #f1f5f9',
                                background: checked ? '#f0fdf4' : d.yaTieneEntregasReales ? '#fffbeb' : '#ffffff',
                                cursor: 'pointer',
                              }}
                            >
                              <td style={{ padding: '7px 10px', textAlign: 'center' }}>
                                <input type="checkbox" checked={checked} onChange={() => {}} style={{ cursor: 'pointer' }} />
                              </td>
                              <td style={{ padding: '7px 10px', fontWeight: 800, whiteSpace: 'nowrap' }}>{d.fecha}</td>
                              <td style={{ padding: '7px 10px', textAlign: 'center', fontWeight: 700 }}>
                                {d.totalBeneficiarios}
                                {d.faltantesEnDia > 0 && (
                                  <span style={{ marginLeft: 4, fontSize: 10.5, color: '#d97706' }}>
                                    (+{d.faltantesEnDia} nvo)
                                  </span>
                                )}
                              </td>
                              <td style={{ padding: '7px 10px', color: '#475569', fontSize: 11 }}>
                                {d.sectoresResumen.map((s) => `${s.sector} (${s.m3})`).join(' • ')}
                              </td>
                              <td style={{ padding: '7px 10px', textAlign: 'right', fontWeight: 800, color: '#059669', whiteSpace: 'nowrap' }}>
                                +{d.totalExcelM3.toFixed(2)} m³
                              </td>
                              <td style={{ padding: '7px 10px', textAlign: 'right', whiteSpace: 'nowrap', fontSize: 11 }}>
                                {d.yaRegistradoRealM3 > 0.01 ? (
                                  <span style={{ background: '#fef3c7', color: '#92400e', padding: '2px 7px', borderRadius: 999, fontWeight: 700 }}>
                                    Real: {d.yaRegistradoRealM3} m³
                                  </span>
                                ) : d.yaRegistradoImportadoM3 > 0.01 ? (
                                  <span style={{ background: '#e0f2fe', color: '#0369a1', padding: '2px 7px', borderRadius: 999, fontWeight: 700 }}>
                                    Imp.: {d.yaRegistradoImportadoM3} m³
                                  </span>
                                ) : (
                                  <span style={{ color: '#94a3b8' }}>0 m³</span>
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
          ) : tab === 'importar' ? (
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
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        disabled={applying}
                        onClick={handleCuadrarMatrizOficial}
                        style={{
                          background: '#059669',
                          color: '#ffffff',
                          border: 'none',
                          borderRadius: 8,
                          padding: '6px 12px',
                          fontSize: 12,
                          fontWeight: 800,
                          cursor: applying ? 'wait' : 'pointer',
                        }}
                      >
                        {applying ? '⏳ Cuadrando...' : '⚖️ Cuadrar Ago–16 Dic (2,405.70 m³)'}
                      </button>
                      <button
                        type="button"
                        disabled={applying}
                        onClick={handleRecalcularPorHabitantes}
                        style={{
                          background: '#7c3aed',
                          color: '#ffffff',
                          border: 'none',
                          borderRadius: 8,
                          padding: '6px 12px',
                          fontSize: 12,
                          fontWeight: 800,
                          cursor: applying ? 'wait' : 'pointer',
                        }}
                      >
                        👥 Ajustar 50 L/hab
                      </button>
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
        {tab === 'beneficiarios' && (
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
              Seleccionados: <strong>{benSelectedFechas.size} días</strong> ({benSelectedRegCount} entregas •{' '}
              <strong style={{ color: '#059669' }}>+{benSelectedM3.toFixed(2)} m³</strong>)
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
                disabled={benApplying || benSelectedFechas.size === 0}
                onClick={handleApplyBeneficiarios}
                style={{
                  padding: '8px 18px',
                  borderRadius: 8,
                  border: 'none',
                  background: benSelectedFechas.size === 0 ? '#94a3b8' : '#059669',
                  color: '#fff',
                  fontWeight: 800,
                  cursor: benApplying || benSelectedFechas.size === 0 ? 'not-allowed' : 'pointer',
                }}
              >
                {benApplying ? '⏳ Importando...' : '✅ Importar por Beneficiario'}
              </button>
            </div>
          </div>
        )}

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
