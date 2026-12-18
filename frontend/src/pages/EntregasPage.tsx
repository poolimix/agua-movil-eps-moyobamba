import { useState, useEffect, useRef } from 'react';
import Layout from '../components/Layout';
import Pagination from '../components/Pagination';
import api, { API_BASE_URL } from '../config/api';
import { dialogConfirm, dialogAlert } from '../context/DialogContext';
import { imprimirValeSectorUnico } from '../utils/printVouchers';
import RegularizarHistoricoModal from '../components/entregas/RegularizarHistoricoModal';
import './Modules.css';

interface Entrega {
  id: number;
  local_id?: string;
  lote_deposito_id?: string | null;
  beneficiario_id: number;
  programacion_id: number;
  nombres_apellidos: string;
  dni: string;
  direccion: string;
  sector: string;
  zona: string;
  cisterna_placa?: string;
  cuota_programada?: number | string | null;
  litros_entregados: number | string;
  saldo_pendiente?: number | string | null;
  estado_entrega?: string | null;
  observaciones_entrega?: string | null;
  firma_base64?: string | null;
  tiene_firma?: boolean;
  foto_url?: string | null;
  latitud: number | string | null;
  longitud: number | string | null;
  precision_gps?: number | string | null;
  altitud?: number | string | null;
  fecha_captura?: string;
  fecha_asignada?: string | null;
  fecha_hora: string;
}

const toLocalIsoDate = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const getEntregaFechaIso = (e: { fecha_asignada?: string | null; fecha_captura?: string; fecha_hora?: string }) =>
  String(e.fecha_asignada || e.fecha_captura || e.fecha_hora || '').slice(0, 10);

const isHistoricalRegularizacion = (e: { lote_deposito_id?: string | null; local_id?: string }) =>
  String(e.lote_deposito_id || '').startsWith('IMP-HIST-') || String(e.local_id || '').startsWith('imp-hist-');

export default function EntregasPage() {
  const [entregas, setEntregas] = useState<Entrega[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedSignature, setSelectedSignature] = useState<string | null>(null);
  const [selectedPhoto, setSelectedPhoto] = useState<{ url: string | null; entrega: Entrega; cacheBust?: number } | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [estamparMembrete, setEstamparMembrete] = useState(true);
  const [targetEntregaForUpload, setTargetEntregaForUpload] = useState<Entrega | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Estado para Entrega en Depósito Único por Sector
  const [depositoModalOpen, setDepositoModalOpen] = useState(false);
  const [cierreModalOpen, setCierreModalOpen] = useState(false);
  const [regularizarModalOpen, setRegularizarModalOpen] = useState(false);
  const [beneficiariosList, setBeneficiariosList] = useState<any[]>([]);
  const [programacionesList, setProgramacionesList] = useState<any[]>([]);
  const [sectorDeposito, setSectorDeposito] = useState('');
  const [programacionIdDeposito, setProgramacionIdDeposito] = useState<string>('');
  const [litrosTotalesDeposito, setLitrosTotalesDeposito] = useState('19000');
  const [fechaDeposito, setFechaDeposito] = useState(() => toLocalIsoDate(new Date()));
  const [observacionesDeposito, setObservacionesDeposito] = useState('');
  const [selectedBenefIdsDeposito, setSelectedBenefIdsDeposito] = useState<number[]>([]);
  const [searchBenefDeposito, setSearchBenefDeposito] = useState('');
  const [fotoDepositoFile, setFotoDepositoFile] = useState<File | null>(null);
  const [savingDeposito, setSavingDeposito] = useState(false);

  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(5);

  useEffect(() => {
    fetchEntregas();
  }, []);

  const fetchEntregas = async () => {
    try {
      setLoading(true);
      const res = await api.get('/entregas');
      const rawRows: any[] = Array.isArray(res.data) ? res.data : res.data?.data || [];

      const validRows = rawRows
        .filter((r) => !(!r.beneficiario_id && String(r.local_id || '').startsWith('gen-')))
        .map((r) => {
          // Inferir lote_deposito_id desde local_id (ej. dep-sec-<benId>-<batchStamp>-<i>) si la columna aún no venía poblada
          let inferredLote = r.lote_deposito_id;
          if (!inferredLote && typeof r.local_id === 'string' && r.local_id.startsWith('dep-sec-')) {
            const parts = r.local_id.split('-');
            if (parts.length >= 4) {
              inferredLote = `LOTE-${parts[3]}`;
            }
          }
          return {
            ...r,
            lote_deposito_id: inferredLote || null,
          };
        });

      setEntregas(validRows);
    } catch (error) {
      console.error('Error fetching entregas:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteEntrega = async (id: number) => {
    const ok = await dialogConfirm({
      title: '¿Eliminar entrega?',
      message: '¿Estás seguro de eliminar este registro de entrega? Esta acción no se puede deshacer.',
      type: 'danger',
      confirmText: 'Sí, eliminar',
      cancelText: 'Cancelar',
    });
    if (!ok) return;

    try {
      await api.delete(`/entregas/${id}`);
      fetchEntregas();
    } catch (error: any) {
      await dialogAlert({
        title: 'Error al eliminar',
        message: 'No se pudo eliminar el registro de entrega.',
        type: 'danger',
      });
    }
  };

  const [dragOverEntregaId, setDragOverEntregaId] = useState<number | null>(null);
  const [modalDragActive, setModalDragActive] = useState(false);
  const [depositoDragActive, setDepositoDragActive] = useState(false);

  // Modal: Subir 1 foto para todo un Sector en una Fecha específica (Día/Mes/Año)
  const [fotoSectorModalOpen, setFotoSectorModalOpen] = useState(false);
  const [fotoSectorNombre, setFotoSectorNombre] = useState('SOL DE INDAÑE');
  const [fotoSectorFecha, setFotoSectorFecha] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
  const [fotoSectorFile, setFotoSectorFile] = useState<File | null>(null);
  const [fotoSectorPreviewUrl, setFotoSectorPreviewUrl] = useState<string | null>(null);
  const [fotoSectorSoloSinFoto, setFotoSectorSoloSinFoto] = useState(false);
  const [fotoSectorDragActive, setFotoSectorDragActive] = useState(false);
  const [uploadingFotoSector, setUploadingFotoSector] = useState(false);
  const fotoSectorInputRef = useRef<HTMLInputElement>(null);

  const selectFotoSectorFile = (file: File | null) => {
    if (fotoSectorPreviewUrl) {
      URL.revokeObjectURL(fotoSectorPreviewUrl);
    }
    if (file && file.type.startsWith('image/')) {
      setFotoSectorFile(file);
      setFotoSectorPreviewUrl(URL.createObjectURL(file));
    } else {
      setFotoSectorFile(null);
      setFotoSectorPreviewUrl(null);
    }
  };

  const handleSubmitFotoSectorDia = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fotoSectorNombre || !fotoSectorFecha || !fotoSectorFile) {
      await dialogAlert({
        title: 'Datos incompletos',
        message: 'Selecciona el sector, la fecha (día/mes/año) y pega o arrastra una imagen.',
        type: 'warning',
      });
      return;
    }

    try {
      setUploadingFotoSector(true);
      const fd = new FormData();
      fd.append('foto', fotoSectorFile);
      fd.append('sector', fotoSectorNombre);
      fd.append('fecha', fotoSectorFecha);
      fd.append('estampar_membrete', String(estamparMembrete));
      fd.append('solo_sin_foto', String(fotoSectorSoloSinFoto));

      const res = await api.post('/entregas/foto-sector-dia', fd);
      await fetchEntregas();
      setFotoSectorModalOpen(false);
      selectFotoSectorFile(null);
      await dialogAlert({
        title: 'Fotografía Aplicada al Sector',
        message: res.data?.message || '✅ Fotografía aplicada a todas las entregas del sector en esa fecha.',
        type: 'success',
      });
    } catch (err: any) {
      await dialogAlert({
        title: 'No se pudo aplicar la foto',
        message: err.response?.data?.message || 'Error al subir la fotografía para el sector.',
        type: 'danger',
      });
    } finally {
      setUploadingFotoSector(false);
    }
  };

  const triggerPhotoSelector = (entrega: Entrega) => {
    setTargetEntregaForUpload(entrega);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  };

  const uploadPhotoForEntrega = async (file: File, entregaTarget: Entrega) => {
    if (!file || !entregaTarget) return;
    if (!file.type.startsWith('image/')) {
      await dialogAlert({
        title: 'Archivo no válido',
        message: 'Solo se permiten archivos de imagen (JPG, PNG, WEBP).',
        type: 'warning',
      });
      return;
    }

    try {
      setUploadingPhoto(true);
      setSelectedPhoto((prev) => prev || { url: entregaTarget.foto_url ? `${API_BASE_URL}${entregaTarget.foto_url}` : null, entrega: entregaTarget, cacheBust: Date.now() });
      const formData = new FormData();
      const safeFile = file.name
        ? file
        : new File([file], `evidencia-${entregaTarget.id}-${Date.now()}.png`, { type: file.type || 'image/png' });
      formData.append('foto', safeFile);
      formData.append('localId', entregaTarget.local_id || `web-${entregaTarget.id}`);
      formData.append('estampar_membrete', String(estamparMembrete));

      let newFotoUrl = '';
      let updatedEntregaId = entregaTarget.id;

      try {
        const res = await api.post(`/entregas/${entregaTarget.id}/foto`, formData);
        newFotoUrl = res.data.foto_url;
      } catch (primaryErr: any) {
        if (primaryErr.response?.status === 404) {
          // Fallback automático vía /sync/upload-delivery si el backend remoto aún no recargó /:id/foto
          const fallbackFd = new FormData();
          fallbackFd.append('foto', safeFile);
          fallbackFd.append('localId', `web-foto-${entregaTarget.id}-${Date.now()}`);
          if ((entregaTarget as any).beneficiario_id) {
            fallbackFd.append('beneficiarioId', String((entregaTarget as any).beneficiario_id));
          }
          if ((entregaTarget as any).programacion_id) {
            fallbackFd.append('programacionId', String((entregaTarget as any).programacion_id));
          }
          if ((entregaTarget as any).cisterna_id) {
            fallbackFd.append('cisternaId', String((entregaTarget as any).cisterna_id));
          }
          fallbackFd.append('litrosEntregados', String(entregaTarget.litros_entregados || 0));
          fallbackFd.append('cuotaProgramada', String(entregaTarget.cuota_programada || entregaTarget.litros_entregados || 0));
          fallbackFd.append('saldoPendiente', String(entregaTarget.saldo_pendiente || 0));
          fallbackFd.append('estadoEntrega', String(entregaTarget.estado_entrega || 'COMPLETA'));
          if (entregaTarget.observaciones_entrega) {
            fallbackFd.append('observacionesEntrega', entregaTarget.observaciones_entrega);
          }
          if (entregaTarget.firma_base64) {
            fallbackFd.append('firmaBase64', entregaTarget.firma_base64);
          }
          if (entregaTarget.latitud) fallbackFd.append('latitud', String(entregaTarget.latitud));
          if (entregaTarget.longitud) fallbackFd.append('longitud', String(entregaTarget.longitud));
          if (entregaTarget.precision_gps) fallbackFd.append('precisionGps', String(entregaTarget.precision_gps));
          if (entregaTarget.fecha_captura || entregaTarget.fecha_hora) {
            fallbackFd.append('fechaCaptura', entregaTarget.fecha_captura || entregaTarget.fecha_hora);
          }

          const syncRes = await api.post('/sync/upload-delivery', fallbackFd);
          newFotoUrl = syncRes.data?.entrega?.foto_url || '';
          if (syncRes.data?.entrega?.id) {
            updatedEntregaId = syncRes.data.entrega.id;
            await api.delete(`/entregas/${entregaTarget.id}`).catch(() => {});
          }
        } else {
          throw primaryErr;
        }
      }

      const nowBust = Date.now();
      await fetchEntregas();

      setSelectedPhoto({
        url: `${API_BASE_URL}${newFotoUrl}`,
        entrega: { ...entregaTarget, id: updatedEntregaId, foto_url: newFotoUrl },
        cacheBust: nowBust,
      });

      await dialogAlert({
        title: 'Fotografía actualizada',
        message: '✅ La fotografía de evidencia se guardó correctamente.',
        type: 'success',
      });
    } catch (error: any) {
      await dialogAlert({
        title: 'Error al subir fotografía',
        message: error.response?.data?.message || 'No se pudo subir la imagen seleccionada.',
        type: 'danger',
      });
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handlePhotoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const entregaTarget = targetEntregaForUpload || selectedPhoto?.entrega;
    if (!file || !entregaTarget) return;
    await uploadPhotoForEntrega(file, entregaTarget);
  };

  // Soporte global de Pegar Imagen (Ctrl + V) cuando está abierto el modal de Foto, Depósito Único o Foto por Sector
  useEffect(() => {
    if (!selectedPhoto && !depositoModalOpen && !fotoSectorModalOpen) return;
    const handlePaste = (ev: ClipboardEvent) => {
      const items = ev.clipboardData?.items;
      if (!items) return;
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.type && item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (!blob) continue;
          ev.preventDefault();
          const pastedFile = new File([blob], `pegado-${Date.now()}.png`, { type: blob.type || 'image/png' });
          if (fotoSectorModalOpen && !uploadingFotoSector) {
            selectFotoSectorFile(pastedFile);
          } else if (selectedPhoto?.entrega && !uploadingPhoto) {
            uploadPhotoForEntrega(pastedFile, selectedPhoto.entrega);
          } else if (depositoModalOpen) {
            setFotoDepositoFile(pastedFile);
          }
          break;
        }
      }
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [selectedPhoto, depositoModalOpen, fotoSectorModalOpen, uploadingPhoto, uploadingFotoSector, estamparMembrete]);

  const [selectedFecha, setSelectedFecha] = useState('');

  const getRangoSemanaIso = (fechaBaseStr: string) => {
    const base = fechaBaseStr ? new Date(`${fechaBaseStr.slice(0, 10)}T12:00:00`) : new Date();
    const day = base.getDay(); // 0 Dom, 1 Lun ... 6 Sab
    const diffToMonday = (day + 6) % 7;
    const monday = new Date(base);
    monday.setDate(base.getDate() - diffToMonday);
    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);
    const dayNames = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
    const diasSemana = Array.from({ length: 7 }, (_, i) => {
      const dt = new Date(monday);
      dt.setDate(monday.getDate() + i);
      return {
        iso: toLocalIsoDate(dt),
        label: `${dayNames[i]} ${String(dt.getDate()).padStart(2, '0')}`,
      };
    });
    return {
      lunesIso: toLocalIsoDate(monday),
      domingoIso: toLocalIsoDate(sunday),
      diasSemana,
      etiquetaSemana: `${monday.toLocaleDateString('es-PE', { day: '2-digit', month: 'short' })} al ${sunday.toLocaleDateString('es-PE', { day: '2-digit', month: 'short' })}`,
    };
  };

  const calcularEstimadoSemanalParaIds = (
    benefsSource: any[],
    idsMarcados: number[],
    fechaBaseStr: string
  ) => {
    const { lunesIso, domingoIso } = getRangoSemanaIso(fechaBaseStr);
    const marcadosSet = new Set(idsMarcados.map(Number));
    let cuotaSemanalTotal = 0;
    let cuotaDiariaTotal = 0;
    let habitantesTotal = 0;

    for (const b of benefsSource) {
      if (marcadosSet.has(Number(b.id))) {
        const miembros = Number(b.num_miembros || 1);
        habitantesTotal += miembros;
        cuotaSemanalTotal += Number(b.dotacion_semanal_litros || b.litros_sugeridos || miembros * 350);
        cuotaDiariaTotal += Number(b.dotacion_diaria_litros || miembros * 50);
      }
    }

    let entregadoSemanaActual = 0;
    for (const e of entregas) {
      if (isHistoricalRegularizacion(e)) continue;
      if (marcadosSet.has(Number(e.beneficiario_id))) {
        const fStr = getEntregaFechaIso(e);
        if (fStr >= lunesIso && fStr <= domingoIso) {
          entregadoSemanaActual += Number(e.litros_entregados || 0);
        }
      }
    }

    const restanteAntesDeHoy = Math.max(0, Math.round((cuotaSemanalTotal - entregadoSemanaActual) * 100) / 100);
    return {
      cuotaSemanalTotal,
      cuotaDiariaTotal,
      habitantesTotal,
      entregadoSemanaActual: Math.round(entregadoSemanaActual * 100) / 100,
      restanteAntesDeHoy,
    };
  };

  /**
   * Obtiene los IDs de los beneficiarios de un sector que aún tienen saldo semanal pendiente (> 0 litros).
   * Si todos completaron el 100% o la lista es nueva, devuelve todos para no bloquear la operación.
   */
  const obtenerBeneficiariosPendientesSector = (
    benefs: any[],
    sectorName: string,
    fechaBaseStr: string
  ) => {
    const { lunesIso, domingoIso } = getRangoSemanaIso(fechaBaseStr);
    const entregadoMap = new Map<number, number>();
    for (const e of entregas) {
      if (isHistoricalRegularizacion(e)) continue;
      const fStr = getEntregaFechaIso(e);
      if (fStr >= lunesIso && fStr <= domingoIso) {
        const bId = Number(e.beneficiario_id);
        entregadoMap.set(bId, (entregadoMap.get(bId) || 0) + Number(e.litros_entregados || 0));
      }
    }

    const benefsSector = benefs.filter(
      (b: any) => (b.sector || '').trim().toUpperCase() === String(sectorName || '').trim().toUpperCase()
    );

    // Filtrar quienes aún no han completado el 100% de su cuota semanal
    const pendientes = benefsSector.filter((b: any) => {
      const miembros = Number(b.num_miembros || 1);
      const cuotaSemanal = Number(b.dotacion_semanal_litros || b.litros_sugeridos || miembros * 350);
      const entregado = entregadoMap.get(Number(b.id)) || 0;
      return cuotaSemanal - entregado > 0.01;
    });

    // Si hay beneficiarios con saldo semanal pendiente, marcar solo esos; si todos están al 100%, marcar todos
    const idsSeleccionados = pendientes.length > 0
      ? pendientes.map((b: any) => Number(b.id))
      : benefsSector.map((b: any) => Number(b.id));

    return {
      idsSeleccionados,
      totalSector: benefsSector.length,
      totalPendientes: pendientes.length,
    };
  };

  const handleOpenDepositoModal = async (fechaOverride?: unknown, progIdOverride?: string) => {
    try {
      const fStr = typeof fechaOverride === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(fechaOverride) ? fechaOverride : undefined;
      const targetFecha = fStr || fechaDeposito;
      if (fStr) {
        setFechaDeposito(fStr);
      }

      const [benefRes, progRes] = await Promise.all([
        api.get('/beneficiarios?limit=5000'),
        api.get('/programaciones'),
      ]);
      const benefs = Array.isArray(benefRes.data) ? benefRes.data : benefRes.data?.data || [];
      const progs = Array.isArray(progRes.data) ? progRes.data : [];
      setBeneficiariosList(benefs);
      setProgramacionesList(progs);

      const sectoresUnicos = Array.from(
        new Set(benefs.map((b: any) => (b.sector || '').trim()).filter(Boolean))
      ) as string[];
      const initialSector = sectoresUnicos[0] || '';
      setSectorDeposito(initialSector);

      // Marcar inteligentemente solo los que tienen cuota semanal pendiente
      const { idsSeleccionados } = obtenerBeneficiariosPendientesSector(benefs, initialSector, targetFecha);
      setSelectedBenefIdsDeposito(idsSeleccionados);

      // VOLUMEN DIARIO POR DEFECTO: Calculado estrictamente por la cantidad de familiares elegidos (50 L/hab/día)
      const calc = calcularEstimadoSemanalParaIds(benefs, idsSeleccionados, targetFecha);
      const volumenDiarioPorDefecto = calc.cuotaDiariaTotal > 0 ? calc.cuotaDiariaTotal : 5000;
      setLitrosTotalesDeposito(String(volumenDiarioPorDefecto));

      if (progIdOverride) {
        setProgramacionIdDeposito(String(progIdOverride));
      } else if (progs.length > 0 && !programacionIdDeposito) {
        setProgramacionIdDeposito(String(progs[0].id));
      }
      setSearchBenefDeposito('');
      setFotoDepositoFile(null);
      setDepositoModalOpen(true);
    } catch (err) {
      await dialogAlert({
        title: 'Error al cargar padrón',
        message: 'No se pudo cargar la lista de beneficiarios y sectores.',
        type: 'danger',
      });
    }
  };

  // Auto-abrir modal de Depósito Único cuando se llega desde el Calendario de Programaciones (?abrirDeposito=1&fecha=...)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('abrirDeposito') === '1') {
      const fParam = params.get('fecha') || undefined;
      const pParam = params.get('progId') || undefined;
      window.history.replaceState({}, '', window.location.pathname);
      handleOpenDepositoModal(fParam, pParam);
    }
  }, []);

  const handleChangeFechaDepositoWeb = (nuevaFecha: string) => {
    if (!nuevaFecha) return;
    setFechaDeposito(nuevaFecha);
    const { idsSeleccionados } = obtenerBeneficiariosPendientesSector(beneficiariosList, sectorDeposito, nuevaFecha);
    setSelectedBenefIdsDeposito(idsSeleccionados);
    const calc = calcularEstimadoSemanalParaIds(beneficiariosList, idsSeleccionados, nuevaFecha);
    const sugDiario =
      calc.restanteAntesDeHoy > 0 && calc.cuotaDiariaTotal > 0
        ? Math.min(calc.cuotaDiariaTotal, calc.restanteAntesDeHoy)
        : calc.cuotaDiariaTotal > 0
        ? calc.cuotaDiariaTotal
        : calc.restanteAntesDeHoy;
    if (sugDiario > 0) setLitrosTotalesDeposito(String(sugDiario));
  };

  const handleChangeSectorDepositoWeb = (nuevoSector: string) => {
    setSectorDeposito(nuevoSector);
    const { idsSeleccionados } = obtenerBeneficiariosPendientesSector(beneficiariosList, nuevoSector, fechaDeposito);
    setSelectedBenefIdsDeposito(idsSeleccionados);

    // VOLUMEN DIARIO POR DEFECTO para el nuevo sector según los familiares elegidos
    const calc = calcularEstimadoSemanalParaIds(beneficiariosList, idsSeleccionados, fechaDeposito);
    const volumenDiarioPorDefecto = calc.cuotaDiariaTotal > 0 ? calc.cuotaDiariaTotal : 5000;
    setLitrosTotalesDeposito(String(volumenDiarioPorDefecto));
  };

  const handleToggleBenefDepositoWeb = (id: number) => {
    setSelectedBenefIdsDeposito((prev) => {
      const next = prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id];
      // Recalcular automáticamente el volumen diario según los familiares actualmente marcados
      const calc = calcularEstimadoSemanalParaIds(beneficiariosList, next, fechaDeposito);
      if (calc.cuotaDiariaTotal > 0) {
        setLitrosTotalesDeposito(String(calc.cuotaDiariaTotal));
      }
      return next;
    });
  };

  const handleSubmitDepositoSector = async (e: React.FormEvent) => {
    e.preventDefault();
    const litrosNum = Number(litrosTotalesDeposito);
    if (!sectorDeposito) {
      await dialogAlert({ title: 'Sector requerido', message: 'Selecciona el sector de entrega.', type: 'warning' });
      return;
    }
    if (!litrosNum || litrosNum <= 0) {
      await dialogAlert({ title: 'Volumen inválido', message: 'Ingresa la cantidad total de litros entregados en el depósito.', type: 'warning' });
      return;
    }
    if (selectedBenefIdsDeposito.length === 0) {
      await dialogAlert({ title: 'Sin beneficiarios', message: 'Debes mantener al menos un beneficiario marcado.', type: 'warning' });
      return;
    }

    const totalSector = beneficiariosList.filter(
      (b: any) => (b.sector || '').trim().toUpperCase() === sectorDeposito.toUpperCase()
    ).length;
    const excluidos = totalSector - selectedBenefIdsDeposito.length;
    const litrosPorBenef = Math.round((litrosNum / selectedBenefIdsDeposito.length) * 100) / 100;
    const calcSem = calcularEstimadoSemanalParaIds(beneficiariosList, selectedBenefIdsDeposito, fechaDeposito);
    const restanteSemDespues = Math.max(0, Math.round((calcSem.restanteAntesDeHoy - litrosNum) * 100) / 100);

    // Validación anti-duplicado local para mismo sector y misma fecha
    const entregasMismoDiaSector = entregas.filter((item) => {
      if (isHistoricalRegularizacion(item)) return false;
      const fStr = getEntregaFechaIso(item);
      const secMatch = (item.sector || '').trim().toUpperCase() === sectorDeposito.trim().toUpperCase();
      const isDep =
        Boolean(item.lote_deposito_id) ||
        String(item.local_id || '').startsWith('dep-') ||
        String(item.observaciones_entrega || '').toLowerCase().includes('depósito único');
      return fStr === fechaDeposito && secMatch && isDep;
    });

    if (entregasMismoDiaSector.length > 0) {
      const sumPrevDia = entregasMismoDiaSector.reduce((acc, it) => acc + Number(it.litros_entregados || 0), 0);
      const confirmDupLocal = await dialogConfirm({
        title: '⚠️ Entrega ya registrada en esta fecha para este sector',
        message: `Ya existe una entrega en depósito único registrada para el sector "${sectorDeposito}" en la fecha ${fechaDeposito} (${Math.round(sumPrevDia).toLocaleString('es-PE')} Lts entre ${entregasMismoDiaSector.length} beneficiarios).\n\n¿Se trata de un 2.º viaje de cisterna en el mismo día o deseas cancelar para evitar duplicados?`,
        type: 'warning',
        confirmText: 'Sí, es un 2.º viaje (Registrar)',
        cancelText: 'No, cancelar para no duplicar',
      });
      if (!confirmDupLocal) return;
    } else {
      const ok = await dialogConfirm({
        title: '¿Confirmar Entrega en Depósito Único por Sector?',
        message: `Sector: ${sectorDeposito}\nEstimado Semanal del Sector: ${calcSem.cuotaSemanalTotal.toLocaleString('es-PE')} Lts (${calcSem.habitantesTotal} hab. × 350 L/sem)\nEntregado previo en la semana: ${calcSem.entregadoSemanaActual.toLocaleString('es-PE')} Lts\nEntrega del Día (Depósito): ${litrosNum.toLocaleString('es-PE')} Lts (${(litrosNum / 1000).toFixed(2)} m³)\nRestante por Entregar en la Semana: ${restanteSemDespues.toLocaleString('es-PE')} Lts\nBeneficiarios marcados: ${selectedBenefIdsDeposito.length} de ${totalSector}${excluidos > 0 ? ` (${excluidos} desmarcados para otro depósito)` : ''}\nDivisión del día: ${litrosPorBenef} Lts por beneficiario.`,
        type: 'info',
        confirmText: 'Sí, Registrar Entrega del Día',
        cancelText: 'Cancelar',
      });
      if (!ok) return;
    }

    const registrarDepositoViaSyncFallback = async () => {
      const { lunesIso, domingoIso } = getRangoSemanaIso(fechaDeposito);
      const benefMap = new Map<number, any>();
      for (const b of beneficiariosList) {
        benefMap.set(Number(b.id), b);
      }
      const prevSemMap = new Map<number, number>();
      for (const item of entregas) {
        const fStr = (item.fecha_captura || item.fecha_hora || '').slice(0, 10);
        if (fStr >= lunesIso && fStr <= domingoIso) {
          const bId = Number((item as any).beneficiario_id);
          prevSemMap.set(bId, (prevSemMap.get(bId) || 0) + Number(item.litros_entregados || 0));
        }
      }

      const batchStamp = Date.now();
      const totalBenefs = selectedBenefIdsDeposito.length;
      let acumulado = 0;
      const fechaCapturaIso = `${fechaDeposito}T${new Date().toTimeString().slice(0, 8)}`;
      const totalHabSel = selectedBenefIdsDeposito.reduce((acc, benId) => {
        const bObj = benefMap.get(Number(benId));
        return acc + Math.max(1, Number(bObj?.num_miembros || 1));
      }, 0);
      const ltsPorHabFallback = totalHabSel > 0 ? litrosNum / totalHabSel : litrosPorBenef;

      // Construir payloads individuales distribuidos proporcionalmente por N° de integrantes (50 L/hab/día)
      const payloads = selectedBenefIdsDeposito.map((benId, idx) => {
        const bObj = benefMap.get(Number(benId));
        const miembros = Math.max(1, Number(bObj?.num_miembros || 1));
        const litrosIndividual =
          idx === totalBenefs - 1
            ? Number((litrosNum - acumulado).toFixed(2))
            : Number((ltsPorHabFallback * miembros).toFixed(2));
        acumulado = Math.round((acumulado + litrosIndividual) * 100) / 100;

        const cuotaSemanalBenef = Number(bObj?.dotacion_semanal_litros || bObj?.litros_sugeridos || miembros * 350);
        const entregadoPrev = prevSemMap.get(Number(benId)) || 0;
        const saldoSemanalRestante = Math.max(
          0,
          Number((cuotaSemanalBenef - (entregadoPrev + litrosIndividual)).toFixed(2))
        );
        const estadoSemanal = saldoSemanalRestante > 0 ? 'PARCIAL' : 'COMPLETA';
        const localId = `dep-sec-${benId}-${batchStamp}-${idx}`;
        const obsTexto =
          observacionesDeposito ||
          `Depósito Único (${sectorDeposito}): +${litrosIndividual} L hoy (${miembros} hab. × ${ltsPorHabFallback.toFixed(1)} L/hab) • Meta Sem: ${cuotaSemanalBenef} L • Restante Sem: ${saldoSemanalRestante} L`;

        return {
          benId,
          litrosIndividual,
          cuotaSemanalBenef,
          saldoSemanalRestante,
          estadoSemanal,
          localId,
          obsTexto,
        };
      });

      // Enviar en lotes paralelos de 6 a /sync/upload-delivery para máxima velocidad y compatibilidad total
      const CHUNK_SIZE = 6;
      for (let i = 0; i < payloads.length; i += CHUNK_SIZE) {
        const chunk = payloads.slice(i, i + CHUNK_SIZE);
        await Promise.all(
          chunk.map((p) => {
            const fd = new FormData();
            fd.append('localId', p.localId);
            fd.append('beneficiarioId', String(p.benId));
            if (programacionIdDeposito) fd.append('programacionId', String(programacionIdDeposito));
            fd.append('litrosEntregados', String(p.litrosIndividual));
            fd.append('cuotaProgramada', String(p.cuotaSemanalBenef));
            fd.append('saldoPendiente', String(p.saldoSemanalRestante));
            fd.append('estadoEntrega', p.estadoSemanal);
            fd.append('observacionesEntrega', p.obsTexto);
            fd.append('fechaCaptura', fechaCapturaIso);
            fd.append('fechaAsignada', fechaDeposito);
            if (fotoDepositoFile) {
              fd.append('foto', fotoDepositoFile);
            }
            return api.post('/sync/upload-delivery', fd);
          })
        );
      }

      return {
        data: {
          message: `✅ Se registró la entrega en depósito único para ${totalBenefs} beneficiarios del sector ${sectorDeposito}: ${litrosNum.toLocaleString('es-PE')} L hoy (${litrosPorBenef.toLocaleString('es-PE')} L c/u).\n\nEstimado semanal del sector: ${calcSem.cuotaSemanalTotal.toLocaleString('es-PE')} L • Restante por entregar en la semana: ${restanteSemDespues.toLocaleString('es-PE')} L.`,
        },
      };
    };

    try {
      setSavingDeposito(true);
      const buildFormData = (forceSecondTrip = false) => {
        const fd = new FormData();
        fd.append('sector', sectorDeposito);
        if (programacionIdDeposito) fd.append('programacion_id', programacionIdDeposito);
        fd.append('litros_totales_deposito', String(litrosNum));
        fd.append('beneficiario_ids', JSON.stringify(selectedBenefIdsDeposito));
        fd.append('fecha_entrega', fechaDeposito);
        fd.append(
          'observaciones',
          observacionesDeposito ||
            `ENTREGA COMPLETA EN DEPÓSITO ÚNICO (${sectorDeposito}): ${litrosNum} Lts ÷ ${selectedBenefIdsDeposito.length} benef. = ${litrosPorBenef} Lts/benef.`
        );
        if (forceSecondTrip) {
          fd.append('forzar_segundo_viaje', 'true');
        }
        if (fotoDepositoFile) {
          fd.append('foto', fotoDepositoFile);
        }
        return fd;
      };

      let res;
      try {
        res = await api.post('/entregas/entrega-grupal-sector', buildFormData(entregasMismoDiaSector.length > 0));
      } catch (firstErr: any) {
        if (firstErr.response?.status === 409 && firstErr.response?.data?.code === 'DUPLICATE_SECTOR_DAY') {
          const confirmDup = await dialogConfirm({
            title: '⚠️ Entrega ya registrada hoy en este sector',
            message:
              firstErr.response.data.message ||
              'Ya existe una entrega de depósito único para este sector en la fecha seleccionada. ¿Se trata de un segundo viaje de cisterna en el mismo día?',
            type: 'warning',
            confirmText: 'Sí, es un 2.º viaje (Registrar)',
            cancelText: 'No, cancelar para no duplicar',
          });
          if (!confirmDup) {
            setSavingDeposito(false);
            return;
          }
          res = await api.post('/entregas/entrega-grupal-sector', buildFormData(true));
        } else if (
          firstErr.response?.status === 404 ||
          firstErr.response?.status === 500 ||
          !firstErr.response?.data?.message
        ) {
          // Fallback automático vía /sync/upload-delivery para funcionar inmediatamente en producción
          res = await registrarDepositoViaSyncFallback();
        } else {
          throw firstErr;
        }
      }

      setDepositoModalOpen(false);
      await fetchEntregas();
      await dialogAlert({
        title: 'Entrega en Depósito Único Registrada',
        message: res.data?.message || `Se registró la entrega completa para ${selectedBenefIdsDeposito.length} beneficiarios (${litrosPorBenef} Lts c/u).`,
        type: 'success',
      });
    } catch (error: any) {
      await dialogAlert({
        title: 'Error al registrar entrega grupal',
        message: error.response?.data?.message || error.message || 'No se pudo completar el registro.',
        type: 'danger',
      });
    } finally {
      setSavingDeposito(false);
    }
  };

  const handleDeleteLoteDeposito = async (loteId: string, sectorName: string) => {
    const ok = await dialogConfirm({
      title: '¿Eliminar lote completo de Depósito Único?',
      message: `Se eliminarán simultáneamente TODAS las entregas individuales generadas por el lote "${loteId}" del sector ${sectorName}. Esta acción es ideal si hubo un error al registrar el depósito.`,
      type: 'danger',
      confirmText: 'Sí, eliminar todo el lote',
      cancelText: 'Cancelar',
    });
    if (!ok) return;

    try {
      let deletedMsg = 'Se eliminaron todos los registros del lote correctamente.';
      try {
        const res = await api.delete(`/entregas/lote/${encodeURIComponent(loteId)}`);
        if (res.data?.message) deletedMsg = res.data.message;
      } catch (delErr: any) {
        if (delErr.response?.status === 404) {
          const itemsDelLote = entregas.filter((item) => item.lote_deposito_id === loteId);
          await Promise.all(itemsDelLote.map((item) => api.delete(`/entregas/${item.id}`).catch(() => {})));
          deletedMsg = `Se eliminaron los ${itemsDelLote.length} registros del lote de depósito único correctamente.`;
        } else {
          throw delErr;
        }
      }
      await fetchEntregas();
      await dialogAlert({
        title: 'Lote eliminado',
        message: deletedMsg,
        type: 'success',
      });
    } catch (error: any) {
      await dialogAlert({
        title: 'Error al eliminar lote',
        message: error.response?.data?.message || 'No se pudo eliminar el lote.',
        type: 'danger',
      });
    }
  };

  const handleEditLoteDeposito = async (loteId: string, sectorName: string) => {
    const input = window.prompt(
      `Ingrese el nuevo volumen total (en Litros) entregado en el depósito único del sector ${sectorName} (Lote: ${loteId}):`,
      '19000'
    );
    if (!input) return;
    const nuevoTotal = parseFloat(input);
    if (isNaN(nuevoTotal) || nuevoTotal <= 0) {
      await dialogAlert({
        title: 'Valor inválido',
        message: 'Debe ingresar un número de litros mayor a 0.',
        type: 'warning',
      });
      return;
    }

    try {
      const res = await api.put(`/entregas/lote/${encodeURIComponent(loteId)}`, {
        litros_totales_deposito: nuevoTotal,
      });
      await fetchEntregas();
      await dialogAlert({
        title: 'Lote actualizado',
        message: res.data?.message || 'Se recalcularon los litros de todos los beneficiarios del lote.',
        type: 'success',
      });
    } catch (error: any) {
      await dialogAlert({
        title: 'Error al actualizar lote',
        message: error.response?.data?.message || 'No se pudo actualizar el lote.',
        type: 'danger',
      });
    }
  };

  const filtered = entregas.filter((e) => {
    const matchesSearch =
      !searchTerm ||
      e.nombres_apellidos?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      e.dni?.includes(searchTerm) ||
      e.sector?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      e.local_id?.toLowerCase().includes(searchTerm.toLowerCase());

    const deliveryDateStr = (e.fecha_captura || e.fecha_hora || '').slice(0, 10);
    const matchesFecha = !selectedFecha || deliveryDateStr === selectedFecha;

    return matchesSearch && matchesFecha;
  });

  const paginatedData = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const hoyIso = new Date().toISOString().slice(0, 10);
  const totalLitrosFiltrados = Math.round(
    filtered.reduce((acc, e) => acc + Number(e.litros_entregados || 0), 0) * 100
  ) / 100;
  const entregasCompletasCount = filtered.filter(
    (e) => e.estado_entrega !== 'PARCIAL' && Number(e.saldo_pendiente || 0) <= 0
  ).length;
  const sectoresUnicosCount = new Set(
    filtered.map((e) => (e.sector || e.zona || '').trim()).filter(Boolean)
  ).size;

  const queryParams = new URLSearchParams();
  if (searchTerm) queryParams.append('search', searchTerm);
  if (selectedFecha) queryParams.append('fecha', selectedFecha);
  const queryString = queryParams.toString() ? `?${queryParams.toString()}` : '';

  return (
    <Layout>
      {/* HEADER MATERIAL DESIGN 3 LIMPIO Y CONCISO */}
      <div className="module-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 800, color: '#0f172a', letterSpacing: '-0.02em' }}>
            Entregas de Agua
          </h1>
          <span style={{ background: '#e0f2fe', color: '#0369a1', padding: '4px 10px', borderRadius: 999, fontSize: 11.5, fontWeight: 700 }}>
            EPS Moyobamba
          </span>
        </div>
        <div className="module-actions" style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn-primary"
            onClick={() => {
              if (selectedFecha) setFotoSectorFecha(selectedFecha);
              selectFotoSectorFile(null);
              setFotoSectorModalOpen(true);
            }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              background: '#7c3aed',
              borderColor: '#7c3aed',
              borderRadius: 10,
              padding: '8px 12px',
              fontWeight: 700,
              boxShadow: '0 2px 6px rgba(124,58,237,0.22)',
            }}
            title="Subir una sola foto (arrastrando o pegando Ctrl+V) para todo un sector en una fecha específica"
          >
            📸 Foto Sector
          </button>
          <button
            type="button"
            className="btn-primary"
            onClick={() => setRegularizarModalOpen(true)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              background: '#0d9488',
              borderColor: '#0d9488',
              borderRadius: 10,
              padding: '8px 12px',
              fontWeight: 700,
            }}
            title="Importar días pasados desde FACTURACION DE AGUA.xlsx o revertir lotes importados"
          >
            📥 Regularizar
          </button>
          <button
            type="button"
            className="btn-primary"
            onClick={() => setCierreModalOpen(true)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              background: '#16a34a',
              borderColor: '#16a34a',
              borderRadius: 10,
              padding: '8px 12px',
              fontWeight: 700,
              boxShadow: '0 2px 6px rgba(22,163,74,0.2)',
            }}
          >
            ✅ Cierre
          </button>
          <button
            type="button"
            className="btn-primary"
            onClick={handleOpenDepositoModal}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              background: '#0284c7',
              borderColor: '#0284c7',
              borderRadius: 10,
              padding: '8px 12px',
              fontWeight: 700,
              boxShadow: '0 2px 6px rgba(2,132,199,0.2)',
            }}
          >
            🚰 Depósito
          </button>
          <button
            className="btn-secondary"
            onClick={fetchEntregas}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, borderRadius: 10, padding: '8px 12px' }}
          >
            🔄 Actualizar
          </button>
        </div>
      </div>

      {/* TARJETAS KPI RESUMEN (MATERIAL ELEVATION SURFACE) */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12, marginBottom: 16 }}>
        <div style={{ background: '#ffffff', borderRadius: 14, padding: '12px 16px', border: '1px solid #e2e8f0', boxShadow: '0 1px 3px rgba(0,0,0,0.03)' }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>Entregas Listadas</div>
          <div style={{ fontSize: 20, fontWeight: 800, color: '#0f172a', marginTop: 2 }}>{filtered.length}</div>
        </div>
        <div style={{ background: '#f0f9ff', borderRadius: 14, padding: '12px 16px', border: '1px solid #bae6fd', boxShadow: '0 1px 3px rgba(0,0,0,0.03)' }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: '#0369a1', textTransform: 'uppercase' }}>Volumen Total</div>
          <div style={{ fontSize: 20, fontWeight: 800, color: '#0284c7', marginTop: 2 }}>
            {totalLitrosFiltrados.toLocaleString('es-PE', { maximumFractionDigits: 2 })} L
            <span style={{ fontSize: 12, fontWeight: 600, color: '#0369a1', marginLeft: 6 }}>
              ({(totalLitrosFiltrados / 1000).toFixed(2)} m³)
            </span>
          </div>
        </div>
        <div style={{ background: '#f0fdf4', borderRadius: 14, padding: '12px 16px', border: '1px solid #bbf7d0', boxShadow: '0 1px 3px rgba(0,0,0,0.03)' }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: '#15803d', textTransform: 'uppercase' }}>Cuota Cubierta</div>
          <div style={{ fontSize: 20, fontWeight: 800, color: '#166534', marginTop: 2 }}>
            {entregasCompletasCount} <span style={{ fontSize: 12, fontWeight: 600 }}>de {filtered.length}</span>
          </div>
        </div>
        <div style={{ background: '#ffffff', borderRadius: 14, padding: '12px 16px', border: '1px solid #e2e8f0', boxShadow: '0 1px 3px rgba(0,0,0,0.03)' }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>Sectores Atendidos</div>
          <div style={{ fontSize: 20, fontWeight: 800, color: '#334155', marginTop: 2 }}>{sectoresUnicosCount}</div>
        </div>
      </div>

      {/* BARRA DE FILTROS Y EXPORTACIÓN CON CHIPS RÁPIDOS */}
      <div className="filters-card" style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 10, background: '#ffffff', padding: '12px 16px', borderRadius: 14, border: '1px solid #e2e8f0', marginBottom: 16, boxShadow: '0 1px 2px rgba(0,0,0,0.03)' }}>
        <input
          type="text"
          placeholder="🔍 Buscar beneficiario, DNI o sector..."
          value={searchTerm}
          onChange={(e) => {
            setSearchTerm(e.target.value);
            setCurrentPage(1);
          }}
          className="search-input"
          style={{ minWidth: 220, flex: '1 1 220px', borderRadius: 10 }}
        />

        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <button
            type="button"
            onClick={() => {
              setSelectedFecha(selectedFecha === hoyIso ? '' : hoyIso);
              setCurrentPage(1);
            }}
            style={{
              background: selectedFecha === hoyIso ? '#0284c7' : '#f1f5f9',
              color: selectedFecha === hoyIso ? '#ffffff' : '#334155',
              border: selectedFecha === hoyIso ? '1px solid #0284c7' : '1px solid #cbd5e1',
              borderRadius: 999,
              padding: '6px 12px',
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            📅 Hoy
          </button>

          <input
            type="date"
            value={selectedFecha}
            onChange={(e) => {
              setSelectedFecha(e.target.value);
              setCurrentPage(1);
            }}
            style={{
              padding: '6px 10px',
              borderRadius: 10,
              border: '1px solid #cbd5e1',
              fontSize: 12,
              color: '#1e293b',
              fontWeight: 600,
              background: '#f8fafc'
            }}
          />
          {selectedFecha ? (
            <button
              type="button"
              onClick={() => setSelectedFecha('')}
              style={{
                background: '#fee2e2',
                border: '1px solid #fca5a5',
                color: '#b91c1c',
                borderRadius: 8,
                padding: '5px 8px',
                fontSize: 11,
                fontWeight: 700,
                cursor: 'pointer'
              }}
              title="Ver todas las fechas"
            >
              ✕
            </button>
          ) : null}
        </div>

        <div style={{ display: 'flex', gap: 8, marginLeft: 'auto', flexWrap: 'wrap' }}>
          <a
            href={`${API_BASE_URL}/api/v1/entregas/export-pdf${queryString}`}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-action-compact"
            style={{
              padding: '7px 12px',
              fontSize: 12,
              borderRadius: 10,
              fontWeight: 700,
              textDecoration: 'none',
              color: '#0369a1',
              background: '#f0f9ff',
              border: '1px solid #bae6fd',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
            }}
          >
            <span>📄</span> PDF Oficial
          </a>

          <a
            href={`${API_BASE_URL}/api/v1/entregas/export-excel${queryString}`}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-action-compact"
            style={{
              padding: '7px 12px',
              fontSize: 12,
              borderRadius: 10,
              fontWeight: 700,
              textDecoration: 'none',
              color: '#15803d',
              background: '#f0fdf4',
              border: '1px solid #bbf7d0',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
            }}
          >
            <span>📊</span> Excel Oficial
          </a>
        </div>
      </div>

      <div className="table-card">
        <table className="custom-table">
          <thead>
            <tr>
              <th># / Fecha</th>
              <th>Beneficiario y Sector</th>
              <th>Volumen y Saldo</th>
              <th>GPS</th>
              <th>Evidencia (Foto / Firma)</th>
              <th style={{ textAlign: 'right' }}>Acciones</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={6} className="empty-state">
                  <span>⏳</span> Cargando planilla de entregas...
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={6} className="empty-state">
                  <span>💧</span> No hay entregas registradas en campo aún.
                </td>
              </tr>
            ) : (
              paginatedData.map((e) => {
                const saldo = Number(e.saldo_pendiente || 0);
                const esParcial = e.estado_entrega === 'PARCIAL' || saldo > 0;
                const litrosFmt = Number(e.litros_entregados || 0).toLocaleString('es-PE', { maximumFractionDigits: 2 });
                const saldoFmt = Number(saldo).toLocaleString('es-PE', { maximumFractionDigits: 2 });
                const cuotaFmt = Number(e.cuota_programada || e.litros_entregados || 0).toLocaleString('es-PE', { maximumFractionDigits: 2 });

                return (
                  <tr key={e.id}>
                    <td style={{ whiteSpace: 'nowrap' }} title={e.local_id ? `ID Local Móvil: ${e.local_id}` : `Registro #${e.id}`}>
                      <strong style={{ color: '#0f172a', fontSize: 13.5 }}>#{e.id}</strong>
                      <div style={{ fontSize: 11.5, color: '#475569', fontWeight: 600 }}>
                        {new Date(e.fecha_captura || e.fecha_hora).toLocaleDateString('es-PE')}
                      </div>
                      <div style={{ fontSize: 10.5, color: '#64748b' }}>
                        {new Date(e.fecha_captura || e.fecha_hora).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' })}
                      </div>
                    </td>
                    <td>
                      <div style={{ fontWeight: 700, color: '#0f172a', fontSize: 13 }}>
                        {e.nombres_apellidos || 'Beneficiario'}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginTop: 3 }}>
                        <span style={{ fontSize: 11, color: '#64748b', fontWeight: 600 }}>DNI: {e.dni}</span>
                        <span
                          className="badge-count"
                          style={{
                            background: '#e0f2fe',
                            color: '#0369a1',
                            fontSize: 10.5,
                            padding: '1px 7px',
                            fontWeight: 700,
                          }}
                        >
                          📍 {e.sector || e.zona || 'Moyobamba'}
                        </span>
                      </div>
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {esParcial ? (
                        <div>
                          <span className="badge-count" style={{ background: '#fef3c7', color: '#b45309', fontWeight: 800, fontSize: 11.5, padding: '2px 8px' }}>
                            🟡 {litrosFmt} L (Parcial)
                          </span>
                          <div style={{ fontSize: 10.5, color: '#b45309', fontWeight: 700, marginTop: 2 }}>
                            Resta: {saldoFmt} L / {cuotaFmt} L
                          </div>
                        </div>
                      ) : (
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
                            <span className="badge-count" style={{ background: '#dcfce7', color: '#15803d', fontWeight: 800, fontSize: 11.5, padding: '2px 8px' }}>
                              🟢 {litrosFmt} L (100%)
                            </span>
                            {e.lote_deposito_id && (
                              <span
                                style={{
                                  background: '#ccfbf1',
                                  color: '#0f766e',
                                  border: '1px solid #99f6e4',
                                  borderRadius: 6,
                                  padding: '1px 5px',
                                  fontSize: 9.5,
                                  fontWeight: 800,
                                }}
                                title={`Lote de Depósito Único: ${e.lote_deposito_id}`}
                              >
                                🚰 Lote
                              </span>
                            )}
                          </div>
                          <div style={{ fontSize: 10.5, color: '#16a34a', marginTop: 2 }}>
                            Completa • Sin saldo
                          </div>
                        </div>
                      )}
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {e.latitud && e.longitud ? (
                        <div>
                          <a
                            href={`https://www.google.com/maps?q=${e.latitud},${e.longitud}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={`Coordenadas: ${parseFloat(String(e.latitud)).toFixed(5)}, ${parseFloat(String(e.longitud)).toFixed(5)}`}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              background: '#f0f9ff',
                              border: '1px solid #bae6fd',
                              borderRadius: 6,
                              padding: '3px 7px',
                              color: '#0284c7',
                              fontWeight: 700,
                              fontSize: 11,
                              textDecoration: 'none',
                            }}
                          >
                            📍 Mapa {e.precision_gps ? `(±${Math.round(Number(e.precision_gps))}m)` : '↗'}
                          </a>
                        </div>
                      ) : (
                        <span style={{ color: '#94a3b8', fontSize: 11 }}>Sin GPS</span>
                      )}
                    </td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'nowrap' }}>
                        {e.foto_url ? (
                          <>
                            <img
                              src={`${API_BASE_URL}${e.foto_url}?t=${new Date(e.fecha_hora).getTime() || 1}`}
                              alt="Evidencia"
                              style={{
                                width: 38,
                                height: 38,
                                borderRadius: 7,
                                objectFit: 'cover',
                                border: '1px solid #cbd5e1',
                                cursor: 'pointer',
                                flexShrink: 0,
                              }}
                              onClick={() => setSelectedPhoto({ url: `${API_BASE_URL}${e.foto_url}`, entrega: e, cacheBust: Date.now() })}
                              title="Clic para ampliar foto"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedPhoto({ url: `${API_BASE_URL}${e.foto_url}`, entrega: e, cacheBust: Date.now() });
                                triggerPhotoSelector(e);
                              }}
                              style={{
                                background: '#eff6ff',
                                border: '1px solid #bfdbfe',
                                color: '#1d4ed8',
                                borderRadius: 6,
                                padding: '4px 6px',
                                fontSize: 11,
                                fontWeight: 700,
                                cursor: 'pointer',
                              }}
                              title="Cambiar fotografía de evidencia"
                            >
                              📷
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setTargetEntregaForUpload(e);
                              setSelectedPhoto({ url: null, entrega: e, cacheBust: Date.now() });
                            }}
                            onDragOver={(ev) => {
                              ev.preventDefault();
                              setDragOverEntregaId(e.id);
                            }}
                            onDragLeave={() => setDragOverEntregaId((prev) => (prev === e.id ? null : prev))}
                            onDrop={(ev) => {
                              ev.preventDefault();
                              setDragOverEntregaId(null);
                              const dropped = ev.dataTransfer?.files?.[0];
                              if (dropped) {
                                uploadPhotoForEntrega(dropped, e);
                              }
                            }}
                            style={{
                              background: dragOverEntregaId === e.id ? '#dbeafe' : '#fef2f2',
                              border: dragOverEntregaId === e.id ? '2px dashed #0284c7' : '1px dashed #f87171',
                              color: dragOverEntregaId === e.id ? '#0369a1' : '#dc2626',
                              borderRadius: 6,
                              padding: '4px 7px',
                              fontSize: 10.5,
                              fontWeight: 700,
                              cursor: 'pointer',
                              whiteSpace: 'nowrap',
                              transition: 'all 0.12s ease',
                            }}
                            title="Clic para pegar (Ctrl+V) o subir foto — también puedes arrastrar y soltar la imagen aquí"
                          >
                            {dragOverEntregaId === e.id ? '📥 Soltar' : '📷 Subir'}
                          </button>
                        )}

                        {(e.tiene_firma || (e.firma_base64 && e.firma_base64.startsWith('data:image'))) && (
                          <button
                            type="button"
                            onClick={async () => {
                              if (e.firma_base64 && e.firma_base64.startsWith('data:image')) {
                                setSelectedSignature(e.firma_base64);
                                return;
                              }
                              try {
                                const res = await api.get(`/entregas/${e.id}/firma`);
                                if (res.data?.firma_base64) {
                                  setSelectedSignature(res.data.firma_base64);
                                }
                              } catch {
                                dialogAlert({
                                  title: 'Firma no disponible',
                                  message: 'No se pudo cargar la firma digital de esta entrega.',
                                  type: 'warning',
                                });
                              }
                            }}
                            style={{
                              background: '#f8fafc',
                              border: '1px solid #cbd5e1',
                              color: '#334155',
                              borderRadius: 6,
                              padding: '4px 7px',
                              fontSize: 10.5,
                              fontWeight: 700,
                              cursor: 'pointer',
                              whiteSpace: 'nowrap',
                            }}
                            title="Clic para ver firma digital completa"
                          >
                            ✍️ Firma
                          </button>
                        )}
                      </div>
                    </td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <div style={{ display: 'inline-flex', gap: 5, alignItems: 'center' }}>
                        <a
                          href={`${API_BASE_URL}/api/v1/entregas/${e.id}/pdf`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn-secondary"
                          style={{
                            textDecoration: 'none',
                            padding: '4px 7px',
                            fontSize: 11.5,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 3,
                            color: '#0284c7',
                            fontWeight: 700,
                          }}
                          title="Ver / Descargar Acta Oficial de Conformidad en PDF"
                        >
                          📄 PDF
                        </a>
                        {e.lote_deposito_id && (
                          <>
                            <button
                              type="button"
                              className="btn-secondary"
                              onClick={() => handleEditLoteDeposito(e.lote_deposito_id!, e.sector || 'Sector')}
                              title="Editar litros totales del Lote de Depósito Único"
                              style={{ padding: '4px 6px', fontSize: 11, color: '#0f766e', borderColor: '#99f6e4', background: '#f0fdfa', fontWeight: 700 }}
                            >
                              ✏️ Lote
                            </button>
                            <button
                              type="button"
                              className="btn-danger"
                              onClick={() => handleDeleteLoteDeposito(e.lote_deposito_id!, e.sector || 'Sector')}
                              title="Eliminar todo el Lote de Depósito Único"
                              style={{ padding: '4px 6px', fontSize: 11 }}
                            >
                              🗑️ Lote
                            </button>
                          </>
                        )}
                        <button
                          className="btn-danger"
                          onClick={() => handleDeleteEntrega(e.id)}
                          title="Eliminar esta entrega individual"
                          style={{ padding: '4px 7px', fontSize: 11.5 }}
                        >
                          🗑️
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>

        {/* PAGINATION */}
        <Pagination
          currentPage={currentPage}
          totalItems={filtered.length}
          pageSize={pageSize}
          onPageChange={setCurrentPage}
          onPageSizeChange={setPageSize}
          pageSizeOptions={[5, 10, 20, 50]}
        />
      </div>

      {/* INPUT OCULTO PARA SUBIR / CAMBIAR FOTO */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/jpg"
        style={{ display: 'none' }}
        onChange={handlePhotoFileChange}
      />

      {/* MODAL VER / CAMBIAR FOTO DE EVIDENCIA */}
      {selectedPhoto && (
        <div className="modal-overlay" onClick={() => !uploadingPhoto && setSelectedPhoto(null)}>
          <div className="modal-content" style={{ maxWidth: 640, textAlign: 'center' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>📸 Fotografía de Evidencia en Campo (Membretada)</h2>
              <button className="close-btn" onClick={() => !uploadingPhoto && setSelectedPhoto(null)}>✕</button>
            </div>
            
            {selectedPhoto.entrega && (
              <div style={{
                background: '#f1f5f9',
                border: '1px solid #cbd5e1',
                borderRadius: 8,
                padding: '8px 14px',
                marginBottom: 12,
                fontSize: 12,
                textAlign: 'left',
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: '4px 12px'
              }}>
                <div><strong>👤 Beneficiario:</strong> {selectedPhoto.entrega.nombres_apellidos} (DNI: {selectedPhoto.entrega.dni})</div>
                <div><strong>🚛 Cisterna:</strong> {selectedPhoto.entrega.cisterna_placa || 'CAT-849'}</div>
                <div><strong>📍 Sector:</strong> {selectedPhoto.entrega.sector} - {selectedPhoto.entrega.direccion}</div>
                <div><strong>🌐 Coordenadas:</strong> Lat {selectedPhoto.entrega.latitud}, Long {selectedPhoto.entrega.longitud}</div>
              </div>
            )}

            <div
              onDragOver={(ev) => {
                ev.preventDefault();
                setModalDragActive(true);
              }}
              onDragLeave={() => setModalDragActive(false)}
              onDrop={(ev) => {
                ev.preventDefault();
                setModalDragActive(false);
                const dropped = ev.dataTransfer?.files?.[0];
                if (dropped && selectedPhoto.entrega && !uploadingPhoto) {
                  uploadPhotoForEntrega(dropped, selectedPhoto.entrega);
                }
              }}
              onClick={() => !selectedPhoto.url && !uploadingPhoto && triggerPhotoSelector(selectedPhoto.entrega)}
              style={{
                background: modalDragActive ? '#1e3a8a' : '#0f172a',
                border: modalDragActive ? '2.5px dashed #38bdf8' : '2px dashed #334155',
                padding: 10,
                borderRadius: 12,
                overflow: 'hidden',
                minHeight: 220,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: !selectedPhoto.url ? 'pointer' : 'default',
                transition: 'all 0.15s ease',
              }}
            >
              {uploadingPhoto ? (
                <div style={{ color: '#38bdf8', padding: 36, fontSize: 14, fontWeight: 700 }}>
                  ⏳ Subiendo y procesando fotografía...
                </div>
              ) : selectedPhoto.url ? (
                <img 
                  src={`${selectedPhoto.url}?t=${selectedPhoto.cacheBust || Date.now()}`} 
                  alt="Evidencia en campo membretada" 
                  style={{ maxWidth: '100%', maxHeight: 480, borderRadius: 8, display: 'block', margin: '0 auto' }} 
                />
              ) : (
                <div style={{ color: '#e2e8f0', padding: 28, fontSize: 13, lineHeight: 1.6 }}>
                  <div style={{ fontSize: 32, marginBottom: 6 }}>{modalDragActive ? '📥' : '📋'}</div>
                  <strong style={{ color: '#38bdf8', display: 'block', fontSize: 14 }}>
                    {modalDragActive ? 'Suelta la imagen aquí para subirla' : 'Pega la imagen con Ctrl + V o arrástrala aquí'}
                  </strong>
                  <span style={{ color: '#94a3b8', fontSize: 12 }}>
                    También puedes hacer clic aquí o en "Subir Nueva Foto" para elegir un archivo desde tu equipo.
                  </span>
                </div>
              )}
            </div>

            <div style={{ marginTop: 10, display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 8 }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#334155', fontWeight: 600, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={estamparMembrete}
                  onChange={(e) => setEstamparMembrete(e.target.checked)}
                />
                Estampar membrete oficial GPS / EPS Moyobamba en la nueva foto
              </label>
            </div>

            <div className="modal-footer" style={{ justifyContent: 'center', flexWrap: 'wrap', gap: 10 }}>
              <button
                type="button"
                className="btn-primary"
                disabled={uploadingPhoto}
                onClick={() => triggerPhotoSelector(selectedPhoto.entrega)}
                style={{ background: '#0284c7', borderColor: '#0284c7' }}
              >
                {uploadingPhoto
                  ? '⏳ Subiendo foto...'
                  : selectedPhoto.url
                    ? '📷 Cambiar Foto'
                    : '📷 Subir Nueva Foto'}
              </button>

              {selectedPhoto.url && (
                <a
                  href={`${selectedPhoto.url}?t=${selectedPhoto.cacheBust || Date.now()}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-secondary"
                  style={{ textDecoration: 'none', color: '#0369a1', borderColor: '#bae6fd', background: '#f0f9ff', fontWeight: 700 }}
                >
                  🔍 Ver en tamaño original
                </a>
              )}

              <button className="btn-secondary" disabled={uploadingPhoto} onClick={() => setSelectedPhoto(null)}>
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL VER FIRMA COMPLETA */}
      {selectedSignature && (
        <div className="modal-overlay" onClick={() => setSelectedSignature(null)}>
          <div className="modal-content" style={{ textAlign: 'center' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>✍️ Firma Digital Capturada</h2>
              <button className="close-btn" onClick={() => setSelectedSignature(null)}>✕</button>
            </div>
            <div style={{ background: '#f8fafc', padding: 20, borderRadius: 12, border: '1px dashed #cbd5e1' }}>
              <img src={selectedSignature} alt="Firma completa" style={{ maxWidth: '100%', maxHeight: 200 }} />
            </div>
            <div className="modal-footer">
              <button className="btn-secondary" onClick={() => setSelectedSignature(null)}>
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL ENTREGA COMPLETA EN UN SOLO DEPÓSITO DIARIO POR SECTOR */}
      {depositoModalOpen && (() => {
        const sectoresDisponibles = Array.from(
          new Set(beneficiariosList.map((b: any) => (b.sector || '').trim()).filter(Boolean))
        ) as string[];

        const benefsDelSector = beneficiariosList.filter(
          (b: any) => (b.sector || '').trim().toUpperCase() === sectorDeposito.toUpperCase()
        );

        const benefsFiltrados = benefsDelSector.filter((b: any) => {
          if (!searchBenefDeposito.trim()) return true;
          const q = searchBenefDeposito.toLowerCase();
          return (
            (b.nombres_apellidos || '').toLowerCase().includes(q) ||
            (b.dni || '').includes(q) ||
            (b.direccion || '').toLowerCase().includes(q)
          );
        });

        const totalMarcados = selectedBenefIdsDeposito.length;
        const litrosNum = Number(litrosTotalesDeposito || 0);
        const litrosPorBenef = totalMarcados > 0 ? Math.round((litrosNum / totalMarcados) * 100) / 100 : 0;

        // Cálculos semanales basados en los beneficiarios marcados y la fecha de entrega seleccionada
        const { lunesIso, domingoIso, diasSemana, etiquetaSemana } = getRangoSemanaIso(fechaDeposito);
        const {
          cuotaSemanalTotal,
          cuotaDiariaTotal,
          habitantesTotal,
          entregadoSemanaActual,
          restanteAntesDeHoy,
        } = calcularEstimadoSemanalParaIds(beneficiariosList, selectedBenefIdsDeposito, fechaDeposito);

        const totalHabitantesSector = benefsDelSector
          .filter((b: any) => selectedBenefIdsDeposito.includes(Number(b.id)))
          .reduce((acc: number, b: any) => acc + Math.max(1, Number(b.num_miembros || 1)), 0);
        const totalSemanaConHoy = Math.round((entregadoSemanaActual + litrosNum) * 100) / 100;
        const restanteDespuesDeHoy = Math.max(0, Math.round((cuotaSemanalTotal - totalSemanaConHoy) * 100) / 100);
        const porcentajeAvanceSemanal =
          cuotaSemanalTotal > 0 ? Math.min(100, Math.round((totalSemanaConHoy / cuotaSemanalTotal) * 1000) / 10) : 0;

        // Mapa de lo ya entregado en la semana por cada beneficiario individual (excluye regularización histórica global)
        const entregadoSemanaPorBenefMap = new Map<number, number>();
        const diasConEntregaSector = new Set<string>();
        for (const e of entregas) {
          const fStr = getEntregaFechaIso(e);
          if (fStr >= lunesIso && fStr <= domingoIso) {
            if ((e.sector || '').trim().toUpperCase() === sectorDeposito.trim().toUpperCase()) {
              diasConEntregaSector.add(fStr);
            }
            if (isHistoricalRegularizacion(e)) continue;
            const bId = Number(e.beneficiario_id);
            entregadoSemanaPorBenefMap.set(
              bId,
              (entregadoSemanaPorBenefMap.get(bId) || 0) + Number(e.litros_entregados || 0)
            );
          }
        }

        const shiftWeekDeposito = (deltaDays: number) => {
          const base = new Date(`${fechaDeposito.slice(0, 10)}T12:00:00`);
          base.setDate(base.getDate() + deltaDays);
          handleChangeFechaDepositoWeb(toLocalIsoDate(base));
        };

        return (
          <div className="modal-overlay" onClick={() => !savingDeposito && setDepositoModalOpen(false)}>
            <div
              className="modal-content"
              style={{ maxWidth: 780, maxHeight: '94vh', overflowY: 'auto' }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="modal-header">
                <div style={{ flex: 1 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <h2 style={{ margin: 0 }}>🚰 Entrega en Depósito Único por Sector</h2>
                    {sectorDeposito && benefsDelSector.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          imprimirValeSectorUnico(
                            sectorDeposito,
                            benefsDelSector.map((b: any) => ({
                              codigo_unico: `VALE-ANUAL-2026-${b.dni}`,
                              beneficiario_dni: b.dni,
                              beneficiario_nombre: b.nombres_apellidos || b.nombres,
                              sector: b.sector_aahh || b.sector || sectorDeposito,
                              direccion: b.calle_direccion || b.direccion || '-',
                              num_miembros: b.num_miembros || 1,
                              litros_sugeridos: Number(b.num_miembros || 1) * 350,
                            }))
                          )
                        }
                        style={{
                          background: '#16a34a',
                          color: '#ffffff',
                          border: '1px solid #15803d',
                          borderRadius: 8,
                          padding: '6px 12px',
                          fontSize: 12,
                          fontWeight: 800,
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                        }}
                        title="Imprimir un solo QR colectivo para todo este sector (al escanearlo en la app móvil se entregan todos los beneficiarios del sector)"
                      >
                        📲 QR Único Sector
                      </button>
                    )}
                  </div>
                </div>
                <button className="close-btn" onClick={() => !savingDeposito && setDepositoModalOpen(false)}>✕</button>
              </div>

              <form onSubmit={handleSubmitDepositoSector}>
                <div className="responsive-grid-2col" style={{ marginBottom: 12 }}>
                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label style={{ fontWeight: 700, fontSize: 12 }}>1. Sector de Entrega *</label>
                    <select
                      value={sectorDeposito}
                      onChange={(e) => handleChangeSectorDepositoWeb(e.target.value)}
                      required
                      style={{ width: '100%', padding: '9px 12px', borderRadius: 8, border: '1px solid #cbd5e1', fontWeight: 700 }}
                    >
                      {sectoresDisponibles.map((sec) => (
                        <option key={sec} value={sec}>
                          📍 {sec}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label style={{ fontWeight: 700, fontSize: 12 }}>Programación Mensual</label>
                    <select
                      value={programacionIdDeposito}
                      onChange={(e) => setProgramacionIdDeposito(e.target.value)}
                      style={{ width: '100%', padding: '9px 12px', borderRadius: 8, border: '1px solid #cbd5e1' }}
                    >
                      {programacionesList.map((p: any) => (
                        <option key={p.id} value={p.id}>
                          {p.nombre_programa || `${p.mes_nombre || ''} ${p.anio || ''}`} (#{p.id})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* PANEL DE CONTROL SEMANAL DEL SECTOR (META SEMANAL VS. ENTREGAS DIARIAS Y RESTANTE) */}
                <div
                  style={{
                    background: '#f8fafc',
                    border: '1px solid #cbd5e1',
                    borderRadius: 12,
                    padding: '12px 14px',
                    marginBottom: 14,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, flexWrap: 'wrap', gap: 6 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        onClick={() => shiftWeekDeposito(-7)}
                        style={{
                          padding: '3px 8px',
                          borderRadius: 6,
                          border: '1px solid #cbd5e1',
                          background: '#ffffff',
                          color: '#334155',
                          fontSize: 11,
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                        title="Ir a la semana anterior"
                      >
                        ◀ Sem. Ant.
                      </button>
                      <div style={{ fontSize: 11.5, fontWeight: 800, color: '#0f172a' }}>
                        📅 Semana {etiquetaSemana}
                      </div>
                      <button
                        type="button"
                        onClick={() => shiftWeekDeposito(7)}
                        style={{
                          padding: '3px 8px',
                          borderRadius: 6,
                          border: '1px solid #cbd5e1',
                          background: '#ffffff',
                          color: '#334155',
                          fontSize: 11,
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                        title="Ir a la semana siguiente"
                      >
                        Sem. Sig. ▶
                      </button>
                    </div>
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 700,
                        background: '#e0f2fe',
                        color: '#0369a1',
                        padding: '2px 9px',
                        borderRadius: 999,
                      }}
                    >
                      {totalMarcados} familias ({habitantesTotal} hab.)
                    </span>
                  </div>

                  {/* Selector rápido de días de la semana (muestra días con entrega ✅ vs pendientes) */}
                  <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginBottom: 10 }}>
                    {diasSemana.map((d) => {
                      const isSelected = fechaDeposito === d.iso;
                      const yaTiene = diasConEntregaSector.has(d.iso);
                      return (
                        <button
                          key={d.iso}
                          type="button"
                          onClick={() => handleChangeFechaDepositoWeb(d.iso)}
                          style={{
                            flex: '1 1 auto',
                            padding: '4px 7px',
                            borderRadius: 7,
                            fontSize: 11,
                            fontWeight: isSelected ? 800 : 600,
                            cursor: 'pointer',
                            border: isSelected
                              ? '1.5px solid #0284c7'
                              : yaTiene
                              ? '1px solid #86efac'
                              : '1px solid #cbd5e1',
                            background: isSelected
                              ? '#0284c7'
                              : yaTiene
                              ? '#dcfce7'
                              : '#ffffff',
                            color: isSelected
                              ? '#ffffff'
                              : yaTiene
                              ? '#166534'
                              : '#334155',
                          }}
                          title={yaTiene ? `${d.iso}: ya registra entrega en ${sectorDeposito}` : `${d.iso}: sin entrega registrada en ${sectorDeposito}`}
                        >
                          {d.label} {yaTiene ? '✓' : ''}
                        </button>
                      );
                    })}
                  </div>

                  <div className="responsive-grid-4col">
                    <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 10, padding: '8px 10px' }}>
                      <div style={{ fontSize: 10, fontWeight: 700, color: '#64748b' }}>META SEMANAL</div>
                      <div style={{ fontSize: 15, fontWeight: 800, color: '#0f172a', marginTop: 2 }}>
                        {cuotaSemanalTotal.toLocaleString('es-PE', { maximumFractionDigits: 2 })} L
                      </div>
                    </div>

                    <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 10, padding: '8px 10px' }}>
                      <div style={{ fontSize: 10, fontWeight: 700, color: '#64748b' }}>YA ENTREGADO</div>
                      <div style={{ fontSize: 15, fontWeight: 800, color: '#0284c7', marginTop: 2 }}>
                        {entregadoSemanaActual.toLocaleString('es-PE', { maximumFractionDigits: 2 })} L
                      </div>
                    </div>

                    <div style={{ background: '#f0f9ff', border: '1px solid #bae6fd', borderRadius: 10, padding: '8px 10px' }}>
                      <div style={{ fontSize: 10, fontWeight: 700, color: '#0369a1' }}>POR FAMILIA HOY</div>
                      <div style={{ fontSize: 15, fontWeight: 800, color: '#0284c7', marginTop: 2 }}>
                        +{litrosPorBenef.toLocaleString('es-PE', { maximumFractionDigits: 2 })} L
                      </div>
                    </div>

                    <div
                      style={{
                        background: restanteDespuesDeHoy > 0 ? '#fffbeb' : '#f0fdf4',
                        border: restanteDespuesDeHoy > 0 ? '1px solid #fde68a' : '1px solid #bbf7d0',
                        borderRadius: 10,
                        padding: '8px 10px',
                      }}
                    >
                      <div style={{ fontSize: 10, fontWeight: 700, color: restanteDespuesDeHoy > 0 ? '#b45309' : '#15803d' }}>
                        RESTANTE SEMANA
                      </div>
                      <div style={{ fontSize: 15, fontWeight: 800, color: restanteDespuesDeHoy > 0 ? '#d97706' : '#15803d', marginTop: 2 }}>
                        {restanteDespuesDeHoy.toLocaleString('es-PE', { maximumFractionDigits: 2 })} L
                      </div>
                    </div>
                  </div>

                  <div style={{ marginTop: 8 }}>
                    <div style={{ width: '100%', height: 6, background: '#e2e8f0', borderRadius: 999, overflow: 'hidden' }}>
                      <div
                        style={{
                          width: `${porcentajeAvanceSemanal}%`,
                          height: '100%',
                          background: porcentajeAvanceSemanal >= 100 ? '#16a34a' : '#0284c7',
                          transition: 'width 0.25s ease',
                        }}
                      />
                    </div>
                  </div>
                </div>

                <div className="responsive-grid-2col" style={{ marginBottom: 14 }}>
                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label style={{ fontWeight: 700, fontSize: 12 }}>
                      2. Litros Totales del Depósito *
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="1"
                      value={litrosTotalesDeposito}
                      onChange={(e) => setLitrosTotalesDeposito(e.target.value)}
                      required
                      placeholder={`Ej. ${restanteAntesDeHoy || cuotaSemanalTotal}`}
                      style={{ width: '100%', padding: '9px 12px', borderRadius: 8, border: '1.5px solid #0284c7', fontWeight: 800, fontSize: 15, color: '#0369a1' }}
                    />
                    <div style={{ display: 'flex', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
                      {cuotaDiariaTotal > 0 && (
                        <button
                          type="button"
                          onClick={() => setLitrosTotalesDeposito(String(cuotaDiariaTotal))}
                          style={{
                            padding: '4px 9px',
                            borderRadius: 999,
                            fontSize: 11,
                            fontWeight: 700,
                            cursor: 'pointer',
                            border: Number(litrosTotalesDeposito) === cuotaDiariaTotal ? '1.5px solid #0284c7' : '1px solid #bae6fd',
                            background: Number(litrosTotalesDeposito) === cuotaDiariaTotal ? '#e0f2fe' : '#f0f9ff',
                            color: '#0369a1',
                          }}
                        >
                          ☀️ Día ({cuotaDiariaTotal.toLocaleString('es-PE')} L)
                        </button>
                      )}
                      {restanteAntesDeHoy > 0 && restanteAntesDeHoy !== cuotaSemanalTotal && (
                        <button
                          type="button"
                          onClick={() => setLitrosTotalesDeposito(String(restanteAntesDeHoy))}
                          style={{
                            padding: '4px 9px',
                            borderRadius: 999,
                            fontSize: 11,
                            fontWeight: 700,
                            cursor: 'pointer',
                            border: Number(litrosTotalesDeposito) === restanteAntesDeHoy ? '1.5px solid #d97706' : '1px solid #fcd34d',
                            background: Number(litrosTotalesDeposito) === restanteAntesDeHoy ? '#fef3c7' : '#fffbeb',
                            color: '#b45309',
                          }}
                        >
                          ⏳ Restante ({restanteAntesDeHoy.toLocaleString('es-PE')} L)
                        </button>
                      )}
                      {['15000', '19000'].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setLitrosTotalesDeposito(preset)}
                          style={{
                            padding: '4px 9px',
                            borderRadius: 999,
                            fontSize: 11,
                            fontWeight: 600,
                            cursor: 'pointer',
                            border: litrosTotalesDeposito === preset ? '1.5px solid #0284c7' : '1px solid #cbd5e1',
                            background: litrosTotalesDeposito === preset ? '#e0f2fe' : '#f8fafc',
                            color: litrosTotalesDeposito === preset ? '#0369a1' : '#475569',
                          }}
                        >
                          {Number(preset) / 1000} m³
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label style={{ fontWeight: 700, fontSize: 12 }}>Fecha de Entrega *</label>
                    <input
                      type="date"
                      value={fechaDeposito}
                      onChange={(e) => handleChangeFechaDepositoWeb(e.target.value)}
                      required
                      style={{ width: '100%', padding: '9px 12px', borderRadius: 8, border: '1px solid #cbd5e1', fontWeight: 600 }}
                    />
                  </div>
                </div>

                {/* LISTA DE BENEFICIARIOS CON OPCIÓN DE DESMARCAR CASOS ESPECIALES */}
                <div style={{ marginBottom: 14 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, flexWrap: 'wrap', gap: 8 }}>
                    <label style={{ fontWeight: 800, fontSize: 12.5, color: '#1e293b' }}>
                      3. Beneficiarios del Sector ({totalMarcados} de {benefsDelSector.length} marcados)
                    </label>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        onClick={() => {
                          const { idsSeleccionados } = obtenerBeneficiariosPendientesSector(beneficiariosList, sectorDeposito, fechaDeposito);
                          setSelectedBenefIdsDeposito(idsSeleccionados);
                          const calc = calcularEstimadoSemanalParaIds(beneficiariosList, idsSeleccionados, fechaDeposito);
                          if (calc.cuotaDiariaTotal > 0) setLitrosTotalesDeposito(String(calc.cuotaDiariaTotal));
                        }}
                        style={{
                          background: '#fef3c7',
                          border: '1px solid #fcd34d',
                          color: '#b45309',
                          padding: '4px 10px',
                          borderRadius: 6,
                          fontSize: 11,
                          fontWeight: 800,
                          cursor: 'pointer',
                        }}
                        title="Marca solo a los beneficiarios que aún no completaron su meta de la semana"
                      >
                        ⏳ Solo Pendientes
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const allIds = benefsDelSector.map((b: any) => Number(b.id));
                          setSelectedBenefIdsDeposito(allIds);
                          const calc = calcularEstimadoSemanalParaIds(beneficiariosList, allIds, fechaDeposito);
                          if (calc.cuotaDiariaTotal > 0) setLitrosTotalesDeposito(String(calc.cuotaDiariaTotal));
                        }}
                        style={{
                          background: '#dcfce7',
                          border: '1px solid #86efac',
                          color: '#166534',
                          padding: '4px 10px',
                          borderRadius: 6,
                          fontSize: 11,
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        ☑ Marcar Todos ({benefsDelSector.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedBenefIdsDeposito([])}
                        style={{
                          background: '#fee2e2',
                          border: '1px solid #fca5a5',
                          color: '#991b1b',
                          padding: '4px 10px',
                          borderRadius: 6,
                          fontSize: 11,
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        ☐ Desmarcar Todos
                      </button>
                    </div>
                  </div>

                  <input
                    type="text"
                    placeholder="🔍 Buscar beneficiario para desmarcar en caso especial (recibe en otro depósito)..."
                    value={searchBenefDeposito}
                    onChange={(e) => setSearchBenefDeposito(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '8px 12px',
                      borderRadius: 8,
                      border: '1px solid #cbd5e1',
                      fontSize: 12,
                      marginBottom: 8,
                    }}
                  />

                  <div
                    style={{
                      maxHeight: 220,
                      overflowY: 'auto',
                      border: '1px solid #cbd5e1',
                      borderRadius: 10,
                      background: '#f8fafc',
                      padding: 6,
                    }}
                  >
                    {benefsFiltrados.length === 0 ? (
                      <div style={{ padding: 16, textAlign: 'center', color: '#64748b', fontSize: 12 }}>
                        No se encontraron beneficiarios con ese criterio en este sector.
                      </div>
                    ) : (
                      benefsFiltrados.map((b: any) => {
                        const bId = Number(b.id);
                        const isChecked = selectedBenefIdsDeposito.includes(bId);
                        const miembrosFam = Math.max(1, Number(b.num_miembros || 1));
                        const litrosFamHoy =
                          isChecked && totalHabitantesSector > 0 && Number(litrosTotalesDeposito || 0) > 0
                            ? Number(((Number(litrosTotalesDeposito) * miembrosFam) / totalHabitantesSector).toFixed(2))
                            : litrosPorBenef;
                        const cuotaSemFam = Number(b.dotacion_semanal_litros || b.litros_sugeridos || miembrosFam * 350);
                        const entregadoPrevioFam = Math.round((entregadoSemanaPorBenefMap.get(bId) || 0) * 100) / 100;
                        const restanteFamTrasHoy = Math.max(
                          0,
                          Math.round((cuotaSemFam - entregadoPrevioFam - (isChecked ? litrosFamHoy : 0)) * 100) / 100
                        );

                        return (
                          <label
                            key={bId}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              padding: '7px 10px',
                              borderRadius: 8,
                              marginBottom: 4,
                              cursor: 'pointer',
                              background: isChecked ? '#ffffff' : '#fef3c7',
                              border: isChecked ? '1px solid #e2e8f0' : '1px solid #fcd34d',
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={() => handleToggleBenefDepositoWeb(bId)}
                                style={{ width: 16, height: 16, accentColor: '#0d9488', cursor: 'pointer' }}
                              />
                              <div>
                                <div style={{ fontSize: 12.5, fontWeight: 700, color: isChecked ? '#0f172a' : '#92400e', textDecoration: isChecked ? 'none' : 'line-through' }}>
                                  {b.nombres_apellidos}
                                </div>
                                <div style={{ fontSize: 11, color: '#64748b' }}>
                                  DNI: {b.dni || 'S/N'} • 👥 {miembrosFam} hab. (Sem: <strong>{cuotaSemFam} L</strong>
                                  {entregadoPrevioFam > 0 ? ` • Previo: ${entregadoPrevioFam} L` : ''}) • {b.direccion || b.sector}
                                </div>
                              </div>
                            </div>
                            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 2 }}>
                              <span
                                style={{
                                  fontSize: 11,
                                  fontWeight: 800,
                                  padding: '2px 8px',
                                  borderRadius: 6,
                                  background: isChecked ? '#ccfbf1' : '#fde68a',
                                  color: isChecked ? '#0f766e' : '#b45309',
                                }}
                              >
                                {isChecked ? `+${litrosFamHoy} Lts hoy` : 'Otro depósito'}
                              </span>
                              {isChecked && (
                                <span
                                  style={{
                                    fontSize: 10,
                                    fontWeight: 700,
                                    color: restanteFamTrasHoy > 0 ? '#b45309' : '#15803d',
                                  }}
                                >
                                  {restanteFamTrasHoy > 0 ? `Resta sem: ${restanteFamTrasHoy} L` : '✅ Sem. cubierta'}
                                </span>
                              )}
                            </div>
                          </label>
                        );
                      })
                    )}
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, marginBottom: 14 }}>
                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label style={{ fontWeight: 700, fontSize: 12 }}>Fotografía del Depósito (Arrastra, Ctrl+V o selecciona)</label>
                    <div
                      onDragOver={(ev) => {
                        ev.preventDefault();
                        setDepositoDragActive(true);
                      }}
                      onDragLeave={() => setDepositoDragActive(false)}
                      onDrop={(ev) => {
                        ev.preventDefault();
                        setDepositoDragActive(false);
                        const dropped = ev.dataTransfer?.files?.[0];
                        if (dropped && dropped.type.startsWith('image/')) {
                          setFotoDepositoFile(dropped);
                        }
                      }}
                      style={{
                        border: depositoDragActive ? '2px dashed #0284c7' : '1.5px dashed #94a3b8',
                        background: depositoDragActive ? '#e0f2fe' : '#f8fafc',
                        borderRadius: 8,
                        padding: '8px 10px',
                        fontSize: 11.5,
                        color: '#334155',
                      }}
                    >
                      {fotoDepositoFile ? (
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                          <span style={{ fontWeight: 700, color: '#059669', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            ✅ {fotoDepositoFile.name}
                          </span>
                          <button
                            type="button"
                            onClick={() => setFotoDepositoFile(null)}
                            style={{ background: '#fee2e2', color: '#dc2626', border: 'none', borderRadius: 5, padding: '2px 7px', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
                          >
                            Quitar
                          </button>
                        </div>
                      ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                          <span style={{ color: '#0369a1', fontWeight: 700 }}>
                            📋 Pega con Ctrl+V o arrastra la foto aquí
                          </span>
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp,image/jpg"
                            onChange={(e) => setFotoDepositoFile(e.target.files?.[0] || null)}
                            style={{ width: '100%', fontSize: 11 }}
                          />
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label style={{ fontWeight: 700, fontSize: 12 }}>Observación (Opcional)</label>
                    <input
                      type="text"
                      value={observacionesDeposito}
                      onChange={(e) => setObservacionesDeposito(e.target.value)}
                      placeholder="Ej. Entrega en reservorio comunal del sector"
                      style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12 }}
                    />
                  </div>
                </div>

                <div className="modal-footer">
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={savingDeposito}
                    onClick={() => setDepositoModalOpen(false)}
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="btn-primary"
                    disabled={savingDeposito || totalMarcados === 0}
                    style={{ background: '#0d9488', borderColor: '#0d9488', fontWeight: 800 }}
                  >
                    {savingDeposito
                      ? '⏳ Registrando entregas...'
                      : `✅ Registrar Entrega (${totalMarcados} benef. • ${litrosPorBenef} Lts c/u)`}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* MODAL RESUMEN DE CIERRE DE JORNADA (SUGERENCIA 4 WEB) */}
      {cierreModalOpen && (() => {
        const fechaBase = selectedFecha || hoyIso;
        const entregasJornada = selectedFecha
          ? filtered
          : entregas.filter((e) => (e.fecha_captura || e.fecha_hora || '').slice(0, 10) === hoyIso);
        const listaUsada = entregasJornada.length > 0 ? entregasJornada : filtered;
        const etiquetaJornada = entregasJornada.length > 0 ? `Jornada ${fechaBase}` : ' Consolidado Filtrado';

        const totalLitrosCierre = Math.round(
          listaUsada.reduce((acc, e) => acc + Number(e.litros_entregados || 0), 0) * 100
        ) / 100;
        const viajesEstimadosCierre = totalLitrosCierre > 0 ? Math.max(1, Math.ceil(totalLitrosCierre / 19000)) : 0;

        const entregasDom = listaUsada.filter(
          (e) => !e.lote_deposito_id && !String(e.local_id || '').startsWith('dep-')
        );
        const entregasDep = listaUsada.filter(
          (e) => !!e.lote_deposito_id || String(e.local_id || '').startsWith('dep-')
        );
        const litrosDom = Math.round(entregasDom.reduce((acc, e) => acc + Number(e.litros_entregados || 0), 0) * 100) / 100;
        const litrosDep = Math.round(entregasDep.reduce((acc, e) => acc + Number(e.litros_entregados || 0), 0) * 100) / 100;

        const porSectorMap = new Map<string, { count: number; litros: number }>();
        for (const e of listaUsada) {
          const sec = (e.sector || e.zona || 'General').trim();
          const prev = porSectorMap.get(sec) || { count: 0, litros: 0 };
          porSectorMap.set(sec, {
            count: prev.count + 1,
            litros: Math.round((prev.litros + Number(e.litros_entregados || 0)) * 100) / 100,
          });
        }

        return (
          <div className="modal-overlay" onClick={() => setCierreModalOpen(false)}>
            <div className="modal-content" style={{ maxWidth: 620 }} onClick={(e) => e.stopPropagation()}>
              <div className="modal-header">
                <div>
                  <h2 style={{ margin: 0 }}>✅ Acta Resumen de Cierre de Jornada</h2>
                  <span style={{ fontSize: 12, color: '#64748b', fontWeight: 600 }}>{etiquetaJornada} • EPS Moyobamba</span>
                </div>
                <button className="close-btn" onClick={() => setCierreModalOpen(false)}>✕</button>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10, marginBottom: 14 }}>
                <div style={{ background: '#f0f9ff', border: '1px solid #bae6fd', borderRadius: 12, padding: 12 }}>
                  <div style={{ fontSize: 10.5, fontWeight: 700, color: '#0369a1' }}>VOLUMEN TOTAL</div>
                  <div style={{ fontSize: 18, fontWeight: 800, color: '#0284c7', marginTop: 2 }}>
                    {totalLitrosCierre.toLocaleString('es-PE', { maximumFractionDigits: 2 })} L
                  </div>
                  <div style={{ fontSize: 11, color: '#0369a1' }}>{(totalLitrosCierre / 1000).toFixed(2)} m³</div>
                </div>

                <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 12, padding: 12 }}>
                  <div style={{ fontSize: 10.5, fontWeight: 700, color: '#15803d' }}>FAMILIAS ATENDIDAS</div>
                  <div style={{ fontSize: 18, fontWeight: 800, color: '#166534', marginTop: 2 }}>
                    {listaUsada.length}
                  </div>
                  <div style={{ fontSize: 11, color: '#15803d' }}>100% sincronizadas</div>
                </div>

                <div style={{ background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: 12, padding: 12 }}>
                  <div style={{ fontSize: 10.5, fontWeight: 700, color: '#475569' }}>VIAJES DE CISTERNA</div>
                  <div style={{ fontSize: 18, fontWeight: 800, color: '#0f172a', marginTop: 2 }}>
                    {viajesEstimadosCierre} Viaje(s)
                  </div>
                  <div style={{ fontSize: 11, color: '#64748b' }}>Base 19 m³ / viaje</div>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 14 }}>
                <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 12, padding: 12 }}>
                  <div style={{ fontSize: 11, fontWeight: 800, color: '#334155' }}>🏠 Entrega en Domicilio</div>
                  <div style={{ fontSize: 15, fontWeight: 800, color: '#0f172a', marginTop: 4 }}>
                    {litrosDom.toLocaleString('es-PE', { maximumFractionDigits: 2 })} L ({entregasDom.length} fam.)
                  </div>
                </div>
                <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 12, padding: 12 }}>
                  <div style={{ fontSize: 11, fontWeight: 800, color: '#0f766e' }}>🚰 Depósito por Sector</div>
                  <div style={{ fontSize: 15, fontWeight: 800, color: '#0d9488', marginTop: 4 }}>
                    {litrosDep.toLocaleString('es-PE', { maximumFractionDigits: 2 })} L ({entregasDep.length} fam.)
                  </div>
                </div>
              </div>

              <div style={{ marginBottom: 14 }}>
                <div style={{ fontSize: 12, fontWeight: 800, color: '#1e293b', marginBottom: 8 }}>
                  Desglose por Sector Atendido ({porSectorMap.size})
                </div>
                <div style={{ maxHeight: 180, overflowY: 'auto', border: '1px solid #e2e8f0', borderRadius: 10, background: '#f8fafc', padding: 8 }}>
                  {Array.from(porSectorMap.entries()).map(([sec, datos]) => (
                    <div
                      key={sec}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '7px 10px',
                        background: '#ffffff',
                        borderRadius: 8,
                        border: '1px solid #e2e8f0',
                        marginBottom: 4,
                      }}
                    >
                      <span style={{ fontSize: 12.5, fontWeight: 700, color: '#0f172a' }}>📍 {sec}</span>
                      <span style={{ fontSize: 12, fontWeight: 800, color: '#0284c7' }}>
                        {datos.litros.toLocaleString('es-PE', { maximumFractionDigits: 2 })} L ({datos.count} fam.)
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', gap: 8 }}>
                  <a
                    href={`${API_BASE_URL}/api/v1/entregas/export-pdf${queryString}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-secondary"
                    style={{ textDecoration: 'none', color: '#0369a1', borderColor: '#bae6fd', background: '#f0f9ff', fontWeight: 700 }}
                  >
                    📄 Descargar Acta PDF
                  </a>
                  <a
                    href={`${API_BASE_URL}/api/v1/entregas/export-excel${queryString}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-secondary"
                    style={{ textDecoration: 'none', color: '#15803d', borderColor: '#bbf7d0', background: '#f0fdf4', fontWeight: 700 }}
                  >
                    📊 Exportar Excel
                  </a>
                </div>
                <button className="btn-primary" onClick={() => setCierreModalOpen(false)} style={{ background: '#16a34a', borderColor: '#16a34a' }}>
                  Listo
                </button>
              </div>
            </div>
          </div>
        );
      })()}
      {/* MODAL SUBIR FOTO POR SECTOR Y FECHA (TODO EL DÍA DE UN SECTOR) */}
      {fotoSectorModalOpen && (
        <div className="modal-overlay" onClick={() => !uploadingFotoSector && setFotoSectorModalOpen(false)}>
          <div
            className="modal-content"
            style={{ maxWidth: 540, width: '95%' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <div>
                <h2 style={{ margin: 0, fontSize: 17 }}>📸 Subir Foto por Sector y Día</h2>
                <p style={{ margin: '2px 0 0', fontSize: 12, color: '#64748b' }}>
                  Asigna una sola fotografía a todas las entregas de un sector en la fecha elegida.
                </p>
              </div>
              <button className="close-btn" onClick={() => !uploadingFotoSector && setFotoSectorModalOpen(false)}>✕</button>
            </div>

            <form onSubmit={handleSubmitFotoSectorDia}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 12 }}>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label style={{ fontWeight: 700, fontSize: 12 }}>1. Sector *</label>
                  <select
                    value={fotoSectorNombre}
                    onChange={(e) => setFotoSectorNombre(e.target.value)}
                    required
                    style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontWeight: 700, fontSize: 12.5 }}
                  >
                    {Array.from(
                      new Set([
                        'SOL DE INDAÑE',
                        'SANTIAGO 8 VALLES',
                        'LOS EUCALIPTOS',
                        'BRISAS DEL MAYO',
                        'SAN BORJA',
                        'SAN LORENZO',
                        ...entregas.map((e) => (e.sector || '').trim().toUpperCase()).filter(Boolean),
                      ])
                    ).map((sec) => (
                      <option key={sec} value={sec}>{sec}</option>
                    ))}
                  </select>
                </div>

                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label style={{ fontWeight: 700, fontSize: 12 }}>2. Fecha (Día / Mes / Año) *</label>
                  <input
                    type="date"
                    value={fotoSectorFecha}
                    onChange={(e) => setFotoSectorFecha(e.target.value)}
                    required
                    style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontWeight: 700, fontSize: 12.5 }}
                  />
                </div>
              </div>

              <input
                ref={fotoSectorInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/jpg"
                style={{ display: 'none' }}
                onChange={(e) => selectFotoSectorFile(e.target.files?.[0] || null)}
              />

              {/* Zona interactiva Pegar (Ctrl+V) / Arrastrar / Clic */}
              <div
                onDragOver={(ev) => {
                  ev.preventDefault();
                  setFotoSectorDragActive(true);
                }}
                onDragLeave={() => setFotoSectorDragActive(false)}
                onDrop={(ev) => {
                  ev.preventDefault();
                  setFotoSectorDragActive(false);
                  const dropped = ev.dataTransfer?.files?.[0];
                  if (dropped) selectFotoSectorFile(dropped);
                }}
                onClick={() => !uploadingFotoSector && fotoSectorInputRef.current?.click()}
                style={{
                  border: fotoSectorDragActive ? '2.5px dashed #7c3aed' : '2px dashed #cbd5e1',
                  background: fotoSectorDragActive ? '#f5f3ff' : '#0f172a',
                  borderRadius: 12,
                  padding: 14,
                  minHeight: 190,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  textAlign: 'center',
                  cursor: 'pointer',
                  marginBottom: 12,
                  transition: 'all 0.15s ease',
                }}
              >
                {fotoSectorPreviewUrl ? (
                  <>
                    <img
                      src={fotoSectorPreviewUrl}
                      alt="Vista previa sector"
                      style={{ maxWidth: '100%', maxHeight: 240, borderRadius: 8, objectFit: 'contain' }}
                    />
                    <span style={{ marginTop: 8, fontSize: 11.5, color: '#a7f3d0', fontWeight: 700 }}>
                      ✅ {fotoSectorFile?.name} (clic para cambiar o Ctrl+V para reemplazar)
                    </span>
                  </>
                ) : (
                  <div style={{ color: '#e2e8f0' }}>
                    <div style={{ fontSize: 32, marginBottom: 6 }}>{fotoSectorDragActive ? '📥' : '📋'}</div>
                    <strong style={{ display: 'block', fontSize: 14, color: '#c4b5fd' }}>
                      {fotoSectorDragActive ? 'Suelta la foto aquí' : 'Pega la imagen con Ctrl + V o arrástrala aquí'}
                    </strong>
                    <span style={{ fontSize: 12, color: '#94a3b8' }}>
                      O haz clic en este recuadro para seleccionar una foto desde tu PC
                    </span>
                  </div>
                )}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 14 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#334155', fontWeight: 600, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={estamparMembrete}
                    onChange={(e) => setEstamparMembrete(e.target.checked)}
                  />
                  Estampar membrete oficial GPS / EPS Moyobamba (Sector + Fecha + Volumen)
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#334155', fontWeight: 600, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={fotoSectorSoloSinFoto}
                    onChange={(e) => setFotoSectorSoloSinFoto(e.target.checked)}
                  />
                  Solo completar entregas que aún no tienen foto (no reemplazar fotos ya subidas)
                </label>
              </div>

              <div className="modal-footer">
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={uploadingFotoSector}
                  onClick={() => setFotoSectorModalOpen(false)}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={uploadingFotoSector || !fotoSectorFile}
                  style={{ background: '#7c3aed', borderColor: '#7c3aed', fontWeight: 800 }}
                >
                  {uploadingFotoSector ? '⏳ Aplicando al sector...' : '✅ Aplicar Foto a Todo el Sector'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL REGULARIZACIÓN HISTÓRICA DE ENTREGAS Y REVERSIÓN */}
      <RegularizarHistoricoModal
        isOpen={regularizarModalOpen}
        onClose={() => setRegularizarModalOpen(false)}
        onCompleted={fetchEntregas}
      />
    </Layout>
  );
}
