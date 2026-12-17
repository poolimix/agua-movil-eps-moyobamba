import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  StyleSheet,
  TouchableOpacity,
  Alert,
  ScrollView,
  ActivityIndicator,
  Image,
  Modal,
  KeyboardAvoidingView,
  Platform,
  Keyboard,
  RefreshControl,
  AppState,
} from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import SignatureScreen, { SignatureViewRef } from 'react-native-signature-canvas';
import { WebView } from 'react-native-webview';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import * as FileSystem from 'expo-file-system/legacy';
import * as Location from 'expo-location';
import { getDatabase } from '../database/schema';
import { syncData, autoRecoverPendingSync } from '../services/SyncService';
import { BACKEND_URL } from '../config/api';
import AppUpdateModal from '../components/AppUpdateModal';

// Regla de Negocio Oficial EPS Moyobamba - Abastecimiento Periódico Semanal
const DOTACION_POR_HABITANTE = 50; // 50 Litros diarios por persona (Norma SUNASS / MVCS)
const DIAS_ENTREGA_SEMANAL = 7; // Ciclo de entrega periódica semanal (7 días)
const DOTACION_SEMANAL_POR_HABITANTE = DOTACION_POR_HABITANTE * DIAS_ENTREGA_SEMANAL; // 350 Litros semanales por habitante
const PROGRAMACION_ACTUAL_ID = 1;

const formatLocalIsoDate = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const crearDiaDesdeFechaIso = (fechaIso: string) => {
  const clean = String(fechaIso || '').slice(0, 10);
  const parts = clean.split('-');
  if (parts.length !== 3) return null;
  const y = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10);
  const dayN = parseInt(parts[2], 10);
  if (isNaN(y) || isNaN(m) || isNaN(dayN) || m < 1 || m > 12 || dayN < 1 || dayN > 31) return null;
  const d = new Date(y, m - 1, dayN, 12, 0, 0);
  if (isNaN(d.getTime()) || d.getFullYear() !== y || d.getMonth() !== m - 1 || d.getDate() !== dayN) return null;

  const hoy = new Date();
  const esHoy = d.toDateString() === hoy.toDateString();
  const nombres = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
  const cortos = ['DOM', 'LUN', 'MAR', 'MIÉ', 'JUE', 'VIE', 'SÁB'];
  const dow = d.getDay();
  const idLun = dow === 0 ? 6 : dow - 1;
  const mesCorto = d.toLocaleString('es-PE', { month: 'short' }).replace('.', '');

  return {
    id: idLun,
    codigo: cortos[dow],
    nombre: nombres[dow],
    diaNum: dayN,
    fechaIso: formatLocalIsoDate(d),
    fechaCorta: `${dayN} ${mesCorto}`,
    fechaDisplay: `${nombres[dow]} ${dayN}/${m < 10 ? '0' + m : m}/${y}`,
    esHoy,
  };
};

// Generador de los 7 días de cualquier semana (weekOffset = 0 actual, -1 anterior, etc.)
export const getDiasCicloSemanal = (weekOffset: number = 0) => {
  const hoy = new Date();
  const dayOfWeek = hoy.getDay(); // 0 = Domingo, 1 = Lunes, ..., 6 = Sábado
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;

  const lunes = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() + diffToMonday + weekOffset * 7, 12, 0, 0);

  const nombres = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
  const cortos = ['LUN', 'MAR', 'MIÉ', 'JUE', 'VIE', 'SÁB', 'DOM'];

  return [0, 1, 2, 3, 4, 5, 6].map((i) => {
    const d = new Date(lunes.getFullYear(), lunes.getMonth(), lunes.getDate() + i, 12, 0, 0);
    const esHoy = d.toDateString() === hoy.toDateString();
    const diaNum = d.getDate();
    const mesNum = d.getMonth() + 1;
    const mesCorto = d.toLocaleString('es-PE', { month: 'short' }).replace('.', '');
    const fechaIso = formatLocalIsoDate(d);
    const fechaCorta = `${diaNum} ${mesCorto}`;

    return {
      id: i,
      codigo: cortos[i],
      nombre: nombres[i],
      diaNum,
      fechaIso,
      fechaCorta,
      fechaDisplay: `${nombres[i]} ${diaNum}/${mesNum < 10 ? '0' + mesNum : mesNum}/${d.getFullYear()}`,
      esHoy,
    };
  });
};

export const getFechaLarga = (dia: any) => {
  if (!dia) return 'Hoy';
  const meses = [
    'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
    'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
  ];
  if (dia.fechaIso) {
    const parts = String(dia.fechaIso).split('-');
    if (parts.length === 3) {
      const anio = parts[0];
      const mesIdx = parseInt(parts[1], 10) - 1;
      const diaN = parseInt(parts[2], 10);
      return `${dia.nombre}, ${diaN < 10 ? '0' + diaN : diaN} de ${meses[mesIdx] || ''} ${anio}`;
    }
  }
  return dia.fechaDisplay || `${dia.nombre} ${dia.fechaCorta}`;
};

export const formatHoraEntrega = (fechaStr?: string) => {
  if (!fechaStr) return '--:--';
  try {
    const d = new Date(fechaStr.replace(' ', 'T'));
    if (isNaN(d.getTime())) return fechaStr.slice(11, 16) || '--:--';
    return d.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit', hour12: true });
  } catch (_) {
    return '--:--';
  }
};

interface RepartoScreenProps {
  user?: any;
  onLogout?: () => void;
}

export default function RepartoScreen({ user, onLogout }: RepartoScreenProps) {
  const [dni, setDni] = useState('');
  const [beneficiario, setBeneficiario] = useState<any>(null);
  const [valeCodigo, setValeCodigo] = useState<string | null>(null);
  const [litrosEntregar, setLitrosEntregar] = useState('350');
  const [cuotaTotal, setCuotaTotal] = useState(350);
  const [entregadoPrevio, setEntregadoPrevio] = useState(0);

  // Selector de Día de Reparto (permite semana actual, semanas anteriores y cualquier fecha pasada)
  const [weekOffset, setWeekOffset] = useState<number>(0);
  const [fechaManualInput, setFechaManualInput] = useState<string>('');
  const [diasSemana, setDiasSemana] = useState(() => getDiasCicloSemanal(0));
  const [diaSeleccionado, setDiaSeleccionado] = useState<any>(() => {
    const list = getDiasCicloSemanal(0);
    return list.find((d) => d.esHoy) || list[0];
  });
  const [diaPickerModalVisible, setDiaPickerModalVisible] = useState(false);

  const cambiarSemanaReparto = (nextOffset: number) => {
    setWeekOffset(nextOffset);
    const nuevaLista = getDiasCicloSemanal(nextOffset);
    setDiasSemana(nuevaLista);
    if (nextOffset === 0) {
      setDiaSeleccionado(nuevaLista.find((d) => d.esHoy) || nuevaLista[0]);
    }
  };

  const aplicarFechaManualReparto = () => {
    const raw = fechaManualInput.trim();
    if (!raw) return;
    let iso = '';
    const dmy = raw.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
    const ymd = raw.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
    if (dmy) {
      iso = `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
    } else if (ymd) {
      iso = `${ymd[1]}-${ymd[2].padStart(2, '0')}-${ymd[3].padStart(2, '0')}`;
    }
    const diaObj = crearDiaDesdeFechaIso(iso);
    if (!diaObj) {
      Alert.alert('Fecha inválida', 'Ingrese la fecha en formato DD/MM/AAAA (ejemplo: 03/12/2026).');
      return;
    }
    // Calcular offset semanal respecto al lunes actual para mostrar también su semana completa
    const hoy = new Date();
    const hoyDow = hoy.getDay();
    const lunesHoy = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() + (hoyDow === 0 ? -6 : 1 - hoyDow), 12, 0, 0);
    const targetParts = diaObj.fechaIso.split('-').map((n) => parseInt(n, 10));
    const targetDate = new Date(targetParts[0], targetParts[1] - 1, targetParts[2], 12, 0, 0);
    const targetDow = targetDate.getDay();
    const lunesTarget = new Date(targetDate.getFullYear(), targetDate.getMonth(), targetDate.getDate() + (targetDow === 0 ? -6 : 1 - targetDow), 12, 0, 0);
    const diffWeeks = Math.round((lunesTarget.getTime() - lunesHoy.getTime()) / (7 * 24 * 60 * 60 * 1000));

    setWeekOffset(diffWeeks);
    setDiasSemana(getDiasCicloSemanal(diffWeeks));
    setDiaSeleccionado(diaObj);
    setFechaManualInput('');
    setDiaPickerModalVisible(false);
  };
  const [saldoPendiente, setSaldoPendiente] = useState(350);
  const [tieneEntregaPrevia, setTieneEntregaPrevia] = useState(false);
  const [hasSignature, setHasSignature] = useState(false);
  const [showSignaturePad, setShowSignaturePad] = useState(false);
  const [qrScannerVisible, setQrScannerVisible] = useState(false);
  const [searching, setSearching] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [updateModalVisible, setUpdateModalVisible] = useState(false);
  const [, requestCameraPermission] = useCameraPermissions();
  
  // Photo Evidence State & Fehaciencia GPS
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [photoPreviewVisible, setPhotoPreviewVisible] = useState(false);
  const [tempPhotoUri, setTempPhotoUri] = useState<string | null>(null);
  const [photoTimestamp, setPhotoTimestamp] = useState<string>('');
  const [photoGpsCoords, setPhotoGpsCoords] = useState<{ lat: string; lng: string; acc: string } | null>(null);

  // GPS Location State
  const [location, setLocation] = useState<Location.LocationObject | null>(null);
  const [locationLoading, setLocationLoading] = useState(false);

  // Cisternas & Conductores State
  const [cisternas, setCisternas] = useState<any[]>([]);
  const [conductores, setConductores] = useState<any[]>([]);
  const [selectedCisternaId, setSelectedCisternaId] = useState<number | null>(null);
  const [selectedConductorId, setSelectedConductorId] = useState<number | null>(null);

  // Quality Control State (Cloro & Turbiedad) - Regla TDR: Mínimo 2 Controles (Carga y Ruta)
  const [calidadModalVisible, setCalidadModalVisible] = useState(false);
  const [cloroPpm, setCloroPpm] = useState('1.20');
  const [turbiedadNtu, setTurbiedadNtu] = useState('1.40');
  const [aspectoCalidad, setAspectoCalidad] = useState('Límpido / Incoloro');
  const [etapaControl, setEtapaControl] = useState<'CARGA' | 'RUTA' | 'ADICIONAL'>('CARGA');
  const [sectorCalidad, setSectorCalidad] = useState('SOL DE INDAÑE');
  const calidadScrollRef = useRef<ScrollView>(null);
  const [systemConfig, setSystemConfig] = useState<any>({
    dotacion_diaria_litros: 50,
    dias_entrega_semanal: 7,
    turbiedad_max_ntu: 5.0,
    cloro_min_ppm: 0.5,
    cloro_max_ppm: 2.0
  });

  // Navigation Tab State (Inicia en 'PROGRAMACION' para que el conductor vea su jornada asignada)
  const [activeTab, setActiveTab] = useState<'PROGRAMACION' | 'BENEFICIARIOS' | 'REPARTO'>('PROGRAMACION');
  const [programaciones, setProgramaciones] = useState<any[]>([]);
  const [selectedProg, setSelectedProg] = useState<any | null>(null);
  const [loadingProg, setLoadingProg] = useState(false);

  // Beneficiarios asignados al sector programado
  const [beneficiariosSector, setBeneficiariosSector] = useState<any[]>([]);
  const [loadingBeneficiarios, setLoadingBeneficiarios] = useState(false);
  const [filtroBeneficiario, setFiltroBeneficiario] = useState('');
  const [filtroEstadoBenef, setFiltroEstadoBenef] = useState<'TODOS' | 'PENDIENTES' | 'ATENDIDOS'>('TODOS');
  const [sectorSeleccionado, setSectorSeleccionado] = useState<string>('TODOS');
  const [beneficiariosPage, setBeneficiariosPage] = useState(1);
  const BENEFICIARIOS_PAGE_SIZE = 15;
  const [coincidenciasModalVisible, setCoincidenciasModalVisible] = useState(false);
  const [coincidenciasResultados, setCoincidenciasResultados] = useState<any[]>([]);

  // Estado para Entrega Completa en Depósito Único por Sector
  const [depositoModalVisible, setDepositoModalVisible] = useState(false);
  const [sectorDeposito, setSectorDeposito] = useState<string>('SOL DE INDAÑE');
  const [litrosTotalesDeposito, setLitrosTotalesDeposito] = useState<string>('15000');
  const [selectedBenefIdsDeposito, setSelectedBenefIdsDeposito] = useState<number[]>([]);
  const [filtroBusquedaDeposito, setFiltroBusquedaDeposito] = useState<string>('');
  const [fotoDepositoUri, setFotoDepositoUri] = useState<string | null>(null);
  const [savingDeposito, setSavingDeposito] = useState(false);

  // Entregas registradas hoy / jornada seleccionada
  const [entregasDelDia, setEntregasDelDia] = useState<any[]>([]);
  const [loadingEntregasDia, setLoadingEntregasDia] = useState(false);
  const [modalEntregasDiaVisible, setModalEntregasDiaVisible] = useState(false);
  const [filtroModalEntregas, setFiltroModalEntregas] = useState('');
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Sugerencia 1, 2 y 4: Reparto Continuo, Control de Viajes de Cisterna y Cierre de Jornada
  const [viajeActual, setViajeActual] = useState<number>(1);
  const [ultimaEntregaResumen, setUltimaEntregaResumen] = useState<{
    nombre: string;
    litros: number;
    hora: string;
  } | null>(null);
  const [cierreJornadaModalVisible, setCierreJornadaModalVisible] = useState<boolean>(false);
  const [jornadaCerradaHoy, setJornadaCerradaHoy] = useState<boolean>(false);

  const formatDiasSemana = (dias?: string) => {
    if (!dias) return 'Lunes a Viernes';
    const partes = dias.split(',').map((d) => d.trim()).filter(Boolean);
    if (partes.length >= 7) return 'Lunes a Domingo (Diario)';
    if (
      partes.length >= 5 &&
      partes.some(d => d.toLowerCase().includes('lunes')) &&
      partes.some(d => d.toLowerCase().includes('viernes')) &&
      !partes.some(d => d.toLowerCase().includes('sáb') || d.toLowerCase().includes('sab')) &&
      !partes.some(d => d.toLowerCase().includes('dom'))
    ) {
      return 'Lunes a Viernes';
    }
    return partes.map((d) => {
      const t = d.toLowerCase();
      if (t.startsWith('lun')) return 'Lun';
      if (t.startsWith('mar')) return 'Mar';
      if (t.startsWith('mi')) return 'Mié';
      if (t.startsWith('jue')) return 'Jue';
      if (t.startsWith('vie')) return 'Vie';
      if (t.startsWith('s')) return 'Sáb';
      if (t.startsWith('d')) return 'Dom';
      return d;
    }).join(', ');
  };

  // Scroll lock for signature pad & keyboard auto-scroll
  const [scrollEnabled, setScrollEnabled] = useState(true);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [searchCardY, setSearchCardY] = useState(0);
  const [progBenefCardY, setProgBenefCardY] = useState(0);
  const [beneficiaryCardY, setBeneficiaryCardY] = useState(0);

  const signatureRef = useRef<SignatureViewRef>(null);
  const scrollViewRef = useRef<ScrollView>(null);
  const depositoScrollRef = useRef<ScrollView>(null);
  const activeScrollTargetRef = useRef<{ type: 'MAIN' | 'CALIDAD' | 'DEPOSITO'; y: number } | null>(null);

  const executeScrollTarget = (target: { type: 'MAIN' | 'CALIDAD' | 'DEPOSITO'; y: number } | null) => {
    if (!target) return;
    const ref =
      target.type === 'CALIDAD'
        ? calidadScrollRef.current
        : target.type === 'DEPOSITO'
        ? depositoScrollRef.current
        : scrollViewRef.current;
    if (!ref) return;
    ref.scrollTo({ y: Math.max(0, target.y), animated: true });
  };

  const focusScrollTo = (type: 'MAIN' | 'CALIDAD' | 'DEPOSITO', y: number) => {
    const target = { type, y };
    activeScrollTargetRef.current = target;
    executeScrollTarget(target);
    setTimeout(() => executeScrollTarget(target), 120);
    setTimeout(() => executeScrollTarget(target), 280);
  };

  // Listener para medir en tiempo real la altura del teclado y re-posicionar automáticamente el campo enfocado
  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const showSub = Keyboard.addListener(showEvent, (e) => {
      setKeyboardHeight(e.endCoordinates.height);
      if (activeScrollTargetRef.current) {
        setTimeout(() => executeScrollTarget(activeScrollTargetRef.current), 40);
        setTimeout(() => executeScrollTarget(activeScrollTargetRef.current), 180);
      }
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardHeight(0);
      activeScrollTargetRef.current = null;
    });

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  useEffect(() => {
    (async () => {
      try {
        await fetchGpsLocation();
        await loadCisternasAndConductores();
        await loadProgramaciones();
        await loadSystemConfig();
        await loadEntregasDelDia();
        // Auto-recuperación y sincronización automática al iniciar la App (incluye purgado de eliminaciones Web)
        const rec = await autoRecoverPendingSync();
        const syncInit = await syncData(false);
        await loadEntregasDelDia();
        if (rec.recoveredCount > 0 || syncInit.syncedCount > 0 || syncInit.success) {
          if (selectedProg?.id) {
            loadBeneficiariosSector(selectedProg.id).catch(() => {});
          }
        }
      } catch (initErr) {
        console.warn('Error inicializando pantalla de reparto:', initErr);
      } finally {
        setIsSyncing(false);
      }
    })();

    // Auto-Sincronización Inteligente en Segundo Plano:
    // 1. Cuando el celular recupera señal de internet (4G/WiFi)
    const netUnsub = NetInfo.addEventListener((state) => {
      if (state.isConnected) {
        syncData(false)
          .then((res) => {
            if (res.syncedCount > 0) {
              loadEntregasDelDia().catch(() => {});
            }
          })
          .catch(() => {});
      }
    });

    // 2. Cuando el operador vuelve a abrir la app desde segundo plano
    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        syncData(false)
          .then((res) => {
            if (res.syncedCount > 0) {
              loadEntregasDelDia().catch(() => {});
            }
          })
          .catch(() => {});
      }
    });

    // 3. Intervalo periódico cada 45 segundos para garantizar que ninguna entrega quede sin subir
    const autoSyncTimer = setInterval(() => {
      syncData(false)
        .then((res) => {
          if (res.syncedCount > 0) {
            loadEntregasDelDia().catch(() => {});
          }
        })
        .catch(() => {});
    }, 45000);

    return () => {
      netUnsub();
      appStateSub.remove();
      clearInterval(autoSyncTimer);
    };
  }, []);

  // Recargar entregas cada vez que se cambie la jornada o día seleccionado
  useEffect(() => {
    if (diaSeleccionado?.fechaIso) {
      loadEntregasDelDia(diaSeleccionado.fechaIso);
    }
  }, [diaSeleccionado?.fechaIso]);

  const loadSystemConfig = async () => {
    try {
      const res = await fetch(`${BACKEND_URL}/configuracion`);
      if (res.ok) {
        const json = await res.json();
        if (json?.config) {
          setSystemConfig({
            dotacion_diaria_litros: Number(json.config.dotacion_diaria_litros) || 50,
            dias_entrega_semanal: Number(json.config.dias_entrega_semanal) || 7,
            turbiedad_max_ntu: Number(json.config.turbiedad_max_ntu) || 5.0,
            cloro_min_ppm: Number(json.config.cloro_min_ppm) || 0.5,
            cloro_max_ppm: Number(json.config.cloro_max_ppm) || 2.0
          });
        }
      }
    } catch (_) {}
  };

  const loadProgramaciones = async () => {
    try {
      setLoadingProg(true);
      const res = await fetch(`${BACKEND_URL}/programaciones`);
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) {
          const userEmail = (user?.email || '').trim().toLowerCase();
          const userRol = String(user?.rol || '').toUpperCase();

          let filteredProgs = data;

          if (userRol === 'CONDUCTOR') {
            filteredProgs = data.filter((p: any) => 
              (p.conductor_email && p.conductor_email.toLowerCase() === userEmail) ||
              (user?.personal_id && p.conductor_id === user.personal_id) ||
              (user?.nombres && p.conductor_nombre && p.conductor_nombre.toLowerCase().includes(user.nombres.toLowerCase().split(' ')[0]))
            );
          } else if (userRol === 'GESTOR_ENTREGA' || userRol === 'AYUDANTE') {
            filteredProgs = data.filter((p: any) => {
              // 1. Gestor principal
              const matchEmailPrincipal = p.ayudante_email && p.ayudante_email.toLowerCase() === userEmail;
              const matchIdPrincipal = user?.personal_id && p.ayudante_id === user.personal_id;
              const matchNombrePrincipal = user?.nombres && p.ayudante_nombre && p.ayudante_nombre.toLowerCase().includes(user.nombres.toLowerCase().split(' ')[0]);

              // 2. Gestores de entrega adicionales (soporte para múltiples gestores por programación)
              let matchGestorAdicional = false;
              if (user?.personal_id && p.gestores_ids) {
                const idsArray = String(p.gestores_ids).split(',').map((id: string) => parseInt(id.trim(), 10));
                if (idsArray.includes(Number(user.personal_id))) {
                  matchGestorAdicional = true;
                }
              }
              if (!matchGestorAdicional && Array.isArray(p.gestores_adicionales)) {
                matchGestorAdicional = p.gestores_adicionales.some((g: any) =>
                  (userEmail && g.email && g.email.toLowerCase() === userEmail) ||
                  (user?.personal_id && Number(g.id) === Number(user.personal_id))
                );
              }

              return matchEmailPrincipal || matchIdPrincipal || matchNombrePrincipal || matchGestorAdicional;
            });
          }

          // Si el filtro por rol de usuario no encuentra una asignación específica, usar las programaciones activas del día
          if (filteredProgs.length === 0 && data.length > 0) {
            filteredProgs = data;
          }

          setProgramaciones(filteredProgs);
          if (filteredProgs.length > 0) {
            setSelectedProg(filteredProgs[0]);
            if (filteredProgs[0].cisterna_id) setSelectedCisternaId(filteredProgs[0].cisterna_id);
            if (filteredProgs[0].conductor_id) setSelectedConductorId(filteredProgs[0].conductor_id);
            loadBeneficiariosSector(filteredProgs[0].id);
          } else {
            setSelectedProg(null);
          }
        }
      }
    } catch (e) {
      console.log('Error cargando programaciones:', e);
    } finally {
      setLoadingProg(false);
    }
  };

  const loadBeneficiariosSector = async (progId?: number): Promise<any[]> => {
    const id = progId || selectedProg?.id;
    if (!id) return beneficiariosSector;
    setLoadingBeneficiarios(true);
    try {
      const res = await fetch(`${BACKEND_URL}/programaciones/${id}/beneficiarios`);
      if (res.ok) {
        const json = await res.json();
        const lista = json.data || json.beneficiarios || (Array.isArray(json) ? json : []);
        if (Array.isArray(lista) && lista.length > 0) {
          // Sumar entregas locales de esta semana que aún NO se suben al servidor,
          // para que sector e individual vean exactamente el mismo acumulado semanal.
          const pendientesMap = new Map<number, number>();
          try {
            const dbP = await getDatabase();
            const hoyRef = new Date();
            const diffLunes = (hoyRef.getDay() + 6) % 7;
            const lunes = new Date(hoyRef.getFullYear(), hoyRef.getMonth(), hoyRef.getDate() - diffLunes);
            const domingo = new Date(lunes.getFullYear(), lunes.getMonth(), lunes.getDate() + 6);
            const toIso = (d: Date) =>
              `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
            const fechaExpr = `COALESCE(fecha_asignada, substr(COALESCE(fecha_captura, fecha_hora, ''), 1, 10))`;
            const pendRows: any[] = await dbP.getAllAsync(
              `SELECT beneficiario_id, COALESCE(SUM(litros_entregados), 0) as total FROM entregas_agua
               WHERE (sincronizado = 0 OR sync_status != 'SYNCED')
                 AND ${fechaExpr} >= ? AND ${fechaExpr} <= ?
               GROUP BY beneficiario_id`,
              [toIso(lunes), toIso(domingo)]
            );
            for (const r of pendRows || []) {
              pendientesMap.set(Number(r.beneficiario_id), parseFloat(r.total || '0') || 0);
            }
          } catch (_) {}

          const normalizados = lista.map((b: any) => {
            const miembros = Number(b.num_miembros || 1);
            const servidorSem = Number(b.litros_entregados_semana || b.litros_esta_semana || 0);
            const pendSem = pendientesMap.get(Number(b.id)) || 0;
            const cuotaSem = Number(b.cuota_semanal || b.litros_sugeridos || miembros * DOTACION_SEMANAL_POR_HABITANTE);
            const totalSem = Math.round((servidorSem + pendSem) * 100) / 100;
            return {
              ...b,
              id: b.id,
              dni: b.dni,
              nombres: b.nombres || b.nombres_apellidos || 'Sin nombre',
              nombres_apellidos: b.nombres_apellidos || b.nombres || 'Sin nombre',
              sector: b.sector_aahh || b.sector || 'Sector Moyobamba',
              sector_aahh: b.sector_aahh || b.sector || 'Sector Moyobamba',
              direccion: b.calle_direccion || b.direccion || '-',
              vale_codigo: b.vale_codigo || null,
              cuota_semanal: cuotaSem,
              litros_esta_semana: totalSem,
              litros_entregados_semana: totalSem,
              saldo_semanal: Math.max(0, Math.round((cuotaSem - totalSem) * 100) / 100),
              atendido_esta_semana: totalSem > 0 && cuotaSem - totalSem <= 0.01,
            };
          });
          setBeneficiariosSector(normalizados);

          // Persistir padrón en SQLite local en segundo plano para que las entregas siempre muestren Nombre y DNI reales
          (async () => {
            try {
              const dbLocal = await getDatabase();
              for (const b of normalizados) {
                if (!b.id) continue;
                const safeDni = b.dni && String(b.dni).trim() ? String(b.dni).trim() : `SIN-DNI-${b.id}`;
                await dbLocal.runAsync(
                  `INSERT OR REPLACE INTO beneficiarios (id, dni, nombres_apellidos, calle_direccion, sector_aahh, mz, lt, num_miembros, telefono)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                  [
                    b.id,
                    safeDni,
                    b.nombres_apellidos || b.nombres || `Beneficiario #${b.id}`,
                    b.direccion || b.calle_direccion || '-',
                    b.sector_aahh || b.sector || 'Sector Moyobamba',
                    b.mz || null,
                    b.lt || null,
                    Number(b.num_miembros || 1),
                    b.telefono || null,
                  ]
                ).catch(() => {});
              }
            } catch (_) {}
          })();

          return normalizados;
        }
      }
      // Fallback local SQLite si no hay conexión a internet
      const db = await getDatabase();
      const rows: any = await db.getAllAsync(`
        SELECT b.id, b.dni, b.num_miembros,
               COALESCE(b.nombres_apellidos, '') as nombres,
               COALESCE(b.nombres_apellidos, '') as nombres_apellidos,
               COALESCE(b.sector_aahh, b.sector, 'Sector') as sector,
               COALESCE(b.calle_direccion, b.direccion, '-') as direccion,
               b.telefono,
               v.codigo_unico as vale_codigo,
               COALESCE(v.litros_sugeridos, COALESCE(b.num_miembros, 1) * 350) as cuota_semanal,
               COALESCE((
                 SELECT SUM(e.litros_entregados)
                 FROM entregas_agua e
                 WHERE e.beneficiario_id = b.id
                   AND COALESCE(e.fecha_asignada, substr(COALESCE(e.fecha_captura, e.fecha_hora, ''), 1, 10)) >= date('now', 'localtime', 'weekday 0', '-6 days')
               ), 0) as litros_esta_semana
        FROM beneficiarios b
        LEFT JOIN vales_consumo v ON v.beneficiario_id = b.id
        ORDER BY b.nombres_apellidos ASC
      `);
      const fallbackList = rows || [];
      setBeneficiariosSector(fallbackList);
      return fallbackList;
    } catch (err) {
      console.warn('Error cargando beneficiarios de sector:', err);
      return beneficiariosSector;
    } finally {
      setLoadingBeneficiarios(false);
    }
  };

  // Cargar lista completa de entregas realizadas en la jornada de hoy / día seleccionado
  const loadEntregasDelDia = async (targetFecha?: string) => {
    const fIso = targetFecha || diaSeleccionado?.fechaIso || new Date().toISOString().slice(0, 10);
    try {
      setLoadingEntregasDia(true);
      const db = await getDatabase();
      const localRows: any[] = await db.getAllAsync(
        `SELECT 
          e.id,
          e.local_id,
          e.beneficiario_id,
          e.programacion_id,
          e.cisterna_id,
          e.cuota_programada,
          e.litros_entregados,
          e.saldo_pendiente,
          e.estado_entrega,
          e.observaciones_entrega,
          e.foto_local_uri,
          e.latitud,
          e.longitud,
          e.precision_gps,
          e.fecha_captura,
          e.fecha_hora,
          e.dia_entrega,
          e.fecha_asignada,
          e.sincronizado,
          e.sync_status,
          COALESCE(b.nombres_apellidos, 'Beneficiario #' || e.beneficiario_id) as nombres_apellidos,
          b.dni,
          COALESCE(b.sector_aahh, b.sector, 'Sector') as sector,
          b.mz,
          b.lt,
          COALESCE(b.num_miembros, 1) as num_miembros
        FROM entregas_agua e
        LEFT JOIN beneficiarios b ON b.id = e.beneficiario_id
        WHERE (
          e.fecha_asignada = ?
          OR substr(COALESCE(e.fecha_captura, e.fecha_hora, ''), 1, 10) = ?
        )
        ORDER BY e.id DESC`,
        [fIso, fIso]
      );

      // 1. Filtrar entregas locales asegurando que pertenezcan estrictamente a la fecha seleccionada
      const localDelDia = (localRows || []).filter((item: any) => {
        const fAsig = String(item.fecha_asignada || '').slice(0, 10);
        const fHora = String(item.fecha_captura || item.fecha_hora || '').slice(0, 10);
        return fAsig === fIso || fHora === fIso;
      });

      let mergedList: any[] = [...localDelDia];

      try {
        // Consultar entregas filtradas estrictamente por la fecha seleccionada (evita truncamiento con >1000 entregas)
        const sessionRow = (await db.getFirstAsync('SELECT token FROM sesion_usuario LIMIT 1').catch(() => null)) as any;
        const authHdrs: Record<string, string> = sessionRow?.token ? { Authorization: `Bearer ${sessionRow.token}` } : {};
        const res = await fetch(`${BACKEND_URL}/entregas?fecha=${encodeURIComponent(fIso)}`, { headers: authHdrs });
        if (res.ok) {
          const json = await res.json();
          const serverRows: any[] = Array.isArray(json) ? json : (json.data || []);
          if (Array.isArray(serverRows)) {
            const serverLocalIds = new Set(
              serverRows.map((s: any) => String(s.local_id || '').trim()).filter(Boolean)
            );
            const serverBenefDateKeys = new Set(
              serverRows.map((s: any) => `b-${s.beneficiario_id}-${String(s.fecha_asignada || s.fecha_captura || s.fecha_hora || '').slice(0, 10)}`)
            );
            const serverIds = new Set(serverRows.map((s: any) => Number(s.id)).filter(Boolean));

            // 1. RECONCILIACIÓN DE ELIMINACIONES EN LA WEB:
            // Si una entrega en SQLite estaba marcada como sincronizada (sincronizado = 1),
            // pero el servidor ya NO la tiene en su lista, significa que fue eliminada desde la Web.
            // Por lo tanto, debemos borrarla de SQLite y de la lista visible del celular.
            const reconciledLocal: any[] = [];
            for (const item of localDelDia) {
              const isSynced = Number(item.sincronizado) === 1 || item.sync_status === 'SYNCED';
              const localKey = String(item.local_id || '').trim();
              const sFecha = String(item.fecha_asignada || item.fecha_captura || item.fecha_hora || '').slice(0, 10);
              const bKey = `b-${item.beneficiario_id}-${sFecha}`;

              let existsOnServer = false;
              if (localKey.startsWith('srv-')) {
                const srvId = Number(localKey.replace('srv-', ''));
                existsOnServer = (srvId > 0 && serverIds.has(srvId)) || serverLocalIds.has(localKey);
              } else if (localKey.length > 0) {
                existsOnServer = serverLocalIds.has(localKey);
              } else {
                existsOnServer = serverBenefDateKeys.has(bKey);
              }

              if (isSynced && !existsOnServer) {
                // Fue eliminada en la Web: purgar de SQLite local
                console.log(`[Sync Reconcile] Purgando entrega local id=${item.id} (${item.nombres_apellidos}) porque fue eliminada en la Web`);
                await db.runAsync('DELETE FROM entregas_agua WHERE id = ?', [item.id]).catch(() => {});
                if (item.foto_local_uri && Platform.OS !== 'web' && !String(item.foto_local_uri).startsWith('http')) {
                  await FileSystem.deleteAsync(item.foto_local_uri, { idempotent: true }).catch(() => {});
                }
              } else {
                reconciledLocal.push(item);
              }
            }

            mergedList = [...reconciledLocal];

            // 2. INCORPORACIÓN DE ENTREGAS CREADAS EN LA WEB O DESDE OTRO DISPOSITIVO:
            const localKeys = new Set(
              mergedList.map((m: any) => m.local_id || `b-${m.beneficiario_id}-${String(m.fecha_asignada || m.fecha_hora || '').slice(0, 10)}`)
            );

            for (const s of serverRows) {
              const sFechaAsig = String(s.fecha_asignada || '').slice(0, 10);
              const sFechaHora = String(s.fecha_captura || s.fecha_hora || '').slice(0, 10);
              // SOLO incluir entregas cuya fecha coincida estrictamente con fIso (día seleccionado)
              if (sFechaAsig !== fIso && sFechaHora !== fIso) {
                continue;
              }

              const sKey = s.local_id || `b-${s.beneficiario_id}-${sFechaAsig || sFechaHora}`;
              if (!localKeys.has(sKey)) {
                mergedList.push({
                  ...s,
                  sincronizado: 1,
                  sync_status: 'SYNCED',
                  nombres_apellidos: s.nombres_apellidos || `Beneficiario #${s.beneficiario_id}`,
                  sector: s.sector || s.sector_aahh || 'Sector',
                  num_miembros: s.num_miembros || 1,
                });

                // Persistir en SQLite local para disponibilidad offline y coherencia multi-dispositivo
                try {
                  const checkSql = `SELECT id FROM entregas_agua WHERE local_id = ? OR (beneficiario_id = ? AND fecha_asignada = ?)`;
                  const existsLocal: any = await db.getFirstAsync(checkSql, [
                    s.local_id || `srv-${s.id}`,
                    s.beneficiario_id,
                    sFechaAsig
                  ]);
                  if (!existsLocal) {
                    await db.runAsync(
                      `INSERT INTO entregas_agua (
                        local_id, beneficiario_id, programacion_id, cisterna_id, conductor_id,
                        cuota_programada, litros_entregados, saldo_pendiente, estado_entrega,
                        observaciones_entrega, foto_local_uri, latitud, longitud, precision_gps,
                        fecha_captura, fecha_hora, dia_entrega, fecha_asignada, sincronizado, sync_status
                      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'SYNCED')`,
                      [
                        s.local_id || `srv-${s.id}`,
                        s.beneficiario_id,
                        s.programacion_id || 1,
                        s.cisterna_id || 1,
                        s.conductor_id || 1,
                        s.cuota_programada || s.litros_entregados || 350,
                        s.litros_entregados || 0,
                        s.saldo_pendiente || 0,
                        s.estado_entrega || 'COMPLETA',
                        s.observaciones_entrega || null,
                        s.foto_url || null,
                        s.latitud || null,
                        s.longitud || null,
                        s.precision_gps || null,
                        s.fecha_captura || s.fecha_hora || new Date().toISOString(),
                        s.fecha_hora || new Date().toISOString(),
                        s.dia_entrega || null,
                        sFechaAsig || fIso,
                      ]
                    );
                  }
                } catch (eSql) {
                  // Silently ignore insert collision
                }
              }
            }
          }
        }
      } catch (err) {
        console.warn('Error al reconciliar entregas del día con el servidor:', err);
      }

      // Filtro de seguridad final: garantizar que el 100% de los registros sean exclusivamente de fIso
      // y enriquecer Nombre / DNI / Sector desde el padrón en memoria si faltaba en SQLite
      const soloDelDia = mergedList
        .filter((m: any) => {
          const fAsig = String(m.fecha_asignada || '').slice(0, 10);
          const fHora = String(m.fecha_captura || m.fecha_hora || '').slice(0, 10);
          return fAsig === fIso || fHora === fIso;
        })
        .map((m: any) => {
          const benMem = beneficiariosSector.find((b: any) => Number(b.id) === Number(m.beneficiario_id));
          if (!benMem) return m;
          const needsName = !m.nombres_apellidos || String(m.nombres_apellidos).startsWith('Beneficiario #');
          return {
            ...m,
            nombres_apellidos: needsName ? (benMem.nombres_apellidos || benMem.nombres || m.nombres_apellidos) : m.nombres_apellidos,
            dni: m.dni || benMem.dni || null,
            sector: (!m.sector || m.sector === 'Sector') ? (benMem.sector_aahh || benMem.sector || 'Sector') : m.sector,
          };
        });

      setEntregasDelDia(soloDelDia);
    } catch (err) {
      console.warn('Error al cargar entregas del día:', err);
    } finally {
      setLoadingEntregasDia(false);
    }
  };

  const handlePullToRefresh = async () => {
    setIsRefreshing(true);
    try {
      await autoRecoverPendingSync();
      await syncData(false);
      await loadEntregasDelDia(diaSeleccionado?.fechaIso);
      if (selectedProg?.id) {
        await loadBeneficiariosSector(selectedProg.id);
        await loadProgramaciones();
      }
    } catch (err) {
      console.warn('Error en pull-to-refresh:', err);
    } finally {
      setIsRefreshing(false);
    }
  };

  const seleccionarBeneficiarioFinal = async (result: any, paramCodigoVale?: string, qrLitros?: string) => {
    if (!result) return;
    setBeneficiario(result);
    setDni(result.dni || '');
    const codVale = paramCodigoVale || result.vale_codigo || null;
    setValeCodigo(codVale);

    const progId = selectedProg?.id || PROGRAMACION_ACTUAL_ID;

    // Consultar lo entregado en la SEMANA ACTUAL (Lun–Dom), mismo criterio que la entrega por sector.
    // Antes se sumaba toda la programación (todas las semanas) y la cuota semanal salía inflada.
    let yaEntregado = 0;
    try {
      const hoyRef = new Date();
      const diffLunes = (hoyRef.getDay() + 6) % 7;
      const lunes = new Date(hoyRef.getFullYear(), hoyRef.getMonth(), hoyRef.getDate() - diffLunes);
      const domingo = new Date(lunes.getFullYear(), lunes.getMonth(), lunes.getDate() + 6);
      const toIso = (d: Date) =>
        `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const lunesIso = toIso(lunes);
      const domingoIso = toIso(domingo);

      // a) Mismo dato que usa la entrega por sector (servidor + pendientes locales ya sumados)
      const benSrv = beneficiariosSector.find((b: any) => Number(b.id) === Number(result.id));

      // b) Entregas locales de esta semana (respaldo si el beneficiario no está en la lista del sector)
      const db = await getDatabase();
      const fechaExpr = `COALESCE(fecha_asignada, substr(COALESCE(fecha_captura, fecha_hora, ''), 1, 10))`;
      const localTodas: any = await db.getFirstAsync(
        `SELECT COALESCE(SUM(litros_entregados), 0) as total FROM entregas_agua
         WHERE beneficiario_id = ? AND ${fechaExpr} >= ? AND ${fechaExpr} <= ?`,
        [result.id, lunesIso, domingoIso]
      );
      const localSemana = parseFloat(localTodas?.total || '0') || 0;

      yaEntregado = benSrv
        ? Number(benSrv.litros_esta_semana ?? benSrv.litros_entregados_semana ?? 0) || 0
        : Math.max(localSemana, Number(result.litros_entregados_semana || 0) || 0);
    } catch (_) {}

    // Calcular cuota familiar semanal total (SUNASS: 50L/hab/día × integrantes × 7 días = 350L/hab)
    const dotacionSemanalHab = (systemConfig?.dotacion_diaria_litros || DOTACION_POR_HABITANTE) * (systemConfig?.dias_entrega_semanal || DIAS_ENTREGA_SEMANAL);
    const cuotaFamiliar = qrLitros
      ? parseFloat(qrLitros)
      : result.vale_litros
      ? parseFloat(result.vale_litros)
      : (result.num_miembros || 1) * dotacionSemanalHab;

    const yaEntregadoRounded = Math.round(yaEntregado * 100) / 100;
    const cuotaFamiliarRounded = Math.round(cuotaFamiliar * 100) / 100;
    const saldoResta = Math.max(0, Math.round((cuotaFamiliarRounded - yaEntregadoRounded) * 100) / 100);

    setCuotaTotal(cuotaFamiliarRounded);
    setEntregadoPrevio(yaEntregadoRounded);
    setSaldoPendiente(saldoResta);
    setTieneEntregaPrevia(yaEntregado > 0);

    // Sugerir por defecto el saldo restante pendiente
    setLitrosEntregar(String(saldoResta > 0 ? saldoResta : cuotaFamiliarRounded));
    setHasSignature(false);
    setPhotoUri(null);
    const hoyDia = getDiasCicloSemanal().find((d) => d.esHoy) || getDiasCicloSemanal()[0];
    setDiaSeleccionado(hoyDia);
    signatureRef.current?.clearSignature();

    setActiveTab('REPARTO');

    // Desplazar suavemente hacia el formulario de reparto
    setTimeout(() => {
      scrollViewRef.current?.scrollTo({ y: 720, animated: true });
    }, 150);

    if (yaEntregado > 0) {
      Alert.alert(
        '⚠️ Entrega Parcial Previa Detectada',
        `Este beneficiario ya recibió ${yaEntregado} Lts de su cuota total de ${cuotaFamiliar} Lts.\n\nSaldo disponible a entregar: ${saldoResta} Lts.`
      );
    }
  };

  const handleSelectBeneficiarioFromList = (b: any) => {
    if (!b) return;
    seleccionarBeneficiarioFinal(b);
  };

  // --- ENTREGA COMPLETA EN DEPÓSITO ÚNICO POR SECTOR ---
  const getSectoresDisponiblesDeposito = (): string[] => {
    const fromProg = selectedProg?.zona
      ? String(selectedProg.zona)
          .split(',')
          .map((s: string) => s.trim())
          .filter(Boolean)
      : [];
    if (fromProg.length > 0) return fromProg;
    return [
      'SOL DE INDAÑE',
      'SANTIAGO DE LOS 8 VALLES',
      'SAN BORJA',
      'LOS EUCALIPTOS',
      'LAS BRISAS DEL MAYO',
    ];
  };

  const getBeneficiariosPorSectorNombre = (secName: string) => {
    if (!secName || secName === 'TODOS') return beneficiariosSector;
    return beneficiariosSector.filter((b) =>
      String(b.sector || b.sector_aahh || '')
        .toLowerCase()
        .includes(secName.toLowerCase())
    );
  };

  const calcularEstimadoSemanalListaApp = (listaBenefs: any[]) => {
    const dotacionDia = Number(systemConfig?.dotacion_diaria_litros || 50);
    const diasSem = Number(systemConfig?.dias_entrega_semanal || 7);
    let cuotaSemanal = 0;
    let cuotaDiaria = 0;
    let entregadoSemana = 0;
    let habitantes = 0;

    for (const b of listaBenefs) {
      const miembros = Number(b.num_miembros || 1);
      habitantes += miembros;
      const cSem = Number(b.cuota_semanal || b.litros_sugeridos || miembros * dotacionDia * diasSem);
      cuotaSemanal += cSem;
      cuotaDiaria += miembros * dotacionDia;
      entregadoSemana += Number(b.litros_esta_semana || b.litros_entregados_semana || 0);
    }

    const restanteSemana = Math.max(0, Number((cuotaSemanal - entregadoSemana).toFixed(2)));
    return {
      cuotaSemanal: Number(cuotaSemanal.toFixed(2)),
      cuotaDiaria: Number(cuotaDiaria.toFixed(2)),
      entregadoSemana: Number(entregadoSemana.toFixed(2)),
      restanteSemana,
      habitantes,
    };
  };

  const isBeneficiarioPendienteSemanaApp = (b: any) => {
    const dotacionDia = Number(systemConfig?.dotacion_diaria_litros || 50);
    const diasSem = Number(systemConfig?.dias_entrega_semanal || 7);
    const miembros = Number(b.num_miembros || 1);
    const cSem = Number(b.cuota_semanal || b.litros_sugeridos || miembros * dotacionDia * diasSem);
    const entregado = Number(b.litros_esta_semana || b.litros_entregados_semana || 0);
    return (cSem - entregado) > 0.01;
  };

  const handleChangeSectorDeposito = (secName: string) => {
    setSectorDeposito(secName);
    const lista = getBeneficiariosPorSectorNombre(secName);
    // Filtrar automáticamente beneficiarios que aún tienen cuota pendiente (>0)
    const pendientes = lista.filter(isBeneficiarioPendienteSemanaApp);
    const seleccionInicial = pendientes.length > 0 ? pendientes : lista;
    setSelectedBenefIdsDeposito(seleccionInicial.map((b: any) => Number(b.id)));

    // VOLUMEN DIARIO POR DEFECTO según cantidad de familiares elegidos (50 L/hab/día)
    const calc = calcularEstimadoSemanalListaApp(seleccionInicial);
    const sug = calc.cuotaDiaria > 0 ? calc.cuotaDiaria : 5000;
    setLitrosTotalesDeposito(String(sug));
  };

  const handleOpenDepositoModal = async (initialSec?: string, qrLitrosOverride?: string) => {
    let sourceBenefs = beneficiariosSector;
    if (sourceBenefs.length === 0 && selectedProg?.id) {
      sourceBenefs = await loadBeneficiariosSector(selectedProg.id);
    }
    const opciones = getSectoresDisponiblesDeposito();
    const normalizeSec = (s: string) =>
      String(s || '')
        .toUpperCase()
        .replace(/[^A-Z0-9ÑÁÉÍÓÚ]+/g, ' ')
        .trim();

    let targetSec =
      initialSec && initialSec !== 'TODOS'
        ? initialSec
        : sectorSeleccionado && sectorSeleccionado !== 'TODOS'
        ? sectorSeleccionado
        : opciones[0] || 'SOL DE INDAÑE';

    if (initialSec && initialSec !== 'TODOS') {
      const normInit = normalizeSec(initialSec);
      const matchedOpt = opciones.find(
        (opt) => normalizeSec(opt) === normInit || normalizeSec(opt).includes(normInit) || normInit.includes(normalizeSec(opt))
      );
      if (matchedOpt) {
        targetSec = matchedOpt;
      }
    }

    setSectorDeposito(targetSec);
    const normTarget = normalizeSec(targetSec);
    const lista = sourceBenefs.filter((b) => {
      const bSec = normalizeSec(b.sector || b.sector_aahh || '');
      return bSec === normTarget || bSec.includes(normTarget) || normTarget.includes(bSec);
    });

    // Marcar inteligentemente solo los que tienen saldo pendiente de la semana
    const pendientes = lista.filter(isBeneficiarioPendienteSemanaApp);
    const seleccionInicial = pendientes.length > 0 ? pendientes : lista;
    setSelectedBenefIdsDeposito(seleccionInicial.map((b: any) => Number(b.id)));

    // VOLUMEN DIARIO POR DEFECTO: Cuota diaria según las familias marcadas
    const calc = calcularEstimadoSemanalListaApp(seleccionInicial);
    const finalLitros =
      qrLitrosOverride && Number(qrLitrosOverride) > 0
        ? String(qrLitrosOverride)
        : calc.cuotaDiaria > 0
        ? String(calc.cuotaDiaria)
        : '5000';
    setLitrosTotalesDeposito(finalLitros);
    setFiltroBusquedaDeposito('');
    setFotoDepositoUri(null);
    setDepositoModalVisible(true);
  };

  const handleToggleBenefDeposito = (id: number) => {
    const numId = Number(id);
    setSelectedBenefIdsDeposito((prev) => {
      const next = prev.includes(numId) ? prev.filter((item) => item !== numId) : [...prev, numId];
      // Recalcular dinámicamente la cuota diaria para las familias actualmente seleccionadas
      const source = getBeneficiariosPorSectorNombre(sectorDeposito);
      const marcados = source.filter((b: any) => next.includes(Number(b.id)));
      const calc = calcularEstimadoSemanalListaApp(marcados);
      if (calc.cuotaDiaria > 0) {
        setLitrosTotalesDeposito(String(calc.cuotaDiaria));
      }
      return next;
    });
  };

  const handleTakePhotoDeposito = async () => {
    try {
      const { status } = await ImagePicker.requestCameraPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Permiso requerido', 'Se necesita acceso a la cámara para fotografiar el depósito.');
        return;
      }
      const res = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 0.8,
      });
      if (!res.canceled && res.assets && res.assets.length > 0) {
        let photoUri = res.assets[0].uri;
        // Optimizar y comprimir imagen en formato WEBP ultra-ligero para que suba rápido y no consuma megabytes en el celular
        try {
          const manipulated = await ImageManipulator.manipulateAsync(
            photoUri,
            [{ resize: { width: 1024 } }],
            { compress: 0.75, format: ImageManipulator.SaveFormat.WEBP }
          );
          photoUri = manipulated.uri;
        } catch (_) {}

        // Persistir en directorio permanente de documentos para evitar que Android limpie el caché antes de sincronizar
        if (Platform.OS !== 'web' && FileSystem.documentDirectory) {
          try {
            const dirPath = `${FileSystem.documentDirectory}evidencias/`;
            await FileSystem.makeDirectoryAsync(dirPath, { intermediates: true }).catch(() => {});
            const permPath = `${dirPath}deposito_${Date.now()}.webp`;
            await FileSystem.copyAsync({ from: photoUri, to: permPath });
            photoUri = permPath;
          } catch (_) {}
        }

        setFotoDepositoUri(photoUri);
      }
    } catch (err: any) {
      Alert.alert('Error de cámara', err.message);
    }
  };

  const handlePickPhotoDepositoFromGallery = async () => {
    try {
      // En Android 13+, launchImageLibraryAsync usa el Photo Picker nativo del sistema sin requerir READ_MEDIA_IMAGES
      if (Platform.OS === 'ios') {
        const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (status !== 'granted') {
          Alert.alert('Permiso requerido', 'Se necesita acceso a la galería para adjuntar la fotografía.');
          return;
        }
      } else {
        await ImagePicker.requestMediaLibraryPermissionsAsync().catch(() => {});
      }
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 0.8,
      });
      if (!res.canceled && res.assets && res.assets.length > 0) {
        let photoUri = res.assets[0].uri;
        try {
          const manipulated = await ImageManipulator.manipulateAsync(
            photoUri,
            [{ resize: { width: 1024 } }],
            { compress: 0.75, format: ImageManipulator.SaveFormat.WEBP }
          );
          photoUri = manipulated.uri;
        } catch (_) {}

        if (Platform.OS !== 'web' && FileSystem.documentDirectory) {
          try {
            const dirPath = `${FileSystem.documentDirectory}evidencias/`;
            await FileSystem.makeDirectoryAsync(dirPath, { intermediates: true }).catch(() => {});
            const permPath = `${dirPath}deposito_${Date.now()}.webp`;
            await FileSystem.copyAsync({ from: photoUri, to: permPath });
            photoUri = permPath;
          } catch (_) {}
        }

        setFotoDepositoUri(photoUri);
      }
    } catch (err: any) {
      Alert.alert('Error de galería', err.message);
    }
  };

  const handleGuardarEntregaDepositoSector = async (forzarSegundoViaje = false) => {
    const litrosTot = parseFloat(litrosTotalesDeposito);
    if (isNaN(litrosTot) || litrosTot <= 0) {
      Alert.alert('Atención', 'Ingrese una cantidad válida de agua total entregada en el depósito (mayor a 0 litros).');
      return;
    }
    if (selectedBenefIdsDeposito.length === 0) {
      Alert.alert('Atención', 'Debe mantener seleccionado al menos 1 beneficiario del sector para dividir la entrega.');
      return;
    }

    const totalBenef = selectedBenefIdsDeposito.length;
    const litrosPorBenef = Number((litrosTot / totalBenef).toFixed(2));
    const listaSector = getBeneficiariosPorSectorNombre(sectorDeposito);
    const excluidosCount = Math.max(0, listaSector.length - totalBenef);
    const fechaIso = diaSeleccionado?.fechaIso || new Date().toISOString().slice(0, 10);

    // Validación anti-duplicado local en SQLite (mismo sector y misma fecha)
    if (!forzarSegundoViaje) {
      try {
        const db = await getDatabase();
        const existingLocal = await db.getAllAsync(
          `SELECT COUNT(e.id) as cnt, COALESCE(SUM(e.litros_entregados), 0) as sum_lts
           FROM entregas_agua e
           WHERE (e.fecha_asignada = ? OR substr(COALESCE(e.fecha_captura, e.fecha_hora, ''), 1, 10) = ?)
             AND (e.local_id LIKE 'dep-%' OR e.observaciones_entrega LIKE '%Depósito Único%')
             AND e.observaciones_entrega LIKE ?`,
          [fechaIso, fechaIso, `%${sectorDeposito}%`]
        ) as any[];
        if (existingLocal && existingLocal.length > 0 && Number(existingLocal[0].cnt) > 0) {
          Alert.alert(
            '⚠️ Entrega ya registrada hoy en este sector',
            `Ya registraste una entrega en depósito único hoy (${fechaIso}) para ${sectorDeposito} por ${Number(existingLocal[0].sum_lts).toLocaleString()} Lts.\n\n¿Se trata de un 2.º viaje de cisterna en el mismo día o deseas cancelar para no duplicar?`,
            [
              { text: 'No, Cancelar', style: 'cancel' },
              {
                text: 'Sí, es un 2.º Viaje',
                onPress: () => handleGuardarEntregaDepositoSector(true),
              },
            ]
          );
          return;
        }
      } catch (_) {}
    }

    Alert.alert(
      '🚰 Confirmar Entrega en Depósito Único',
      `Sector: ${sectorDeposito}\n` +
        `Día: ${diaSeleccionado?.fechaDisplay || 'Hoy'}\n` +
        `Agua total entregada: ${litrosTot.toLocaleString()} L\n` +
        `Beneficiarios incluidos: ${totalBenef} familias${excluidosCount > 0 ? ` (${excluidosCount} desmarcados para otro depósito)` : ' (Todos)'}\n\n` +
        `División automática:\n👉 ${litrosPorBenef.toLocaleString()} Litros por beneficiario`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Sí, Registrar Entrega',
          onPress: async () => {
            try {
              setSavingDeposito(true);
              const progId = selectedProg?.id || PROGRAMACION_ACTUAL_ID;
              const diaNombre = diaSeleccionado?.nombre || 'Hoy';
              const lat = location?.coords?.latitude || -6.034172;
              const lng = location?.coords?.longitude || -76.971391;
              const acc = location?.coords?.accuracy || 8;

              let syncedOnline = false;
              // IDs únicos compartidos celular ↔ servidor (idempotencia: evita duplicados si se corta la red)
              const batchStamp = Date.now();
              const localIdsLote = selectedBenefIdsDeposito.map(
                (benId, i) => `dep-movil-${benId}-${batchStamp}-${i}`
              );

              // 1. Intentar registrar en el backend en bloque
              try {
                const formData = new FormData();
                formData.append('sector', sectorDeposito);
                formData.append('programacion_id', String(progId));
                if (selectedCisternaId) formData.append('cisterna_id', String(selectedCisternaId));
                if (selectedConductorId) formData.append('conductor_id', String(selectedConductorId));
                formData.append('litros_totales_deposito', String(litrosTot));
                formData.append('beneficiario_ids', JSON.stringify(selectedBenefIdsDeposito));
                formData.append('local_ids', JSON.stringify(localIdsLote));
                formData.append('fecha_entrega', fechaIso);
                formData.append('dia_entrega', diaNombre);
                formData.append('latitud', String(lat));
                formData.append('longitud', String(lng));
                formData.append('precision_gps', String(acc));
                formData.append('forzar_segundo_viaje', 'true');
                // Sin 'observaciones' fijas: el servidor genera el detalle por beneficiario (Meta Sem / Restante Sem)

                if (fotoDepositoUri && Platform.OS !== 'web') {
                  try {
                    const b64 = await FileSystem.readAsStringAsync(fotoDepositoUri, {
                      encoding: FileSystem.EncodingType.Base64,
                    });
                    if (b64) formData.append('fotoBase64', b64);
                  } catch (_) {}
                }

                const resp = await fetch(`${BACKEND_URL}/entregas/entrega-grupal-sector`, {
                  method: 'POST',
                  body: formData,
                  headers: { Accept: 'application/json' },
                });
                if (resp.ok) {
                  syncedOnline = true;
                }
              } catch (onlineErr) {
                console.log('Modo offline para entrega grupal en depósito:', onlineErr);
              }

              // 2. Guardar registros en SQLite local para trazabilidad offline/online
              const db = await getDatabase();
              let acum = 0;

              // Pre-cargar datos semanales por beneficiario para calcular saldo real
              const dotacionDia = Number(systemConfig?.dotacion_diaria_litros || 50);
              const diasSem = Number(systemConfig?.dias_entrega_semanal || 7);

              for (let i = 0; i < totalBenef; i++) {
                const benId = selectedBenefIdsDeposito[i];
                const litrosInd =
                  i === totalBenef - 1 ? Number((litrosTot - acum).toFixed(2)) : litrosPorBenef;
                acum = Math.round((acum + litrosInd) * 100) / 100;
                const localId = localIdsLote[i];

                // Calcular cuota semanal real del beneficiario y saldo pendiente correcto
                const benData = beneficiariosSector.find((b: any) => Number(b.id) === benId);
                const miembrosBen = Number(benData?.num_miembros || 1);
                const cuotaSemBen = Number(
                  benData?.cuota_semanal || benData?.litros_sugeridos || miembrosBen * dotacionDia * diasSem
                );
                const yaEntregadoBen = Number(
                  benData?.litros_esta_semana || benData?.litros_entregados_semana || 0
                );
                const nuevoAcumBen = Math.round((yaEntregadoBen + litrosInd) * 100) / 100;
                const saldoPendienteBen = Math.max(0, Math.round((cuotaSemBen - nuevoAcumBen) * 100) / 100);
                const estadoBen = saldoPendienteBen > 0 ? 'PARCIAL' : 'COMPLETA';

                const obs = `Depósito Único (${sectorDeposito}): +${litrosInd} L hoy (${litrosTot} L ÷ ${totalBenef} benef.) • Meta Sem: ${cuotaSemBen} L • Restante Sem: ${saldoPendienteBen} L`;

                await db.runAsync(
                  `INSERT INTO entregas_agua (
                    local_id, beneficiario_id, programacion_id, cisterna_id, conductor_id,
                    cuota_programada, litros_entregados, saldo_pendiente, estado_entrega,
                    observaciones_entrega, foto_local_uri, latitud, longitud, precision_gps,
                    fecha_captura, fecha_hora, dia_entrega, fecha_asignada, sincronizado, sync_status
                  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                  [
                    localId,
                    benId,
                    progId,
                    selectedCisternaId || 1,
                    selectedConductorId || 1,
                    cuotaSemBen,       // cuota_programada = cuota semanal real del beneficiario
                    litrosInd,         // litros_entregados = lo que recibe hoy
                    saldoPendienteBen, // saldo_pendiente = saldo real restante en la semana
                    estadoBen,         // estado_entrega = PARCIAL o COMPLETA según el saldo
                    obs,
                    fotoDepositoUri || null,
                    lat,
                    lng,
                    acc,
                    `${fechaIso}T12:00:00.000Z`,
                    `${fechaIso}T12:00:00.000Z`,
                    diaNombre,
                    fechaIso,
                    syncedOnline ? 1 : 0,
                    syncedOnline ? 'SYNCED' : 'PENDING',
                  ]
                );
              }

              setDepositoModalVisible(false);
              if (!syncedOnline) {
                syncData(false).catch(() => {});
              }
              await loadBeneficiariosSector(progId);
              await loadProgramaciones();
              await loadEntregasDelDia(fechaIso);

              const capUnViaje = Number(
                cisternas.find((c) => c.id === selectedCisternaId)?.capacidad_litros ||
                selectedProg?.cisterna_capacidad_litros ||
                19000
              );
              const acumuladoPrevioDia = entregasDelDia.reduce(
                (acc, curr) => acc + (Number(curr.litros_entregados) || 0),
                0
              );
              const nuevoTotalDia = Math.round((acumuladoPrevioDia + litrosTot) * 100) / 100;
              const limiteViajeActual = viajeActual * capUnViaje;

              if (nuevoTotalDia >= limiteViajeActual) {
                const sigViaje = Math.max(viajeActual + 1, Math.floor(nuevoTotalDia / capUnViaje) + 1);
                Alert.alert(
                  `🚛 Capacidad de Viaje #${viajeActual} Completada`,
                  `Se entregaron ${litrosTot.toLocaleString('es-PE')} L en ${sectorDeposito} (${totalBenef} fam.).\n\n` +
                    `Acumulado hoy: ${nuevoTotalDia.toLocaleString('es-PE')} L (Capacidad de cisterna: ${capUnViaje.toLocaleString('es-PE')} L).\n` +
                    `¿Desea iniciar el Viaje #${sigViaje} y registrar el control de cloro de la nueva carga?`,
                  [
                    {
                      text: `Seguir en Viaje #${viajeActual}`,
                      style: 'cancel',
                    },
                    {
                      text: `🚛 Iniciar Viaje #${sigViaje} + Cloro`,
                      onPress: () => {
                        setViajeActual(sigViaje);
                        setEtapaControl('CARGA');
                        setSectorCalidad('Surtidor / Planta');
                        setCalidadModalVisible(true);
                      },
                    },
                  ]
                );
              } else {
                Alert.alert(
                  '✅ Entrega del Sector Registrada',
                  `Depósito único en ${sectorDeposito}: ${litrosTot.toLocaleString('es-PE')} L entre ${totalBenef} familias (${litrosPorBenef.toLocaleString('es-PE')} L c/u).`
                );
              }
            } catch (err: any) {
              Alert.alert('Error', 'No se pudo registrar la entrega del depósito: ' + err.message);
            } finally {
              setSavingDeposito(false);
            }
          },
        },
      ]
    );
  };

  const fetchGpsLocation = async () => {
    try {
      setLocationLoading(true);
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        setLocationLoading(false);
        return;
      }

      const locPromise = Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });

      const timeoutPromise = new Promise<null>((resolve) => {
        setTimeout(() => resolve(null), 10000);
      });

      const result = await Promise.race([locPromise, timeoutPromise]);
      if (result) {
        setLocation(result);
      } else {
        const lastKnown = await Location.getLastKnownPositionAsync();
        if (lastKnown) setLocation(lastKnown);
      }
    } catch (e) {
      console.log('GPS error/timeout:', e);
      try {
        const last = await Location.getLastKnownPositionAsync();
        if (last) setLocation(last);
      } catch (_) {}
    } finally {
      setLocationLoading(false);
    }
  };

  const loadCisternasAndConductores = async () => {
    try {
      const db = await getDatabase();
      let cList = await db.getAllAsync(
        `SELECT * FROM cisternas WHERE estado = 'OPERATIVO' OR estado = 'Activa' ORDER BY placa ASC`
      );
      let pList = await db.getAllAsync(
        `SELECT * FROM personal_operativo WHERE tipo_personal = 'CONDUCTOR' AND (estado = 'ACTIVO' OR estado = 'Activo') ORDER BY nombres ASC`
      );

      // Si no hay datos en SQLite local, intentar descargar desde el backend
      if (cList.length === 0 || pList.length === 0) {
        try {
          const cRes = await fetch(`${BACKEND_URL}/cisternas`);
          if (cRes.ok) {
            const dataC = await cRes.json();
            if (Array.isArray(dataC) && dataC.length > 0) {
              for (const c of dataC) {
                await db.runAsync(
                  `INSERT OR REPLACE INTO cisternas (id, placa, marca_modelo, capacidad_m3, capacidad_litros, estado)
                   VALUES (?, ?, ?, ?, ?, ?)`,
                  [c.id, c.placa, c.marca_modelo || 'Volvo FMX', c.capacidad_m3 || 19, c.capacidad_litros || 19000, c.estado || 'OPERATIVO']
                );
              }
              cList = await db.getAllAsync(`SELECT * FROM cisternas ORDER BY placa ASC`);
            }
          }
        } catch (_) {}

        try {
          const pRes = await fetch(`${BACKEND_URL}/personal?tipo=CONDUCTOR`);
          if (pRes.ok) {
            const dataP = await pRes.json();
            if (Array.isArray(dataP) && dataP.length > 0) {
              for (const p of dataP) {
                await db.runAsync(
                  `INSERT OR REPLACE INTO personal_operativo (id, dni, nombres, apellidos, tipo_personal, licencia_conducir, estado)
                   VALUES (?, ?, ?, ?, ?, ?, ?)`,
                  [p.id, p.dni || '00000000', p.nombres, p.apellidos || '', 'CONDUCTOR', p.licencia_conducir || '', p.estado || 'ACTIVO']
                );
              }
              pList = await db.getAllAsync(`SELECT * FROM personal_operativo WHERE tipo_personal = 'CONDUCTOR' ORDER BY nombres ASC`);
            }
          }
        } catch (_) {}
      }

      // Si aún estuviesen vacíos (modo 100% offline sin sincronización previa), registrar valores oficiales de contingencia
      if (cList.length === 0) {
        const defaultCisterna = {
          id: 1,
          placa: selectedProg?.cisterna_placa || 'CAT-849',
          marca_modelo: 'Volvo FMX 440',
          capacidad_m3: selectedProg?.capacidad_m3 || 19,
          capacidad_litros: selectedProg?.capacidad_litros || 19000,
          estado: 'OPERATIVO',
        };
        try {
          await db.runAsync(
            `INSERT OR REPLACE INTO cisternas (id, placa, marca_modelo, capacidad_m3, capacidad_litros, estado)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [defaultCisterna.id, defaultCisterna.placa, defaultCisterna.marca_modelo, defaultCisterna.capacidad_m3, defaultCisterna.capacidad_litros, defaultCisterna.estado]
          );
        } catch (_) {}
        cList = [defaultCisterna];
      }

      if (pList.length === 0) {
        const defaultConductor = {
          id: 1,
          dni: '47891234',
          nombres: selectedProg?.conductor_nombre || user?.nombres || 'Carlos Mendoza',
          apellidos: user?.apellidos || 'Conductor',
          tipo_personal: 'CONDUCTOR',
          licencia_conducir: 'Q47891234',
          estado: 'ACTIVO',
        };
        try {
          await db.runAsync(
            `INSERT OR REPLACE INTO personal_operativo (id, dni, nombres, apellidos, tipo_personal, licencia_conducir, estado)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [defaultConductor.id, defaultConductor.dni, defaultConductor.nombres, defaultConductor.apellidos, defaultConductor.tipo_personal, defaultConductor.licencia_conducir, defaultConductor.estado]
          );
        } catch (_) {}
        pList = [defaultConductor];
      }

      setCisternas(cList);
      if (cList.length > 0) {
        setSelectedCisternaId((cList[0] as any).id);
      }

      setConductores(pList);
      if (pList.length > 0) {
        setSelectedConductorId((pList[0] as any).id);
      }
    } catch (e) {
      console.error('Error loading cisternas/conductores:', e);
    }
  };

  const getSectoresCalidadOpciones = (): string[] => {
    const baseSectores = selectedProg?.zona
      ? String(selectedProg.zona)
          .split(',')
          .map((s: string) => s.trim())
          .filter(Boolean)
      : [
          'SOL DE INDAÑE',
          'SANTIAGO DE LOS 8 VALLES',
          'SAN BORJA',
          'LOS EUCALIPTOS',
          'LAS BRISAS DEL MAYO',
        ];
    return ['Surtidor / Planta', ...baseSectores];
  };

  const handleOpenCalidadModal = () => {
    const sugerido =
      beneficiario?.sector ||
      (sectorSeleccionado && sectorSeleccionado !== 'TODOS' ? sectorSeleccionado : '') ||
      (etapaControl === 'CARGA' ? 'Surtidor / Planta' : 'SOL DE INDAÑE');
    if (!sectorCalidad || sectorCalidad === 'SOL DE INDAÑE' || sectorCalidad === 'Surtidor / Planta') {
      setSectorCalidad(sugerido);
    }
    setCalidadModalVisible(true);
  };

  const handleSaveCalidad = async () => {
    const c = parseFloat(cloroPpm);
    const t = parseFloat(turbiedadNtu);
    if (isNaN(c) || isNaN(t)) {
      Alert.alert('Error', 'Ingrese valores numéricos válidos para Cloro y Turbiedad.');
      return;
    }
    const cloroMin = Number(systemConfig?.cloro_min_ppm) || 0.5;
    const cloroMax = Number(systemConfig?.cloro_max_ppm) || 2.0;
    const turbMax = Number(systemConfig?.turbiedad_max_ntu) || 5.0;
    const conforme = c >= cloroMin && c <= cloroMax && t <= turbMax;
    const sectorLimpio = (sectorCalidad || '').trim() || 'Moyobamba';
    const punto = etapaControl === 'CARGA' 
      ? (sectorLimpio.toLowerCase().includes('surtidor') || sectorLimpio.toLowerCase().includes('planta')
          ? `${sectorLimpio} EPS Moyobamba`
          : `Surtidor / Planta (${sectorLimpio})`)
      : (etapaControl === 'RUTA'
          ? `En Ruta - Sector: ${sectorLimpio}`
          : `Muestreo Adicional - Sector: ${sectorLimpio}`);
    const progId = selectedProg?.id || PROGRAMACION_ACTUAL_ID;

    try {
      const db = await getDatabase();
      let insertedLocalId: number | null = null;
      try {
        const insertRes = await db.runAsync(`
          INSERT INTO control_calidad (programacion_id, cisterna_id, conductor_id, cloro_residual_ppm, turbiedad_ntu, aspecto_organoleptico, conforme_sanitario, latitud, longitud, etapa_control, punto_muestreo, sector, fecha_hora, sincronizado)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', 'localtime'), 0)
        `, [
          progId,
          selectedCisternaId || 1,
          selectedConductorId || 1,
          c,
          t,
          aspectoCalidad,
          conforme ? 1 : 0,
          location?.coords?.latitude || null,
          location?.coords?.longitude || null,
          etapaControl,
          punto,
          sectorLimpio
        ]);
        insertedLocalId = insertRes.lastInsertRowId || null;
      } catch (localErr) {
        console.warn('Local sqlite save without new columns fallback:', localErr);
      }

      // If online, also send to backend and mark sincronizado = 1
      fetch(`${BACKEND_URL}/calidad/calidad`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          programacion_id: progId,
          cisterna_id: selectedCisternaId || 1,
          conductor_nombre: user?.nombres || 'Operador Móvil',
          cloro_residual_ppm: c,
          turbiedad_ntu: t,
          aspecto_organoleptico: aspectoCalidad,
          etapa_control: etapaControl,
          punto_muestreo: punto,
          sector: sectorLimpio,
          latitud: location?.coords?.latitude || null,
          longitud: location?.coords?.longitude || null,
          registrado_por: user?.nombres || 'Operador Móvil',
        })
      }).then(async (resp) => {
        if (resp.ok && insertedLocalId) {
          await db.runAsync(`UPDATE control_calidad SET sincronizado = 1 WHERE id = ?`, [insertedLocalId]).catch(() => {});
        }
      }).catch(() => {});

      const etapaLabel = etapaControl === 'CARGA' 
        ? '1. Control al Cargar Cisterna (Surtidor)' 
        : (etapaControl === 'RUTA' ? '2. Control en Ruta (Entrega)' : 'Control Adicional');

      Alert.alert(
        conforme ? '✓ Calidad Conforme' : '⚠ Alerta Sanitaria',
        conforme 
          ? `[${etapaLabel}]\n\nParámetros registrados según TDR:\n• Sector / Lugar: ${sectorLimpio}\n• Cloro Residual: ${c.toFixed(2)} ppm (${cloroMin}-${cloroMax})\n• Turbiedad: ${t.toFixed(2)} NTU (≤${turbMax})\n• Punto: ${punto}\n\nAgua 100% Apta para Reparto.`
          : `¡ATENCIÓN! Parámetros fuera de norma sanitaria:\n• Sector / Lugar: ${sectorLimpio}\n• Cloro: ${c.toFixed(2)} ppm (Norma: ${cloroMin}-${cloroMax})\n• Turbiedad: ${t.toFixed(2)} NTU (Límite: ≤${turbMax})\nNotifique de inmediato a planta.`
      );
      setCalidadModalVisible(false);
    } catch (e) {
      console.error('Error guardando control calidad:', e);
      Alert.alert('Error', 'No se pudo guardar el registro de calidad');
    }
  };

  const handleSearchDNI = async (searchQuery?: string) => {
    const raw = (searchQuery !== undefined ? searchQuery : dni).trim();
    if (!raw) {
      Alert.alert('Atención', 'Ingrese DNI, Código de Vale o Nombre del beneficiario para buscar.');
      return;
    }

    // Extraer partes si es QR Único Colectivo de Sector: "SECTOR-QR|LAS BRISAS DEL MAYO|32|118|41300L" o "VALE-SECTOR-2026-LAS-BRISAS-DEL-MAYO"
    const rawUpper = raw.toUpperCase();
    if (rawUpper.startsWith('SECTOR-QR|') || rawUpper.startsWith('VALE-SECTOR-')) {
      let sectorFromQr = '';
      let litrosFromQr = '';
      if (rawUpper.startsWith('SECTOR-QR|')) {
        const parts = raw.split('|');
        sectorFromQr = (parts[1] || '').trim();
        if (parts.length > 4) {
          litrosFromQr = parts[4].replace(/[^\d.]/g, '');
        }
      } else {
        sectorFromQr = rawUpper
          .replace(/^VALE-SECTOR-(\d{4}-)?/, '')
          .replace(/-/g, ' ')
          .trim();
      }
      setDni('');
      setActiveTab('REPARTO');
      await handleOpenDepositoModal(sectorFromQr, litrosFromQr);
      return;
    }

    // Extraer partes si es QR estructurado individual: "VALE-20260826-001|47891234|200L"
    let codigoVale = '';
    let queryTerm = raw;
    let qrLitros = '';

    if (raw.includes('|')) {
      const parts = raw.split('|');
      codigoVale = parts[0].trim();
      if (parts.length > 1) queryTerm = parts[1].trim();
      if (parts.length > 2) qrLitros = parts[2].replace(/[^\d.]/g, '');
    } else if (raw.toUpperCase().startsWith('VALE-')) {
      codigoVale = raw;
    }

    setSearching(true);
    try {
      const db = await getDatabase();
      let matches: any[] = [];
      const termClean = queryTerm.trim();
      const termUpper = termClean.toUpperCase();
      const tokens = termClean.split(/\s+/).filter((t) => t.length > 0).map((t) => t.toUpperCase());

      // 1. Verificación en memoria contra beneficiarios del sector cargados
      if (beneficiariosSector && beneficiariosSector.length > 0) {
        const memMatches = beneficiariosSector.filter((b: any) => {
          const bDni = String(b.dni || '');
          const bName = String(b.nombres_apellidos || b.nombres || '').toUpperCase();
          const bVale = String(b.vale_codigo || '').toUpperCase();

          const dniMatch = bDni.includes(termClean);
          const valeMatch =
            bVale.includes(termUpper) ||
            (codigoVale && bVale.includes(codigoVale.toUpperCase()));
          const nameMatch =
            tokens.length > 0 && tokens.every((token) => bName.includes(token));

          return dniMatch || valeMatch || nameMatch;
        });
        if (memMatches.length > 0) {
          matches = memMatches;
        }
      }

      // 2. Búsqueda local en SQLite con tokens de nombre, DNI y código de vale
      if (matches.length === 0) {
        try {
          const likePattern = `%${termClean}%`;
          let whereSql = `(b.dni LIKE ? OR UPPER(COALESCE(b.nombres_apellidos, b.nombres, '')) LIKE ? OR (v.codigo_unico IS NOT NULL AND UPPER(v.codigo_unico) LIKE ?))`;
          let sqlParams: any[] = [likePattern, `%${termUpper}%`, `%${termUpper}%`];

          if (tokens.length > 1) {
            const tokenClauses = tokens
              .map(() => `UPPER(COALESCE(b.nombres_apellidos, b.nombres, '')) LIKE ?`)
              .join(' AND ');
            whereSql = `(${whereSql} OR (${tokenClauses}))`;
            sqlParams = [...sqlParams, ...tokens.map((t) => `%${t}%`)];
          }

          const sql = `
            SELECT b.*, 
                   COALESCE(b.nombres_apellidos, b.nombres, '') as nombres,
                   COALESCE(b.nombres_apellidos, b.nombres, '') as nombres_apellidos,
                   COALESCE(b.sector_aahh, b.sector, 'Sector') as sector,
                   COALESCE(b.calle_direccion, b.direccion, '-') as direccion,
                   v.codigo_unico as vale_codigo, 
                   COALESCE(v.litros_sugeridos, 700) as vale_litros 
            FROM beneficiarios b 
            LEFT JOIN vales_consumo v ON v.beneficiario_id = b.id 
            WHERE ${whereSql}
            LIMIT 30
          `;
          const localRows: any = await db.getAllAsync(sql, sqlParams);
          if (localRows && localRows.length > 0) {
            matches = localRows;
          }
        } catch (dbErr) {
          console.warn('Error en consulta local SQLite:', dbErr);
        }
      }

      // 3. Búsqueda en API Backend online (multi-coincidencias)
      try {
        const endpoint = `${BACKEND_URL}/beneficiarios/buscar/${encodeURIComponent(queryTerm)}?multi=true`;
        const res = await fetch(endpoint);
        if (res.ok) {
          const onlineData = await res.json();
          if (onlineData) {
            const apiList =
              onlineData.data ||
              onlineData.coincidencias ||
              (Array.isArray(onlineData) ? onlineData : onlineData.id ? [onlineData] : []);
            if (Array.isArray(apiList) && apiList.length > 0) {
              const seenIds = new Set<string>();
              const merged: any[] = [];
              for (const item of [...apiList, ...matches]) {
                const uniqueKey = String(item.id || item.dni);
                if (!seenIds.has(uniqueKey)) {
                  seenIds.add(uniqueKey);
                  merged.push(item);
                }
              }
              matches = merged;
            } else if (onlineData.id) {
              if (!matches.some((m) => m.id === onlineData.id)) {
                matches.unshift(onlineData);
              }
            }
          }
        }
      } catch (apiErr) {
        console.log('Online search skipped or failed:', apiErr);
      }

      if (matches.length === 0) {
        Alert.alert(
          'No encontrado',
          `No se encontró ningún beneficiario con "${raw}".\n\nPuede buscar por:\n• Número de DNI (8 dígitos)\n• Código de Vale (ej. VALE-ANUAL...)\n• Nombres o Apellidos del titular`
        );
      } else if (matches.length === 1) {
        // Coincidencia única: seleccionar de inmediato
        const b = matches[0];
        seleccionarBeneficiarioFinal(b, codigoVale || b.vale_codigo, qrLitros);
      } else {
        // Múltiples coincidencias (búsqueda por nombre o apellido común): abrir selector
        setCoincidenciasResultados(matches);
        setCoincidenciasModalVisible(true);
      }
    } catch (error: any) {
      Alert.alert('Error de búsqueda', error.message);
    } finally {
      setSearching(false);
    }
  };

  // --- QR SCANNER HANDLERS ---
  const openQrScanner = async () => {
    const { granted } = await requestCameraPermission();
    if (!granted) {
      Alert.alert('Permiso Denegado', 'Se requiere acceso a la cámara para escanear el código QR.');
      return;
    }
    setQrScannerVisible(true);
  };

  const handleBarCodeScanned = ({ data }: { data: string }) => {
    setQrScannerVisible(false);
    if (data) {
      setDni(data);
      handleSearchDNI(data);
    }
  };

  // --- PHOTO EVIDENCE (CAMERA / GEORREFERENCIACIÓN INMEDIATA) ---
  const handleTakePhoto = async () => {
    try {
      const { status } = await ImagePicker.requestCameraPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Permiso requerido', 'Se necesita acceso a la cámara para capturar la evidencia.');
        return;
      }

      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 0.82,
        exif: false,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        const rawUri = result.assets[0].uri;

        // 1. Marca temporal exacta de la captura
        const nowFormatted = new Date().toLocaleString('es-PE', {
          day: '2-digit',
          month: '2-digit',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        });
        setPhotoTimestamp(nowFormatted);

        // 2. Snapshot de coordenadas satelitales (prioriza estado, o busca última posición en <1s)
        let lat = location?.coords?.latitude ? location.coords.latitude.toFixed(6) : '-6.034172';
        let lng = location?.coords?.longitude ? location.coords.longitude.toFixed(6) : '-76.971391';
        let acc = location?.coords?.accuracy ? `${Math.round(location.coords.accuracy)}` : '5';

        if (!location) {
          try {
            const last = await Location.getLastKnownPositionAsync();
            if (last) {
              setLocation(last);
              lat = last.coords.latitude.toFixed(6);
              lng = last.coords.longitude.toFixed(6);
              acc = `${Math.round(last.coords.accuracy || 5)}`;
            }
          } catch (_) {}
        }
        setPhotoGpsCoords({ lat, lng, acc });

        // 3. Optimización y compresión a WEBP ultra-ligero (reduce ~60% peso respecto a JPEG)
        let finalDisplayUri = rawUri;
        try {
          const manipulated = await ImageManipulator.manipulateAsync(
            rawUri,
            [{ resize: { width: 1024 } }],
            { compress: 0.75, format: ImageManipulator.SaveFormat.WEBP }
          );
          finalDisplayUri = manipulated.uri;
        } catch (_) {}

        // 4. Mostrar inmediatamente la vista previa con el banner de evidencia integrado
        setTempPhotoUri(finalDisplayUri);
        setPhotoPreviewVisible(true);
      }
    } catch (error: any) {
      console.error('Error taking photo:', error);
      Alert.alert('Error', 'No se pudo capturar la foto: ' + error.message);
    }
  };

  const handlePickPhotoFromGallery = async () => {
    try {
      // En Android 13+, launchImageLibraryAsync usa el Photo Picker nativo del sistema sin requerir READ_MEDIA_IMAGES
      if (Platform.OS === 'ios') {
        const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (status !== 'granted') {
          Alert.alert('Permiso requerido', 'Se necesita acceso a la galería para seleccionar la evidencia.');
          return;
        }
      } else {
        await ImagePicker.requestMediaLibraryPermissionsAsync().catch(() => {});
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 0.82,
        exif: false,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        const rawUri = result.assets[0].uri;

        const nowFormatted = new Date().toLocaleString('es-PE', {
          day: '2-digit',
          month: '2-digit',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        });
        setPhotoTimestamp(nowFormatted);

        let lat = location?.coords?.latitude ? location.coords.latitude.toFixed(6) : '-6.034172';
        let lng = location?.coords?.longitude ? location.coords.longitude.toFixed(6) : '-76.971391';
        let acc = location?.coords?.accuracy ? `${Math.round(location.coords.accuracy)}` : '5';

        if (!location) {
          try {
            const last = await Location.getLastKnownPositionAsync();
            if (last) {
              setLocation(last);
              lat = last.coords.latitude.toFixed(6);
              lng = last.coords.longitude.toFixed(6);
              acc = `${Math.round(last.coords.accuracy || 5)}`;
            }
          } catch (_) {}
        }
        setPhotoGpsCoords({ lat, lng, acc });

        let finalDisplayUri = rawUri;
        try {
          const manipulated = await ImageManipulator.manipulateAsync(
            rawUri,
            [{ resize: { width: 1024 } }],
            { compress: 0.75, format: ImageManipulator.SaveFormat.WEBP }
          );
          finalDisplayUri = manipulated.uri;
        } catch (_) {}

        setTempPhotoUri(finalDisplayUri);
        setPhotoPreviewVisible(true);
      }
    } catch (error: any) {
      console.error('Error picking photo from gallery:', error);
      Alert.alert('Error', 'No se pudo cargar la foto de la galería: ' + error.message);
    }
  };

  const handleConfirmPhoto = async () => {
    if (!tempPhotoUri) return;

    let permanentUri = tempPhotoUri;
    try {
      if (Platform.OS !== 'web' && FileSystem.documentDirectory) {
        const dirPath = `${FileSystem.documentDirectory}evidencias/`;
        const dirInfo = await FileSystem.getInfoAsync(dirPath);
        if (!dirInfo.exists) {
          await FileSystem.makeDirectoryAsync(dirPath, { intermediates: true });
        }
        const ext = tempPhotoUri.split('.').pop()?.split('?')[0] || 'webp';
        const targetPath = `${dirPath}evidencia_${Date.now()}.${ext === 'jpg' || ext === 'jpeg' ? 'webp' : ext}`;
        await FileSystem.copyAsync({ from: tempPhotoUri, to: targetPath });
        permanentUri = targetPath;
      }
    } catch (e) {
      console.warn('Error saving photo to permanent folder:', e);
    }

    setPhotoUri(permanentUri);
    setPhotoPreviewVisible(false);
    setTempPhotoUri(null);
  };

  const handleRetakePhoto = () => {
    setPhotoPreviewVisible(false);
    setTempPhotoUri(null);
    handleTakePhoto();
  };

  const handleCancelBeneficiary = () => {
    setBeneficiario(null);
    setValeCodigo(null);
    setDni('');
    setLitrosEntregar('50');
    setCuotaTotal(50);
    setEntregadoPrevio(0);
    setSaldoPendiente(50);
    setTieneEntregaPrevia(false);
    setHasSignature(false);
    setShowSignaturePad(false);
    setPhotoUri(null);
    setPhotoTimestamp('');
    setPhotoGpsCoords(null);
    const hoyDia = getDiasCicloSemanal().find((d) => d.esHoy) || getDiasCicloSemanal()[0];
    setDiaSeleccionado(hoyDia);
    signatureRef.current?.clearSignature();
  };

  // --- SAVE DELIVERY ---
  const handleSignatureOK = async (signatureBase64: string) => {
    if (!beneficiario) return;

    // FOTOGRAFÍA OPCIONAL (Requerimiento operativo: la foto es opcional, no obligatoria)

    const litrosNum = parseFloat(litrosEntregar);
    if (isNaN(litrosNum) || litrosNum <= 0) {
      Alert.alert('Monto inválido', 'Ingrese una cantidad válida de litros a otorgar.');
      return;
    }

    const progId = selectedProg?.id || PROGRAMACION_ACTUAL_ID;
    const cuota = cuotaTotal > 0 ? cuotaTotal : (beneficiario.num_miembros || 1) * DOTACION_SEMANAL_POR_HABITANTE;
    const nuevoTotalEntregado = entregadoPrevio + litrosNum;
    const saldoRestante = Math.max(0, cuota - nuevoTotalEntregado);
    const estadoEntrega = saldoRestante > 0 ? 'PARCIAL' : 'COMPLETA';

    const infoDia = diaSeleccionado?.esHoy
      ? `[Jornada: ${diaSeleccionado.nombre} (${diaSeleccionado.fechaCorta}) - Hoy]`
      : `[Jornada Asignada: ${diaSeleccionado.nombre} (${diaSeleccionado.fechaCorta}) - Regularización/Día diferido]`;

    const obsEntrega = `${infoDia} ${
      saldoRestante > 0
        ? `Entrega parcial de ${litrosNum} Lts. Quedan pendientes ${saldoRestante} Lts por entregar.`
        : `Entrega completa del 100% (${cuota} Lts).`
    }`;

    try {
      const db = await getDatabase();
      const localId = `movil-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
      const nowIso = new Date().toISOString();

      // Garantizar que el beneficiario exista en la tabla local de SQLite con su nombre y DNI reales
      if (beneficiario?.id) {
        const safeDni = beneficiario.dni && String(beneficiario.dni).trim()
          ? String(beneficiario.dni).trim()
          : `SIN-DNI-${beneficiario.id}`;
        await db.runAsync(
          `INSERT OR REPLACE INTO beneficiarios (id, dni, nombres_apellidos, calle_direccion, sector_aahh, mz, lt, num_miembros, telefono)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            beneficiario.id,
            safeDni,
            beneficiario.nombres_apellidos || beneficiario.nombres || `Beneficiario #${beneficiario.id}`,
            beneficiario.calle_direccion || beneficiario.direccion || '-',
            beneficiario.sector_aahh || beneficiario.sector || 'Sector Moyobamba',
            beneficiario.mz || null,
            beneficiario.lt || null,
            Number(beneficiario.num_miembros || 1),
            beneficiario.telefono || null,
          ]
        ).catch(() => {});
      }

      await db.runAsync(
        `INSERT INTO entregas_agua (
          local_id,
          beneficiario_id,
          programacion_id,
          cisterna_id,
          conductor_id,
          cuota_programada,
          litros_entregados,
          saldo_pendiente,
          estado_entrega,
          observaciones_entrega,
          firma_base64,
          foto_local_uri,
          latitud,
          longitud,
          precision_gps,
          altitud,
          fecha_ubicacion,
          fecha_captura,
          dia_entrega,
          fecha_asignada,
          sincronizado,
          sync_status,
          retry_count
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'PENDING', 0)`,
        [
          localId,
          beneficiario.id,
          progId,
          selectedCisternaId,
          selectedConductorId,
          cuota,
          litrosNum,
          saldoRestante,
          estadoEntrega,
          obsEntrega,
          signatureBase64 || null,
          photoUri,
          location?.coords.latitude || null,
          location?.coords.longitude || null,
          location?.coords.accuracy || null,
          location?.coords.altitude || null,
          location ? new Date(location.timestamp).toISOString() : null,
          diaSeleccionado?.esHoy || !diaSeleccionado?.fechaIso
            ? nowIso
            : `${diaSeleccionado.fechaIso}T${new Date().toTimeString().slice(0, 8)}`,
          diaSeleccionado?.nombre || 'Hoy',
          diaSeleccionado?.fechaIso || nowIso.split('T')[0],
        ]
      );

      const diaMsg = diaSeleccionado?.esHoy
        ? `Hoy (${diaSeleccionado.nombre})`
        : `${diaSeleccionado.nombre} (${diaSeleccionado.fechaCorta})`;

      const nombreGuardado = beneficiario.nombres_apellidos || beneficiario.nombres || 'Beneficiario';
      setUltimaEntregaResumen({
        nombre: nombreGuardado,
        litros: litrosNum,
        hora: new Date().toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' }),
      });

      const capUnViaje = Number(
        cisternas.find((c) => c.id === selectedCisternaId)?.capacidad_litros ||
        selectedProg?.cisterna_capacidad_litros ||
        19000
      );
      const acumuladoPrevioDia = entregasDelDia.reduce(
        (acc, curr) => acc + (Number(curr.litros_entregados) || 0),
        0
      );
      const nuevoTotalDia = Math.round((acumuladoPrevioDia + litrosNum) * 100) / 100;
      const limiteViajeActual = viajeActual * capUnViaje;

      // Attempt background sync and refresh local metrics
      const fechaRefresh = diaSeleccionado?.fechaIso;
      syncData()
        .then(() => {
          loadEntregasDelDia(fechaRefresh).catch(() => {});
          loadBeneficiariosSector(progId).catch(() => {});
          loadProgramaciones().catch(() => {});
        })
        .catch(() => {});
      loadBeneficiariosSector(progId).catch(() => {});
      loadProgramaciones().catch(() => {});
      loadEntregasDelDia(fechaRefresh).catch(() => {});

      // Reset Form
      handleCancelBeneficiary();

      if (nuevoTotalDia >= limiteViajeActual && acumuladoPrevioDia < limiteViajeActual) {
        const sigViaje = viajeActual + 1;
        Alert.alert(
          `🚛 Capacidad de Viaje #${viajeActual} Alcanzada`,
          `Entrega de ${litrosNum} L registrada para ${nombreGuardado}.\n\n` +
            `Ha alcanzado ${nuevoTotalDia.toLocaleString('es-PE')} L hoy (meta del Viaje #${viajeActual}: ${limiteViajeActual.toLocaleString('es-PE')} L).\n` +
            `¿Desea pasar al Viaje #${sigViaje} y medir el cloro de la nueva carga?`,
          [
            {
              text: '📷 Escanear Siguiente',
              onPress: () => {
                setViajeActual(sigViaje);
                openQrScanner();
              },
            },
            {
              text: `🚛 Viaje #${sigViaje} + Cloro`,
              onPress: () => {
                setViajeActual(sigViaje);
                setEtapaControl('CARGA');
                setSectorCalidad('Surtidor / Planta');
                setCalidadModalVisible(true);
              },
            },
            {
              text: 'Listo',
              style: 'cancel',
              onPress: () => setViajeActual(sigViaje),
            },
          ]
        );
      } else {
        const tituloAlerta = saldoRestante > 0 ? '🟡 Entrega Parcial Guardada' : '✅ Entrega Registrada';
        const detalleAlerta =
          saldoRestante > 0
            ? `${litrosNum} L para ${nombreGuardado} (${diaMsg}).\nResta en la semana: ${saldoRestante} L.`
            : `${litrosNum} L para ${nombreGuardado} (${diaMsg}).\nCuota semanal cubierta.`;

        Alert.alert(tituloAlerta, detalleAlerta, [
          {
            text: '👥 Ir al Padrón',
            onPress: () => setActiveTab('BENEFICIARIOS'),
          },
          {
            text: '📷 Escanear Siguiente',
            onPress: () => openQrScanner(),
          },
          {
            text: 'Listo',
            style: 'cancel',
          },
        ]);
      }
    } catch (error: any) {
      Alert.alert('Error al guardar', error.message);
    }
  };

  const handleSaveDelivery = () => {
    // 1. Fotografía es OPCIONAL (Requerimiento operativo: la foto no es obligatoria para registrar)
    // 2. Firma digital es OPCIONAL: solo si se habilitó el recuadro y se firmó en pantalla se lee
    if (showSignaturePad && hasSignature) {
      signatureRef.current?.readSignature();
    } else {
      handleSignatureOK('');
    }
  };

  const handleManualSync = async () => {
    setIsSyncing(true);

    let timedOut = false;
    // Timeout de Seguridad: si tarda más de 20s, fuerza isSyncing = false y muestra la alerta solicitada
    const safetyTimer = setTimeout(() => {
      timedOut = true;
      setIsSyncing(false);

      // Ejecutar auto-recuperación en segundo plano por si el backend ya recibió la información
      autoRecoverPendingSync()
        .then((rec) => {
          if (rec.recoveredCount > 0 && selectedProg?.id) {
            loadBeneficiariosSector(selectedProg.id).catch(() => {});
            loadProgramaciones().catch(() => {});
          }
        })
        .catch(() => {});

      Alert.alert(
        'Aviso de Sincronización',
        'La sincronización tardó demasiado. Comprueba si los datos ya figuran en la lista o vuelve a intentar.'
      );
    }, 20000);

    try {
      // 1. Auto-recuperación previa al sincronizar: valida qué registros ya están en PostgreSQL
      const rec = await autoRecoverPendingSync();

      // 2. Ejecutar proceso de sincronización (sube locales + reconcilia eliminaciones de la Web)
      const res = await syncData(true);

      // 3. Reconciliar inmediatamente entregas del día para actualizar la UI antes de la alerta
      await loadEntregasDelDia(diaSeleccionado?.fechaIso);
      if (selectedProg?.id) {
        await loadBeneficiariosSector(selectedProg.id);
        await loadProgramaciones();
      }

      if (timedOut) return;
      clearTimeout(safetyTimer);

      Alert.alert(
        res.success || rec.recoveredCount > 0 ? 'Sincronización Exitosa' : 'Aviso de Sincronización',
        res.message
      );
    } catch (err: any) {
      if (timedOut) return;
      clearTimeout(safetyTimer);
      console.error('Error en sync manual:', err);
      Alert.alert(
        'Aviso de Sincronización',
        'No se pudo conectar con el servidor en este momento. Los datos siguen guardados localmente.'
      );
    } finally {
      clearTimeout(safetyTimer);
      setIsSyncing(false);
      loadEntregasDelDia(diaSeleccionado?.fechaIso).catch(() => {});
    }
  };

  const handleLogoutConfirm = () => {
    Alert.alert(
      'Cerrar Sesión',
      '¿Está seguro de que desea cerrar su sesión en Agua Móvil?',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Sí, Cerrar Sesión',
          style: 'destructive',
          onPress: onLogout,
        },
      ]
    );
  };

  if (qrScannerVisible) {
    return (
      <View style={styles.scannerContainer}>
        <CameraView
          style={StyleSheet.absoluteFill}
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={handleBarCodeScanned}
        />

        {/* SCANNER VIEWFINDER OVERLAY */}
        <View style={styles.scannerOverlay}>
          {/* HEADER */}
          <View style={styles.scannerHeader}>
            <Text style={styles.scannerTitle}>Escanear Vale / QR Único de Sector</Text>
            <Text style={styles.scannerSubtitle}>Apunte al QR de un beneficiario o al QR colectivo de todo el sector</Text>
          </View>

          {/* TARGET SQUARE WITH CORNERS */}
          <View style={styles.targetFrame}>
            <View style={[styles.corner, styles.cornerTL]} />
            <View style={[styles.corner, styles.cornerTR]} />
            <View style={[styles.corner, styles.cornerBL]} />
            <View style={[styles.corner, styles.cornerBR]} />
            <View style={styles.laserLine} />
          </View>

          {/* FOOTER & CANCEL */}
          <View style={styles.scannerFooter}>
            <Text style={styles.scannerHelpText}>
              Alinee el código QR dentro del recuadro verde para escanear automáticamente
            </Text>
            <TouchableOpacity
              style={styles.cancelScannerBtn}
              onPress={() => setQrScannerVisible(false)}
            >
              <Text style={styles.cancelScannerBtnText}>✕ Cerrar Escáner</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    );
  }

  const direccionCompleta = beneficiario
    ? `${beneficiario.mz ? `Mz. ${beneficiario.mz} ` : ''}${beneficiario.lt ? `Lt. ${beneficiario.lt} ` : ''}${beneficiario.calle_direccion || beneficiario.direccion || ''}`.trim()
    : '';

  const activeCisterna = cisternas.find((c) => c.id === selectedCisternaId);

  const getProgMetrics = (prog: any) => {
    if (!prog) return { volRepartido: 0, volPromedio: 0, poblacion: 0, monto: 0 };
    const volRepartido = Number(prog.total_litros || prog.litros_programados || 0);
    const volPromedio = prog.volumen_promedio ? Number(prog.volumen_promedio) : (volRepartido > 0 ? 350 : 0);
    const poblacion = prog.poblacion_beneficiada ? Number(prog.poblacion_beneficiada) : (prog.poblacion_programada || (volRepartido > 0 ? Math.round((volRepartido / 350) * 4) : 0));
    const monto = Number(prog.monto_valorizado || prog.monto_programado || ((volRepartido / 1000) * 39.13));
    return { volRepartido, volPromedio, poblacion, monto };
  };

  const progMetrics = getProgMetrics(selectedProg);

  // Métricas reales y comparativa de la jornada de hoy / día seleccionado
  const fIsoActual = diaSeleccionado?.fechaIso || new Date().toISOString().slice(0, 10);
  const esFechaHoy = diaSeleccionado?.esHoy ?? (fIsoActual === new Date().toISOString().slice(0, 10));

  const litrosEntregadosDia = entregasDelDia.reduce((acc, curr) => acc + (Number(curr.litros_entregados) || 0), 0);
  const distinctBenefIds = new Set(entregasDelDia.map(e => e.beneficiario_id).filter(Boolean));
  const familiasAtendidasDia = distinctBenefIds.size || entregasDelDia.length;
  
  const poblacionAtendidaDia = entregasDelDia.reduce((acc, curr) => acc + (Number(curr.num_miembros) || 1), 0);
  const montoValorizadoDia = Number(((litrosEntregadosDia / 1000) * 39.13).toFixed(2));
  const volPromedioDia = familiasAtendidasDia > 0 ? Math.round(litrosEntregadosDia / familiasAtendidasDia) : 0;

  // Comparativa: Meta por Viaje de Cisterna y Acumulado Diario (Sugerencia 2)
  const capacidadUnViaje = Number(
    activeCisterna?.capacidad_litros || 
    selectedProg?.cisterna_capacidad_litros || 
    selectedProg?.litros_programados || 
    19000
  );
  const viajeCalculadoPorVolumen = litrosEntregadosDia > 0
    ? Math.max(1, Math.ceil(litrosEntregadosDia / capacidadUnViaje))
    : 1;
  const viajeEfectivo = Math.max(viajeActual, viajeCalculadoPorVolumen);
  const metaLitrosDia = viajeEfectivo * capacidadUnViaje;
  const litrosEnViajeActual = Math.min(
    capacidadUnViaje,
    Math.max(0, Math.round((litrosEntregadosDia - (viajeEfectivo - 1) * capacidadUnViaje) * 100) / 100)
  );
  const porcentajeViajeActual = capacidadUnViaje > 0
    ? Math.min(100, Math.round((litrosEnViajeActual / capacidadUnViaje) * 100))
    : 0;

  const totalFamiliasPadrón = beneficiariosSector.length || Number(selectedProg?.total_beneficiarios || selectedProg?.poblacion_programada || 0);
  const familiasPendientesDia = Math.max(0, totalFamiliasPadrón - familiasAtendidasDia);
  const litrosRestantesDia = Math.max(0, metaLitrosDia - litrosEntregadosDia);
  const porcentajeAvanceLitros = metaLitrosDia > 0 ? Math.min(100, Math.round((litrosEntregadosDia / metaLitrosDia) * 100)) : 0;
  const porcentajeAvanceFamilias = totalFamiliasPadrón > 0 ? Math.min(100, Math.round((familiasAtendidasDia / totalFamiliasPadrón) * 100)) : 0;
  const pendientesSyncDiaCount = entregasDelDia.filter((e) => e.sincronizado === 0 || e.sync_status !== 'SYNCED').length;

  // Métricas consolidadas ÚNICAMENTE de la jornada del día (NUNCA mostrar el global acumulado de la programación)
  const diaMetrics = {
    volRepartido: litrosEntregadosDia,
    volPromedio: volPromedioDia,
    poblacion: poblacionAtendidaDia,
    monto: montoValorizadoDia,
    familias: familiasAtendidasDia,
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 40 : 0}
    >
      <ScrollView
        ref={scrollViewRef}
        scrollEnabled={scrollEnabled}
        contentContainerStyle={[styles.container, { paddingBottom: 220 + keyboardHeight }]}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets={true}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={handlePullToRefresh}
            colors={['#0284c7']}
            tintColor="#0284c7"
          />
        }
      >
      {/* HEADER CURVO MODERNO (ORGANIC CURVED HEADER) */}
      <View style={styles.headerModernCurve}>
        {/* ROW 1: IDENTIFICACIÓN DEL USUARIO Y BOTÓN SALIR */}
        <View style={styles.headerTopRow}>
          <View style={styles.headerBrand}>
            <View style={[styles.avatarCircle, { overflow: 'hidden', padding: 0 }]}>
              <Image
                source={require('../../assets/icon.png')}
                style={{ width: '100%', height: '100%' }}
                resizeMode="cover"
              />
            </View>
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Text style={styles.welcomeText} numberOfLines={1}>
                  {user?.nombres ? `${user.nombres.split(' ')[0]} ${user.apellidos ? user.apellidos.split(' ')[0] : ''}` : 'Operador'}
                </Text>
                <View style={{ backgroundColor: 'rgba(255,255,255,0.22)', paddingHorizontal: 5, paddingVertical: 1.5, borderRadius: 6 }}>
                  <Text style={{ color: '#fff', fontSize: 9, fontWeight: '900' }}>AguaTrack</Text>
                </View>
              </View>
              <Text style={styles.roleSubtext} numberOfLines={1}>
                {user?.rol === 'GESTOR_ENTREGA' || user?.rol === 'AYUDANTE'
                  ? '🤝 Gestor de Entrega'
                  : (user?.rol === 'CONDUCTOR' ? '🚚 Conductor de Cisterna' : (user?.rol === 'SUPERVISOR' ? '📋 Supervisor EPS' : (user?.rol || 'Personal EPS')))} • EPS Moyobamba
              </Text>
            </View>
          </View>

          {onLogout && (
            <TouchableOpacity style={styles.logoutBtnPill} onPress={handleLogoutConfirm} activeOpacity={0.85}>
              <Ionicons name="log-out-outline" size={16} color="#ffffff" />
            </TouchableOpacity>
          )}
        </View>

        {/* ROW 2: BARRA DE ACCIONES (ACTUALIZAR Y SINCRONIZAR) */}
        <View style={styles.headerActionsBar}>
          <TouchableOpacity
            style={styles.updateBtnPill}
            onPress={() => setUpdateModalVisible(true)}
            activeOpacity={0.85}
          >
            <Ionicons name="sparkles" size={13} color="#059669" />
            <Text style={styles.updateBtnPillText}>Actualizar</Text>
          </TouchableOpacity>

          <TouchableOpacity style={styles.syncBtnPill} onPress={handleManualSync} disabled={isSyncing} activeOpacity={0.85}>
            {isSyncing ? (
              <ActivityIndicator color="#0284c7" size="small" />
            ) : (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <Ionicons name="sync-outline" size={13} color="#0284c7" />
                <Text style={styles.syncBtnPillText}>Sincronizar</Text>
              </View>
            )}
          </TouchableOpacity>
        </View>
      </View>

      {/* TOP TAB NAVIGATOR (SEGMENTED PILL BAR FLOTANTE - RESPONSIVE SIN COLISIONES) */}
      {(() => {
        const userRole = String(user?.rol || '').toUpperCase();
        const isConductor = userRole === 'CONDUCTOR';

        if (isConductor) {
          return (
            <View style={styles.topTabsBarPill}>
              <View style={[styles.topTabBtnPill, styles.topTabBtnPillActive, { flex: 1, flexDirection: 'row', gap: 6 }]}>
                <MaterialCommunityIcons name="truck-fast-outline" size={16} color="#ffffff" />
                <Text style={styles.topTabTextActive}>
                  Hoja de Ruta (Conductor)
                </Text>
                <View style={styles.activeDotIndicator} />
              </View>
            </View>
          );
        }

        return (
          <View style={styles.topTabsBarPill}>
            <TouchableOpacity
              style={[styles.topTabBtnPill, activeTab === 'PROGRAMACION' && styles.topTabBtnPillActive]}
              onPress={() => setActiveTab('PROGRAMACION')}
              activeOpacity={0.85}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 }}>
                <Ionicons name="calendar-outline" size={13} color={activeTab === 'PROGRAMACION' ? '#ffffff' : '#64748b'} />
                <Text style={[styles.topTabText, activeTab === 'PROGRAMACION' && styles.topTabTextActive]} numberOfLines={1}>
                  Ruta
                </Text>
              </View>
              {activeTab === 'PROGRAMACION' && <View style={styles.activeDotIndicator} />}
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.topTabBtnPill, activeTab === 'BENEFICIARIOS' && styles.topTabBtnPillActive]}
              onPress={() => {
                setActiveTab('BENEFICIARIOS');
                if (selectedProg?.id && beneficiariosSector.length === 0) {
                  loadBeneficiariosSector(selectedProg.id);
                }
              }}
              activeOpacity={0.85}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 }}>
                <Ionicons name="people-outline" size={13} color={activeTab === 'BENEFICIARIOS' ? '#ffffff' : '#64748b'} />
                <Text style={[styles.topTabText, activeTab === 'BENEFICIARIOS' && styles.topTabTextActive]} numberOfLines={1}>
                  Padrón ({beneficiariosSector.length})
                </Text>
              </View>
              {activeTab === 'BENEFICIARIOS' && <View style={styles.activeDotIndicator} />}
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.topTabBtnPill, activeTab === 'REPARTO' && styles.topTabBtnPillActive]}
              onPress={() => setActiveTab('REPARTO')}
              activeOpacity={0.85}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 }}>
                <Ionicons name="water-outline" size={13} color={activeTab === 'REPARTO' ? '#ffffff' : '#64748b'} />
                <Text style={[styles.topTabText, activeTab === 'REPARTO' && styles.topTabTextActive]} numberOfLines={1}>
                  Entrega
                </Text>
              </View>
              {activeTab === 'REPARTO' && <View style={styles.activeDotIndicator} />}
            </TouchableOpacity>
          </View>
        );
      })()}

      {/* ─── VISTA 1: MI PROGRAMACIÓN Y HOJA DE RUTA ─────────────────────── */}
      {activeTab === 'PROGRAMACION' ? (
        !selectedProg ? (
          <View style={styles.noProgCard}>
            <Ionicons name="clipboard-outline" size={36} color="#0284c7" />
            <Text style={styles.noProgTitle}>Sin Asignación Activa</Text>
            <Text style={styles.noProgSubtitle}>
              El usuario {user?.nombres || user?.email} ({user?.rol || 'Personal'}) no cuenta con una cisterna ni programación asignada actualmente en la base de datos de EPS Moyobamba.
            </Text>
            <TouchableOpacity style={styles.refreshBtnInline} onPress={loadProgramaciones} activeOpacity={0.8}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Ionicons name="refresh-outline" size={14} color="#0284c7" />
                <Text style={styles.refreshBtnInlineText}>Actualizar Asignaciones</Text>
              </View>
            </TouchableOpacity>
          </View>
        ) : (
        <View style={styles.progViewContainer}>
          {/* SELECTOR DE PROGRAMACIONES SI EXISTEN MÁS DE UNA */}
          {programaciones.length > 1 && (
            <View style={{ marginBottom: 2 }}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexDirection: 'row' }}>
                {programaciones.map((p) => (
                  <TouchableOpacity
                    key={p.id}
                    style={[
                      styles.progChip,
                      selectedProg?.id === p.id && styles.progChipActive
                    ]}
                    onPress={() => {
                      setSelectedProg(p);
                      if (p.cisterna_id) setSelectedCisternaId(p.cisterna_id);
                      if (p.conductor_id) setSelectedConductorId(p.conductor_id);
                    }}
                    activeOpacity={0.8}
                  >
                    <Text style={[styles.progChipText, selectedProg?.id === p.id && styles.progChipTextActive]}>
                      Ruta #{p.id} • {p.cisterna_placa || 'Cisterna'}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          )}

          {/* CARD 1: CAMIÓN CISTERNA ASIGNADO (MATERIAL DESIGN COMPACTO) */}
          <View style={styles.cisternaDetailCard}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1, marginRight: 8 }}>
                <View style={styles.cisternaIconCircle}>
                  <MaterialCommunityIcons name="truck-fast-outline" size={24} color="#0284c7" />
                </View>
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Text style={styles.cisternaPlacaTitle} numberOfLines={1}>
                      {selectedProg?.cisterna_placa || activeCisterna?.placa || 'Sin cisterna'}
                    </Text>
                    <Text style={{ fontSize: 10.5, fontWeight: '800', color: '#0284c7', backgroundColor: '#e0f2fe', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 8 }}>
                      Ruta #{selectedProg?.id || 1}
                    </Text>
                  </View>
                  <Text style={styles.cisternaMarcaText} numberOfLines={1}>
                    {selectedProg?.cisterna_marca || activeCisterna?.marca_modelo || 'Flota EPS'} • {selectedProg?.cisterna_capacidad_m3 || activeCisterna?.capacidad_m3 || 19} m³ ({Number(selectedProg?.cisterna_capacidad_litros || activeCisterna?.capacidad_litros || 19000).toLocaleString('es-PE')} L)
                  </Text>
                </View>
              </View>

              <View style={styles.operativoPill}>
                <Text style={styles.operativoText}>ACTIVO</Text>
              </View>
            </View>
          </View>

          {/* CARD 2: CUADRILLA ASIGNADA (CONDUCTOR Y AYUDANTE) */}
          <View style={styles.cuadrillaCard}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 10 }}>
              <Ionicons name="people-outline" size={17} color="#0284c7" />
              <Text style={styles.sectoresCardTitle}>Cuadrilla de Distribución Asignada</Text>
            </View>

            <View style={styles.cuadrillaRow}>
              {/* CONDUCTOR */}
              <View style={styles.cuadrillaMemberBox}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                  <Ionicons name="person-outline" size={13} color="#0284c7" />
                  <Text style={styles.cuadrillaRoleLabel}>CONDUCTOR</Text>
                </View>
                <Text style={styles.cuadrillaMemberName} numberOfLines={2}>
                  {selectedProg?.conductor_nombre || 'Sin conductor'}
                </Text>
                {selectedProg?.conductor_telefono && (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 3 }}>
                    <Ionicons name="call-outline" size={11} color="#64748b" />
                    <Text style={styles.cuadrillaMemberContact}>{selectedProg.conductor_telefono}</Text>
                  </View>
                )}
              </View>

              {/* AYUDANTE */}
              <View style={[styles.cuadrillaMemberBox, { backgroundColor: selectedProg?.ayudante_nombre ? '#f0fdf4' : '#f8fafc', borderColor: selectedProg?.ayudante_nombre ? '#bbf7d0' : '#e2e8f0' }]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                  <Ionicons name="person-outline" size={13} color={selectedProg?.ayudante_nombre ? '#15803d' : '#64748b'} />
                  <Text style={[styles.cuadrillaRoleLabel, { color: selectedProg?.ayudante_nombre ? '#15803d' : '#64748b' }]}>
                    AYUDANTE
                  </Text>
                </View>
                <Text style={[styles.cuadrillaMemberName, { color: selectedProg?.ayudante_nombre ? '#14532d' : '#94a3b8' }]} numberOfLines={2}>
                  {selectedProg?.ayudante_nombre || 'Sin ayudante'}
                </Text>
                {selectedProg?.ayudante_telefono ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 3 }}>
                    <Ionicons name="call-outline" size={11} color="#64748b" />
                    <Text style={styles.cuadrillaMemberContact}>{selectedProg.ayudante_telefono}</Text>
                  </View>
                ) : (
                  <Text style={{ fontSize: 10, color: '#94a3b8', marginTop: 3 }}>Unipersonal</Text>
                )}
              </View>
            </View>
          </View>

          {/* CARD 3: SECTORES ASIGNADOS Y PADRÓN DE BENEFICIARIOS */}
          <View
            style={styles.sectoresCard}
            onLayout={(e) => setProgBenefCardY(e.nativeEvent.layout.y)}
          >
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1, marginRight: 8 }}>
                <Ionicons name="location-outline" size={17} color="#0284c7" />
                <Text style={[styles.sectoresCardTitle, { flexShrink: 1 }]} numberOfLines={1}>
                  Sectores Asignados
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => {
                  setActiveTab('BENEFICIARIOS');
                  if (selectedProg?.id && beneficiariosSector.length === 0) {
                    loadBeneficiariosSector(selectedProg.id);
                  }
                }}
                activeOpacity={0.7}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 4,
                  backgroundColor: '#f0f9ff',
                  paddingHorizontal: 9,
                  paddingVertical: 5,
                  borderRadius: 14,
                  borderWidth: 1,
                  borderColor: '#bae6fd'
                }}
              >
                <Text style={{ fontSize: 11, fontWeight: '700', color: '#0284c7' }}>Padrón Completo</Text>
                <Ionicons name="arrow-forward" size={12} color="#0284c7" />
              </TouchableOpacity>
            </View>

            {/* SECTORES FILTER PILLS */}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingVertical: 4 }}>
              <TouchableOpacity
                style={[
                  styles.sectorFilterPill,
                  sectorSeleccionado === 'TODOS' && styles.sectorFilterPillActive
                ]}
                onPress={() => setSectorSeleccionado('TODOS')}
                activeOpacity={0.8}
              >
                <Ionicons
                  name="grid-outline"
                  size={12}
                  color={sectorSeleccionado === 'TODOS' ? '#ffffff' : '#0369a1'}
                />
                <Text
                  style={[
                    styles.sectorFilterPillText,
                    sectorSeleccionado === 'TODOS' && styles.sectorFilterPillTextActive
                  ]}
                >
                  Todos ({beneficiariosSector.length})
                </Text>
              </TouchableOpacity>

              {(selectedProg?.zona ? selectedProg.zona.split(',') : []).map((secRaw: string, idx: number) => {
                const secName = secRaw.trim();
                if (!secName) return null;
                const isSelected = sectorSeleccionado.toLowerCase() === secName.toLowerCase();
                const count = beneficiariosSector.filter((b) =>
                  (b.sector || b.sector_aahh || '').toLowerCase().includes(secName.toLowerCase())
                ).length;

                return (
                  <TouchableOpacity
                    key={idx}
                    style={[
                      styles.sectorFilterPill,
                      isSelected && styles.sectorFilterPillActive
                    ]}
                    onPress={() => setSectorSeleccionado(isSelected ? 'TODOS' : secName)}
                    activeOpacity={0.8}
                  >
                    <Ionicons
                      name="navigate-outline"
                      size={12}
                      color={isSelected ? '#ffffff' : '#0369a1'}
                    />
                    <Text
                      style={[
                        styles.sectorFilterPillText,
                        isSelected && styles.sectorFilterPillTextActive
                      ]}
                    >
                      {secName} ({count})
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            <View style={styles.sectoresMetaRow}>
              <View style={[styles.metaItem, { flex: 1.4, paddingRight: 8 }]}>
                <Text style={styles.metaLabel}>DÍAS DE ATENCIÓN</Text>
                <Text style={styles.metaValue} numberOfLines={2}>
                  {formatDiasSemana(selectedProg?.dias_semana)}
                </Text>
              </View>
              <View style={[styles.metaItem, { flex: 1 }]}>
                <Text style={styles.metaLabel}>VIAJES PROGRAMADOS</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 3 }}>
                  <Ionicons name="flag-outline" size={13} color="#0284c7" />
                  <Text style={styles.metaValue}>{selectedProg?.viajes_estimados || 2} Viajes</Text>
                </View>
              </View>
            </View>

            {/* SECCIÓN DESPLEGADA DE BENEFICIARIOS DEL SECTOR */}
            <View style={{ marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: '#f1f5f9' }}>
              {/* TARJETA DE AVANCE SEMANAL DEL SECTOR */}
              {(() => {
                const secFiltrados = beneficiariosSector.filter((b) => {
                  if (sectorSeleccionado === 'TODOS') return true;
                  return (b.sector || b.sector_aahh || '').toLowerCase().includes(sectorSeleccionado.toLowerCase());
                });
                const totalFamilias = secFiltrados.length;
                const atendidas = secFiltrados.filter(b => b.atendido_esta_semana).length;
                const pendientes = totalFamilias - atendidas;
                const cuotaTotalLts = secFiltrados.reduce((acc, b) => acc + Number(b.cuota_semanal || 700), 0);
                const entregadosLts = secFiltrados.reduce((acc, b) => acc + Number(b.litros_esta_semana || 0), 0);
                const saldoLts = Math.max(0, cuotaTotalLts - entregadosLts);
                const pct = cuotaTotalLts > 0 ? Math.min(100, Math.round((entregadosLts / cuotaTotalLts) * 100)) : (totalFamilias > 0 ? Math.round((atendidas / totalFamilias) * 100) : 0);

                return (
                  <View style={styles.sectorWeeklyProgressBox}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                        <Ionicons name="stats-chart" size={13} color="#0369a1" />
                        <Text style={styles.sectorWeeklyTitle}>
                          Avance Semanal: <Text style={{ fontWeight: '800', color: '#0369a1' }}>{sectorSeleccionado === 'TODOS' ? 'General' : sectorSeleccionado}</Text>
                        </Text>
                      </View>
                      <View style={[styles.sectorWeeklyBadge, { backgroundColor: pct >= 100 ? '#dcfce7' : (pct > 0 ? '#e0f2fe' : '#f1f5f9') }]}>
                        <Text style={[styles.sectorWeeklyBadgeText, { color: pct >= 100 ? '#15803d' : (pct > 0 ? '#0369a1' : '#64748b') }]}>
                          {pct}% Cubierto
                        </Text>
                      </View>
                    </View>

                    {/* BARRA DE PROGRESO VISUAL DEL SECTOR */}
                    <View style={styles.sectorProgressBarBg}>
                      <View style={[styles.sectorProgressBarFill, { width: `${Math.max(pct, 2)}%`, backgroundColor: pct >= 100 ? '#10b981' : '#0284c7' }]} />
                    </View>

                    {/* 3 INDICADORES CLAVE DEL SECTOR */}
                    <View style={styles.sectorMetricsRow}>
                      <View style={styles.sectorMetricBox}>
                        <Text style={styles.sectorMetricLabel}>ENTREGADO SEMANA</Text>
                        <Text style={[styles.sectorMetricVal, { color: '#0284c7' }]}>{entregadosLts.toLocaleString()} L</Text>
                        <Text style={styles.sectorMetricSub}>Meta: {cuotaTotalLts.toLocaleString()} L</Text>
                      </View>
                      <View style={styles.sectorMetricBox}>
                        <Text style={styles.sectorMetricLabel}>FAMILIAS ATENDIDAS</Text>
                        <Text style={[styles.sectorMetricVal, { color: '#15803d' }]}>{atendidas}/{totalFamilias}</Text>
                        <Text style={styles.sectorMetricSub}>{pendientes} pendientes</Text>
                      </View>
                      <View style={styles.sectorMetricBox}>
                        <Text style={styles.sectorMetricLabel}>SALDO POR REPARTIR</Text>
                        <Text style={[styles.sectorMetricVal, { color: pendientes > 0 ? '#b45309' : '#15803d' }]}>{saldoLts.toLocaleString()} L</Text>
                        <Text style={styles.sectorMetricSub}>{(saldoLts / 1000).toFixed(1)} m³ resta</Text>
                      </View>
                    </View>
                  </View>
                );
              })()}

              {/* BOTÓN ENTREGA COMPLETA EN DEPÓSITO ÚNICO DEL SECTOR */}
              <TouchableOpacity
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                  backgroundColor: '#0284c7',
                  paddingVertical: 10,
                  paddingHorizontal: 14,
                  borderRadius: 12,
                  marginBottom: 10,
                }}
                onPress={() => handleOpenDepositoModal(sectorSeleccionado)}
                activeOpacity={0.85}
              >
                <Ionicons name="water" size={16} color="#ffffff" />
                <Text style={{ color: '#ffffff', fontSize: 12, fontWeight: '800' }}>
                  🚰 Entrega en Depósito Único por Sector
                </Text>
              </TouchableOpacity>

              {/* BÚSQUEDA RÁPIDA EN EL SECTOR */}
              <View style={styles.sectorMiniSearchWrapper}>
                <Ionicons name="search-outline" size={14} color="#64748b" style={{ marginRight: 6 }} />
                <TextInput
                  style={styles.sectorMiniSearchInput}
                  placeholder="Buscar beneficiario (Nombre, DNI, Vale)..."
                  placeholderTextColor="#94a3b8"
                  value={filtroBeneficiario}
                  onChangeText={setFiltroBeneficiario}
                  autoCapitalize="none"
                  onFocus={() => {
                    focusScrollTo('MAIN', progBenefCardY > 0 ? progBenefCardY + 210 : 560);
                  }}
                />
                {filtroBeneficiario ? (
                  <TouchableOpacity onPress={() => setFiltroBeneficiario('')} style={{ padding: 2 }}>
                    <Ionicons name="close-circle" size={14} color="#94a3b8" />
                  </TouchableOpacity>
                ) : null}
              </View>

              {/* LISTA RÁPIDA DE BENEFICIARIOS (HASTA 6 CON BOTÓN DE EXPANDIR) */}
              {loadingBeneficiarios ? (
                <View style={{ paddingVertical: 14, alignItems: 'center' }}>
                  <ActivityIndicator size="small" color="#0284c7" />
                  <Text style={{ fontSize: 11, color: '#64748b', marginTop: 4 }}>Cargando beneficiarios...</Text>
                </View>
              ) : (() => {
                const query = filtroBeneficiario.trim().toLowerCase();
                const secFiltrados = beneficiariosSector.filter((b) => {
                  const matchSec = sectorSeleccionado === 'TODOS' || 
                    (b.sector || b.sector_aahh || '').toLowerCase().includes(sectorSeleccionado.toLowerCase());
                  if (!matchSec) return false;
                  if (!query) return true;
                  return (b.nombres && b.nombres.toLowerCase().includes(query)) ||
                    (b.nombres_apellidos && b.nombres_apellidos.toLowerCase().includes(query)) ||
                    (b.dni && b.dni.includes(query)) ||
                    (b.vale_codigo && b.vale_codigo.toLowerCase().includes(query)) ||
                    (b.sector && b.sector.toLowerCase().includes(query));
                });

                if (secFiltrados.length === 0) {
                  return (
                    <View style={{ paddingVertical: 14, alignItems: 'center' }}>
                      <Text style={{ fontSize: 11.5, color: '#94a3b8', fontStyle: 'italic' }}>
                        {beneficiariosSector.length === 0
                          ? 'Cargando padrón del sector...'
                          : `Sin beneficiarios encontrados con el filtro aplicado.`}
                      </Text>
                    </View>
                  );
                }

                // Mostrar primeros 6 beneficiarios para mantener la vista fluida
                const previewList = secFiltrados.slice(0, 6);

                return (
                  <View style={{ gap: 8, marginTop: 6 }}>
                    {previewList.map((b) => {
                      const atendido = !!b.atendido_esta_semana;
                      const cuota = Number(b.cuota_semanal || 700);
                      const entregado = Number(b.litros_esta_semana || 0);
                      const saldo = Math.max(0, cuota - entregado);
                      const pctBenef = cuota > 0 ? Math.min(100, Math.round((entregado / cuota) * 100)) : 0;

                      return (
                        <View key={b.id || b.dni} style={styles.progBenefItemRow}>
                          <View style={{ flex: 1, minWidth: 0, marginRight: 8 }}>
                            <Text style={styles.progBenefItemName} numberOfLines={1}>
                              {b.nombres || b.nombres_apellidos}
                            </Text>
                            <Text style={styles.progBenefItemSub} numberOfLines={1}>
                              DNI: <Text style={{ fontWeight: '700', color: '#0f172a' }}>{b.dni}</Text> • 📍 {b.sector || 'Sector'}
                            </Text>

                            {/* AVANCE SEMANAL INDIVIDUAL DEL BENEFICIARIO */}
                            <View style={{ marginTop: 4 }}>
                              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 2 }}>
                                <Text style={{ fontSize: 9.5, fontWeight: '700', color: '#64748b' }}>
                                  Semanal: <Text style={{ color: atendido ? '#15803d' : '#0284c7' }}>{entregado}/{cuota} L</Text>
                                  {saldo > 0 ? ` (Resta: ${saldo} L)` : ''}
                                </Text>
                                <Text style={{ fontSize: 9.5, fontWeight: '800', color: atendido ? '#15803d' : (entregado > 0 ? '#b45309' : '#64748b') }}>
                                  {pctBenef}%
                                </Text>
                              </View>
                              <View style={styles.benefMiniProgressBarBg}>
                                <View style={[styles.benefMiniProgressBarFill, { width: `${Math.max(pctBenef, 3)}%`, backgroundColor: atendido ? '#10b981' : (entregado > 0 ? '#f59e0b' : '#cbd5e1') }]} />
                              </View>
                            </View>
                          </View>

                          <View style={{ alignItems: 'flex-end', gap: 4, flexShrink: 0 }}>
                            <View style={atendido ? styles.benefStatusOk : styles.benefStatusPending}>
                              <Ionicons
                                name={atendido ? "checkmark-circle" : "time-outline"}
                                size={10}
                                color={atendido ? "#059669" : "#b45309"}
                                style={{ marginRight: 2 }}
                              />
                              <Text style={atendido ? styles.benefStatusOkText : styles.benefStatusPendingText}>
                                {atendido ? 'Atendido' : 'Pendiente'}
                              </Text>
                            </View>

                            <TouchableOpacity
                              style={styles.progBenefDeliverBtn}
                              onPress={() => seleccionarBeneficiarioFinal(b)}
                              activeOpacity={0.8}
                            >
                              <Ionicons name="water" size={11} color="#ffffff" />
                              <Text style={styles.progBenefDeliverBtnText}>Entregar</Text>
                            </TouchableOpacity>
                          </View>
                        </View>
                      );
                    })}

                    {secFiltrados.length > 6 && (
                      <TouchableOpacity
                        style={styles.progBenefViewAllBtn}
                        onPress={() => {
                          setActiveTab('BENEFICIARIOS');
                        }}
                        activeOpacity={0.8}
                      >
                        <Text style={styles.progBenefViewAllBtnText}>
                          Ver los {secFiltrados.length} beneficiarios en padrón completo
                        </Text>
                        <Ionicons name="arrow-forward" size={13} color="#0284c7" />
                      </TouchableOpacity>
                    )}
                  </View>
                );
              })()}
            </View>
          </View>

          {/* CARD 4: CONTROL SANITARIO TDR */}
          <View style={styles.tdrCalidadCard}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Ionicons name="flask-outline" size={16} color="#0284c7" />
                <Text style={styles.tdrCardTitle}>Control Sanitario TDR</Text>
              </View>
              <TouchableOpacity
                style={styles.btnMedirMini}
                onPress={handleOpenCalidadModal}
                activeOpacity={0.8}
              >
                <Ionicons name="flask-outline" size={12} color="#0284c7" />
                <Text style={styles.btnMedirMiniText}>Medir Test</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.tdrStepsRow}>
              <View style={[styles.tdrStepBox, { backgroundColor: '#e0f2fe', borderColor: '#bae6fd' }]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <Ionicons name="water-outline" size={11} color="#0369a1" />
                  <Text style={{ fontSize: 11, fontWeight: '800', color: '#0369a1' }}>1. Al Cargar</Text>
                </View>
                <Text style={{ fontSize: 9.5, color: '#0284c7' }}>Surtidor / Planta</Text>
                <Text style={{ fontSize: 11, fontWeight: '800', color: '#0f172a', marginTop: 3 }}>
                  Cloro: {cloroPpm} ppm
                </Text>
              </View>

              <View style={[styles.tdrStepBox, { backgroundColor: '#dcfce7', borderColor: '#bbf7d0' }]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <MaterialCommunityIcons name="truck-delivery-outline" size={11} color="#15803d" />
                  <Text style={{ fontSize: 11, fontWeight: '800', color: '#15803d' }}>2. En Ruta</Text>
                </View>
                <Text style={{ fontSize: 9.5, color: '#16a34a' }}>Grifo en Sector</Text>
                <Text style={{ fontSize: 11, fontWeight: '800', color: '#0f172a', marginTop: 3 }}>
                  Turb: {turbiedadNtu} NTU
                </Text>
              </View>
            </View>
          </View>

          {/* CARD 5: AVANCE DE JORNADA & COMPARATIVA DIARIA (MATERIAL DESIGN 3) */}
          <View style={styles.avanceCard}>
            {/* ENCABEZADO EN UNA SOLA FILA LIMPIA */}
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1, marginRight: 8 }}>
                <Ionicons name="calendar" size={16} color="#0284c7" />
                <Text style={styles.avanceFechaTitle} numberOfLines={1}>
                  {getFechaLarga(diaSeleccionado)}
                </Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <TouchableOpacity 
                  style={styles.btnCambiarDiaInline}
                  onPress={() => setDiaPickerModalVisible(true)}
                  activeOpacity={0.75}
                >
                  <Ionicons name="swap-horizontal" size={12} color="#0284c7" />
                  <Text style={styles.btnCambiarDiaInlineText}>Día</Text>
                </TouchableOpacity>
                <View style={[
                  styles.avanceBadgeJornada,
                  esFechaHoy ? styles.avanceBadgeJornadaHoy : styles.avanceBadgeJornadaDiferido
                ]}>
                  <Text style={[
                    styles.avanceBadgeJornadaText,
                    esFechaHoy ? styles.avanceBadgeJornadaTextHoy : styles.avanceBadgeJornadaTextDiferido
                  ]}>
                    {esFechaHoy ? '🟢 HOY' : `⚠️ ${diaSeleccionado?.codigo || 'DÍA'}`}
                  </Text>
                </View>
              </View>
            </View>

            {/* COMPARATIVA DE JORNADA: META PROGRAMADA VS DESPACHADO REAL */}
            <View style={styles.comparativaContainer}>
              <View style={styles.comparativaCol}>
                <Text style={styles.comparativaColLabel}>META CISTERNA</Text>
                <Text style={styles.comparativaColValue}>
                  {metaLitrosDia.toLocaleString('es-PE')} L
                </Text>
                <Text style={styles.comparativaColSub}>
                  👥 {totalFamiliasPadrón} fam. en padrón
                </Text>
              </View>

              <View style={styles.comparativaDivider} />

              <View style={[styles.comparativaCol, { alignItems: 'flex-end' }]}>
                <Text style={[styles.comparativaColLabel, { color: '#0284c7' }]}>ENTREGADO HOY</Text>
                <Text style={[styles.comparativaColValue, { color: '#0284c7' }]}>
                  {diaMetrics.volRepartido.toLocaleString('es-PE')} L
                </Text>
                <Text style={[styles.comparativaColSub, { color: '#0369a1', fontWeight: '800' }]}>
                  ✅ {diaMetrics.familias} fam. • Resta {litrosRestantesDia.toLocaleString('es-PE')} L
                </Text>
              </View>
            </View>

            {/* CONTROL DE VIAJES DE CISTERNA (SUGERENCIA 2) */}
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8, backgroundColor: '#f8fafc', padding: 6, borderRadius: 12, borderWidth: 1, borderColor: '#e2e8f0' }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                <MaterialCommunityIcons name="truck-fast-outline" size={15} color="#0284c7" />
                <Text style={{ fontSize: 11, fontWeight: '800', color: '#334155' }}>
                  Carga / Viaje:
                </Text>
              </View>
              <View style={{ flexDirection: 'row', gap: 5 }}>
                {[1, 2, 3].map((numV) => {
                  const isCurrentV = viajeEfectivo === numV;
                  return (
                    <TouchableOpacity
                      key={`viaje-btn-${numV}`}
                      onPress={() => setViajeActual(numV)}
                      style={{
                        paddingHorizontal: 10,
                        paddingVertical: 4,
                        borderRadius: 999,
                        backgroundColor: isCurrentV ? '#0284c7' : '#ffffff',
                        borderWidth: 1,
                        borderColor: isCurrentV ? '#0284c7' : '#cbd5e1',
                      }}
                      activeOpacity={0.8}
                    >
                      <Text style={{ fontSize: 10.5, fontWeight: '800', color: isCurrentV ? '#ffffff' : '#475569' }}>
                        Viaje #{numV}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            {/* BARRA VISUAL DE PROGRESO DE CISTERNA */}
            <View style={[styles.progressBarWrapper, { paddingVertical: 8 }]}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                <Text style={styles.progressBarLabel}>
                  Avance Viaje #{viajeEfectivo} ({litrosEnViajeActual.toLocaleString('es-PE')} / {capacidadUnViaje.toLocaleString('es-PE')} L)
                </Text>
                <Text style={styles.progressBarPercent}>{porcentajeViajeActual}%</Text>
              </View>
              <View style={styles.progressBarTrack}>
                <View style={[styles.progressBarFill, { width: `${Math.min(100, Math.max(0, porcentajeViajeActual))}%` }]} />
              </View>
            </View>

            {/* 4 MÉTRICAS COMPACTAS SIN SUBTEXTOS REDUNDANTES */}
            <View style={styles.metricsQuadGrid}>
              <View style={[styles.metricQuadCard, { backgroundColor: '#f0f9ff', borderColor: '#bae6fd', paddingVertical: 8 }]}>
                <Text style={[styles.metricQuadTag, { color: '#0369a1' }]}>🚰 VOLUMEN</Text>
                <Text style={[styles.metricQuadValue, { color: '#0369a1' }]}>
                  {(diaMetrics.volRepartido / 1000).toFixed(2)} m³
                </Text>
              </View>

              <View style={[styles.metricQuadCard, { backgroundColor: '#eef2ff', borderColor: '#c7d2fe', paddingVertical: 8 }]}>
                <Text style={[styles.metricQuadTag, { color: '#3730a3' }]}>📊 PROMEDIO</Text>
                <Text style={[styles.metricQuadValue, { color: '#3730a3' }]}>
                  {diaMetrics.volPromedio.toLocaleString()} L/fam
                </Text>
              </View>

              <View style={[styles.metricQuadCard, { backgroundColor: '#faf5ff', borderColor: '#e9d5ff', paddingVertical: 8 }]}>
                <Text style={[styles.metricQuadTag, { color: '#6b21a8' }]}>👥 POBLACIÓN</Text>
                <Text style={[styles.metricQuadValue, { color: '#6b21a8' }]}>
                  {diaMetrics.poblacion.toLocaleString()} hab.
                </Text>
              </View>

              <View style={[styles.metricQuadCard, { backgroundColor: '#f0fdf4', borderColor: '#bbf7d0', paddingVertical: 8 }]}>
                <Text style={[styles.metricQuadTag, { color: '#166534' }]}>💰 SUBSIDIO</Text>
                <Text style={[styles.metricQuadValue, { color: '#166534' }]}>
                  S/. {diaMetrics.monto.toFixed(2)}
                </Text>
              </View>
            </View>

            {/* BOTONES DE AUDITORÍA Y CIERRE DE JORNADA (SUGERENCIA 4) */}
            <View style={{ gap: 8 }}>
              <TouchableOpacity
                style={styles.btnVerDetalleEntregas}
                onPress={() => setModalEntregasDiaVisible(true)}
                activeOpacity={0.82}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                  <View style={styles.iconBoxDetalleEntregas}>
                    <Ionicons name="clipboard-outline" size={18} color="#0284c7" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.btnVerDetalleEntregasText}>
                      Entregas de Hoy ({entregasDelDia.length})
                    </Text>
                    <Text style={styles.btnVerDetalleEntregasSub}>
                      {entregasDelDia.length > 0
                        ? `${diaMetrics.volRepartido.toLocaleString('es-PE')} L • ${diaMetrics.familias} familias`
                        : 'Sin entregas registradas hoy'}
                    </Text>
                  </View>
                </View>
                <Ionicons name="chevron-forward" size={18} color="#0284c7" />
              </TouchableOpacity>

              <TouchableOpacity
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  backgroundColor: jornadaCerradaHoy ? '#dcfce7' : '#f0fdf4',
                  borderWidth: 1.5,
                  borderColor: '#86efac',
                  borderRadius: 14,
                  paddingVertical: 10,
                  paddingHorizontal: 12,
                }}
                onPress={() => setCierreJornadaModalVisible(true)}
                activeOpacity={0.82}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                  <Ionicons
                    name={jornadaCerradaHoy ? 'checkmark-done-circle' : 'shield-checkmark-outline'}
                    size={18}
                    color="#15803d"
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 12.5, fontWeight: '800', color: '#166534' }}>
                      {jornadaCerradaHoy ? '✅ Jornada Verificada y Cerrada' : 'Cerrar Jornada del Día'}
                    </Text>
                    <Text style={{ fontSize: 10.5, color: '#15803d', fontWeight: '600' }}>
                      {pendientesSyncDiaCount > 0
                        ? `⚠️ ${pendientesSyncDiaCount} entrega(s) por sincronizar`
                        : '100% sincronizado • Ver acta resumen'}
                    </Text>
                  </View>
                </View>
                <Ionicons name="chevron-forward" size={16} color="#15803d" />
              </TouchableOpacity>
            </View>
          </View>

          {/* BOTÓN PRINCIPAL DE ACCIÓN: CONDUCCIÓN VS REGISTRO COORDINADOR */}
          {String(user?.rol || '').toUpperCase() === 'CONDUCTOR' ? (
            <View style={[styles.btnIniciarReparto, { backgroundColor: '#059669' }]}>
              <MaterialCommunityIcons name="truck-fast-outline" size={20} color="#ffffff" />
              <Text style={styles.btnIniciarRepartoText}>
                CISTERNA EN RUTA
              </Text>
              <Ionicons name="checkmark-circle-outline" size={16} color="#d1fae5" />
            </View>
          ) : (
            <TouchableOpacity
              style={styles.btnIniciarReparto}
              onPress={() => setActiveTab('REPARTO')}
              activeOpacity={0.88}
            >
              <Ionicons name="water-outline" size={18} color="#ffffff" />
              <Text style={styles.btnIniciarRepartoText}>
                REGISTRAR ENTREGA
              </Text>
              <Ionicons name="arrow-forward" size={16} color="#ffffff" />
            </TouchableOpacity>
          )}
        </View>
        )
      ) : activeTab === 'BENEFICIARIOS' ? (
        /* ─── VISTA 2: LISTA DE BENEFICIARIOS POR SECTOR PROGRAMADO ───── */
        <View style={styles.beneficiariosViewContainer}>
          {/* HEADER RESUMEN SECTOR */}
          <View style={styles.benefHeaderCard}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Ionicons name="people" size={18} color="#0284c7" />
                <Text style={styles.benefHeaderTitle}>Beneficiarios Asignados</Text>
              </View>
              <TouchableOpacity
                onPress={() => loadBeneficiariosSector(selectedProg?.id)}
                style={styles.benefRefreshBtn}
                activeOpacity={0.7}
              >
                <Ionicons name="refresh-outline" size={14} color="#0284c7" />
                <Text style={styles.benefRefreshText}>Actualizar</Text>
              </TouchableOpacity>
            </View>

            <Text style={styles.benefSubtitle}>
              Sectores: <Text style={{ fontWeight: '700', color: '#0369a1' }}>{selectedProg?.zona || 'Todos los sectores'}</Text>
            </Text>

            {/* SECTORES FILTER PILLS */}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingVertical: 4 }}>
              <TouchableOpacity
                style={[
                  styles.sectorFilterPill,
                  sectorSeleccionado === 'TODOS' && styles.sectorFilterPillActive
                ]}
                onPress={() => setSectorSeleccionado('TODOS')}
                activeOpacity={0.8}
              >
                <Ionicons
                  name="grid-outline"
                  size={12}
                  color={sectorSeleccionado === 'TODOS' ? '#ffffff' : '#0369a1'}
                />
                <Text
                  style={[
                    styles.sectorFilterPillText,
                    sectorSeleccionado === 'TODOS' && styles.sectorFilterPillTextActive
                  ]}
                >
                  Todos ({beneficiariosSector.length})
                </Text>
              </TouchableOpacity>

              {(selectedProg?.zona ? selectedProg.zona.split(',') : []).map((secRaw: string, idx: number) => {
                const secName = secRaw.trim();
                if (!secName) return null;
                const isSelected = sectorSeleccionado.toLowerCase() === secName.toLowerCase();
                const count = beneficiariosSector.filter((b) =>
                  (b.sector || b.sector_aahh || '').toLowerCase().includes(secName.toLowerCase())
                ).length;

                return (
                  <TouchableOpacity
                    key={idx}
                    style={[
                      styles.sectorFilterPill,
                      isSelected && styles.sectorFilterPillActive
                    ]}
                    onPress={() => setSectorSeleccionado(isSelected ? 'TODOS' : secName)}
                    activeOpacity={0.8}
                  >
                    <Ionicons
                      name="navigate-outline"
                      size={12}
                      color={isSelected ? '#ffffff' : '#0369a1'}
                    />
                    <Text
                      style={[
                        styles.sectorFilterPillText,
                        isSelected && styles.sectorFilterPillTextActive
                      ]}
                    >
                      {secName} ({count})
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {/* BARRA DE BÚSQUEDA RÁPIDA */}
            <View style={styles.benefSearchWrapper}>
              <Ionicons name="search-outline" size={16} color="#64748b" style={{ marginRight: 6 }} />
              <TextInput
                style={styles.benefSearchInput}
                placeholder="Buscar por Nombre, DNI o Vale..."
                placeholderTextColor="#94a3b8"
                value={filtroBeneficiario}
                onChangeText={(t) => {
                  setFiltroBeneficiario(t);
                  setBeneficiariosPage(1);
                }}
                autoCapitalize="none"
                onFocus={() => {
                  focusScrollTo('MAIN', 210);
                }}
              />
              {filtroBeneficiario ? (
                <TouchableOpacity onPress={() => { setFiltroBeneficiario(''); setBeneficiariosPage(1); }} style={{ padding: 4 }}>
                  <Ionicons name="close-circle" size={16} color="#94a3b8" />
                </TouchableOpacity>
              ) : null}
            </View>

            {/* FILTRO CHIPS: TODOS / PENDIENTES / ATENDIDOS */}
            <View style={styles.benefFilterRow}>
              {(['TODOS', 'PENDIENTES', 'ATENDIDOS'] as const).map((tipo) => {
                const isActive = filtroEstadoBenef === tipo;
                return (
                  <TouchableOpacity
                    key={tipo}
                    style={[styles.benefFilterChip, isActive && styles.benefFilterChipActive]}
                    onPress={() => {
                      setFiltroEstadoBenef(tipo);
                      setBeneficiariosPage(1);
                    }}
                    activeOpacity={0.8}
                  >
                    <Text style={[styles.benefFilterChipText, isActive && styles.benefFilterChipTextActive]}>
                      {tipo === 'TODOS' ? `Todos (${beneficiariosSector.length})` : 
                       tipo === 'PENDIENTES' ? `Pendientes (${beneficiariosSector.filter(b => !b.atendido_esta_semana).length})` :
                       `Atendidos (${beneficiariosSector.filter(b => b.atendido_esta_semana).length})`}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            {/* BOTÓN ENTREGA COMPLETA EN DEPÓSITO ÚNICO DEL SECTOR */}
            <TouchableOpacity
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                backgroundColor: '#0284c7',
                paddingVertical: 10,
                paddingHorizontal: 14,
                borderRadius: 12,
                marginTop: 10,
              }}
              onPress={() => handleOpenDepositoModal(sectorSeleccionado)}
              activeOpacity={0.85}
            >
              <Ionicons name="water" size={16} color="#ffffff" />
              <Text style={{ color: '#ffffff', fontSize: 12.5, fontWeight: '800' }}>
                🚰 Entrega Completa en Depósito Único ({sectorSeleccionado === 'TODOS' ? 'Por Sector' : sectorSeleccionado})
              </Text>
            </TouchableOpacity>
          </View>

          {/* TARJETA DE AVANCE SEMANAL DEL SECTOR */}
          {(() => {
            const secFiltrados = beneficiariosSector.filter((b) => {
              if (sectorSeleccionado === 'TODOS') return true;
              return (b.sector || b.sector_aahh || '').toLowerCase().includes(sectorSeleccionado.toLowerCase());
            });
            const totalFamilias = secFiltrados.length;
            const atendidas = secFiltrados.filter(b => b.atendido_esta_semana).length;
            const pendientes = totalFamilias - atendidas;
            const cuotaTotalLts = secFiltrados.reduce((acc, b) => acc + Number(b.cuota_semanal || 700), 0);
            const entregadosLts = secFiltrados.reduce((acc, b) => acc + Number(b.litros_esta_semana || 0), 0);
            const saldoLts = Math.max(0, cuotaTotalLts - entregadosLts);
            const pct = cuotaTotalLts > 0 ? Math.min(100, Math.round((entregadosLts / cuotaTotalLts) * 100)) : (totalFamilias > 0 ? Math.round((atendidas / totalFamilias) * 100) : 0);

            return (
              <View style={[styles.sectorWeeklyProgressBox, { marginHorizontal: 0, marginBottom: 10 }]}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                    <Ionicons name="stats-chart" size={13} color="#0369a1" />
                    <Text style={styles.sectorWeeklyTitle}>
                      Avance Semanal: <Text style={{ fontWeight: '800', color: '#0369a1' }}>{sectorSeleccionado === 'TODOS' ? 'General' : sectorSeleccionado}</Text>
                    </Text>
                  </View>
                  <View style={[styles.sectorWeeklyBadge, { backgroundColor: pct >= 100 ? '#dcfce7' : (pct > 0 ? '#e0f2fe' : '#f1f5f9') }]}>
                    <Text style={[styles.sectorWeeklyBadgeText, { color: pct >= 100 ? '#15803d' : (pct > 0 ? '#0369a1' : '#64748b') }]}>
                      {pct}% Cubierto
                    </Text>
                  </View>
                </View>

                {/* BARRA DE PROGRESO VISUAL DEL SECTOR */}
                <View style={styles.sectorProgressBarBg}>
                  <View style={[styles.sectorProgressBarFill, { width: `${Math.max(pct, 2)}%`, backgroundColor: pct >= 100 ? '#10b981' : '#0284c7' }]} />
                </View>

                {/* 3 INDICADORES CLAVE DEL SECTOR */}
                <View style={styles.sectorMetricsRow}>
                  <View style={styles.sectorMetricBox}>
                    <Text style={styles.sectorMetricLabel}>ENTREGADO SEMANA</Text>
                    <Text style={[styles.sectorMetricVal, { color: '#0284c7' }]}>{entregadosLts.toLocaleString()} L</Text>
                    <Text style={styles.sectorMetricSub}>Meta: {cuotaTotalLts.toLocaleString()} L</Text>
                  </View>
                  <View style={styles.sectorMetricBox}>
                    <Text style={styles.sectorMetricLabel}>FAMILIAS ATENDIDAS</Text>
                    <Text style={[styles.sectorMetricVal, { color: '#15803d' }]}>{atendidas}/{totalFamilias}</Text>
                    <Text style={styles.sectorMetricSub}>{pendientes} pendientes</Text>
                  </View>
                  <View style={styles.sectorMetricBox}>
                    <Text style={styles.sectorMetricLabel}>SALDO POR REPARTIR</Text>
                    <Text style={[styles.sectorMetricVal, { color: pendientes > 0 ? '#b45309' : '#15803d' }]}>{saldoLts.toLocaleString()} L</Text>
                    <Text style={styles.sectorMetricSub}>{(saldoLts / 1000).toFixed(1)} m³ resta</Text>
                  </View>
                </View>
              </View>
            );
          })()}

          {/* LISTADO DE TARJETAS */}
          {loadingBeneficiarios ? (
            <View style={{ padding: 30, alignItems: 'center' }}>
              <ActivityIndicator size="large" color="#0284c7" />
              <Text style={{ marginTop: 10, color: '#64748b', fontSize: 13, fontWeight: '600' }}>
                Cargando padrón del sector...
              </Text>
            </View>
          ) : (() => {
            const query = filtroBeneficiario.trim().toLowerCase();
            const filtrados = beneficiariosSector.filter((b) => {
              const matchSec = sectorSeleccionado === 'TODOS' || 
                (b.sector || b.sector_aahh || '').toLowerCase().includes(sectorSeleccionado.toLowerCase());
              if (!matchSec) return false;

              const matchText = !query || 
                (b.nombres && b.nombres.toLowerCase().includes(query)) ||
                (b.nombres_apellidos && b.nombres_apellidos.toLowerCase().includes(query)) ||
                (b.dni && b.dni.includes(query)) ||
                (b.vale_codigo && b.vale_codigo.toLowerCase().includes(query)) ||
                (b.sector && b.sector.toLowerCase().includes(query)) ||
                (b.direccion && b.direccion.toLowerCase().includes(query));
              if (!matchText) return false;
              if (filtroEstadoBenef === 'PENDIENTES') return !b.atendido_esta_semana;
              if (filtroEstadoBenef === 'ATENDIDOS') return !!b.atendido_esta_semana;
              return true;
            });

            if (filtrados.length === 0) {
              return (
                <View style={styles.benefEmptyCard}>
                  <Ionicons name="search-outline" size={32} color="#94a3b8" />
                  <Text style={styles.benefEmptyTitle}>Sin coincidencias</Text>
                  <Text style={styles.benefEmptySubtitle}>
                    {beneficiariosSector.length === 0 
                      ? 'No hay beneficiarios asignados a este sector o aún no se han sincronizado.' 
                      : 'No se encontraron beneficiarios con el filtro aplicado.'}
                  </Text>
                </View>
              );
            }

            const totalBeneficiarios = filtrados.length;
            const totalPages = Math.max(1, Math.ceil(totalBeneficiarios / BENEFICIARIOS_PAGE_SIZE));
            const currentPage = Math.min(beneficiariosPage, totalPages);
            const startIdx = (currentPage - 1) * BENEFICIARIOS_PAGE_SIZE;
            const paginatedList = filtrados.slice(startIdx, startIdx + BENEFICIARIOS_PAGE_SIZE);

            return (
              <View style={{ gap: 10, marginTop: 4 }}>
                {paginatedList.map((b) => {
                  const atendido = !!b.atendido_esta_semana;
                  const cuota = Number(b.cuota_semanal || 700);
                  const entregado = Number(b.litros_esta_semana || 0);
                  const pendiente = Math.max(0, cuota - entregado);
                  const pctBenef = cuota > 0 ? Math.min(100, Math.round((entregado / cuota) * 100)) : 0;

                  return (
                    <View key={b.id || b.dni} style={styles.benefCardItem}>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 6 }}>
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text style={styles.benefNombreText} numberOfLines={1}>
                            {b.nombres}
                          </Text>
                          <Text style={styles.benefDniText} numberOfLines={1}>
                            DNI: <Text style={{ fontWeight: '800', color: '#0f172a' }}>{b.dni}</Text> • 📍 {b.sector || 'Sector'}
                          </Text>
                          {b.direccion && b.direccion !== '-' ? (
                            <Text style={styles.benefDirText} numberOfLines={1}>
                              🏠 {b.direccion}
                            </Text>
                          ) : null}
                        </View>

                        <View style={[atendido ? styles.benefStatusOk : styles.benefStatusPending, { flexShrink: 0 }]}>
                          <Ionicons 
                            name={atendido ? "checkmark-circle" : "time-outline"} 
                            size={11} 
                            color={atendido ? "#059669" : "#b45309"} 
                            style={{ marginRight: 3 }} 
                          />
                          <Text style={atendido ? styles.benefStatusOkText : styles.benefStatusPendingText}>
                            {atendido ? 'Atendido' : 'Pendiente'}
                          </Text>
                        </View>
                      </View>

                      {/* BARRA Y MÉTRICAS COMPACTAS EN UNA SOLA SECCIÓN */}
                      <View style={{ marginTop: 6, marginBottom: 6 }}>
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 3 }}>
                          <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#475569' }}>
                            Semanal: <Text style={{ fontWeight: '800', color: '#0369a1' }}>{cuota} L</Text> • Entregado: <Text style={{ fontWeight: '800', color: '#059669' }}>{entregado} L</Text>
                          </Text>
                          <Text style={{ fontSize: 10.5, fontWeight: '800', color: pendiente > 0 ? '#b45309' : '#15803d' }}>
                            {pendiente > 0 ? `Resta: ${pendiente} L` : '100% Cubierto'}
                          </Text>
                        </View>
                        <View style={styles.benefMiniProgressBarBg}>
                          <View style={[styles.benefMiniProgressBarFill, { width: `${Math.max(pctBenef, 3)}%`, backgroundColor: atendido ? '#10b981' : (entregado > 0 ? '#f59e0b' : '#cbd5e1') }]} />
                        </View>
                      </View>

                      {/* BOTÓN DE SELECCIÓN DIRECTA */}
                      <TouchableOpacity
                        style={[styles.benefSelectBtn, { paddingVertical: 8 }]}
                        onPress={() => handleSelectBeneficiarioFromList(b)}
                        activeOpacity={0.85}
                      >
                        <Ionicons name="water-outline" size={14} color="#ffffff" />
                        <Text style={styles.benefSelectBtnText}>
                          {atendido ? 'Otra Entrega' : 'Entregar Agua'}
                        </Text>
                        <Ionicons name="arrow-forward" size={13} color="#ffffff" />
                      </TouchableOpacity>
                    </View>
                  );
                })}

                {/* CONTROLES DE PAGINACIÓN */}
                {totalPages > 1 && (
                  <View style={styles.paginationCard}>
                    <View style={styles.paginationInfoRow}>
                      <Text style={styles.paginationInfoText}>
                        Mostrando {startIdx + 1}-{Math.min(startIdx + BENEFICIARIOS_PAGE_SIZE, totalBeneficiarios)} de {totalBeneficiarios} beneficiarios
                      </Text>
                      <View style={styles.pageBadgePill}>
                        <Text style={styles.pageBadgePillText}>
                          Pág. {currentPage} de {totalPages}
                        </Text>
                      </View>
                    </View>

                    <View style={styles.paginationBtnsRow}>
                      <TouchableOpacity
                        style={[styles.pageNavBtn, currentPage <= 1 && styles.pageNavBtnDisabled]}
                        disabled={currentPage <= 1}
                        onPress={() => {
                          setBeneficiariosPage((prev) => Math.max(1, prev - 1));
                          scrollViewRef.current?.scrollTo({ y: 320, animated: true });
                        }}
                        activeOpacity={0.8}
                      >
                        <Ionicons name="chevron-back" size={16} color={currentPage <= 1 ? '#94a3b8' : '#0284c7'} />
                        <Text style={[styles.pageNavBtnText, currentPage <= 1 && styles.pageNavBtnTextDisabled]}>
                          Anterior
                        </Text>
                      </TouchableOpacity>

                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={styles.pageNumbersScroll}
                      >
                        {Array.from({ length: totalPages }, (_, i) => i + 1).map((pNum) => {
                          const isCurrent = pNum === currentPage;
                          return (
                            <TouchableOpacity
                              key={`p-${pNum}`}
                              style={[styles.pageNumberChip, isCurrent && styles.pageNumberChipActive]}
                              onPress={() => {
                                setBeneficiariosPage(pNum);
                                scrollViewRef.current?.scrollTo({ y: 320, animated: true });
                              }}
                              activeOpacity={0.8}
                            >
                              <Text style={[styles.pageNumberChipText, isCurrent && styles.pageNumberChipTextActive]}>
                                {pNum}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </ScrollView>

                      <TouchableOpacity
                        style={[styles.pageNavBtn, currentPage >= totalPages && styles.pageNavBtnDisabled]}
                        disabled={currentPage >= totalPages}
                        onPress={() => {
                          setBeneficiariosPage((prev) => Math.min(totalPages, prev + 1));
                          scrollViewRef.current?.scrollTo({ y: 320, animated: true });
                        }}
                        activeOpacity={0.8}
                      >
                        <Text style={[styles.pageNavBtnText, currentPage >= totalPages && styles.pageNavBtnTextDisabled]}>
                          Siguiente
                        </Text>
                        <Ionicons name="chevron-forward" size={16} color={currentPage >= totalPages ? '#94a3b8' : '#0284c7'} />
                      </TouchableOpacity>
                    </View>
                  </View>
                )}
              </View>
            );
          })()}
        </View>
      ) : (
        /* ─── VISTA 2: REGISTRAR ENTREGA (QR, DNI, FIRMA, FOTO) ───────── */
        <View style={{ width: '100%' }}>
          {/* GPS RADAR BANNER */}
          <View style={styles.gpsBanner}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1, marginRight: 6 }}>
              <View style={styles.gpsPulseDot} />
              <Text style={styles.gpsText} numberOfLines={1}>
                <Text style={{ fontWeight: '800', color: '#0369a1' }}>GPS: </Text>
                {location ? (
                  <Text style={{ fontWeight: '700', color: '#0c4a6e' }}>
                    {location.coords.latitude.toFixed(4)}, {location.coords.longitude.toFixed(4)} (±{Math.round(location.coords.accuracy || 0)}m)
                  </Text>
                ) : locationLoading ? (
                  <Text style={{ color: '#0284c7' }}>Buscando satélite...</Text>
                ) : (
                  <Text style={{ color: '#d97706' }}>Sin señal</Text>
                )}
              </Text>
            </View>

            <TouchableOpacity onPress={fetchGpsLocation} style={styles.gpsRefreshBtn} activeOpacity={0.7}>
              <Ionicons name="refresh-outline" size={16} color="#0284c7" />
            </TouchableOpacity>
          </View>

      {/* SI NO HAY BENEFICIARIO SELECCIONADO, MOSTRAR CONTROLES DE BÚSQUEDA Y FLOTA */}
      {!beneficiario ? (
        <>
          {/* BANNER DE CONTINUAR REPARTO RÁPIDO TRAS REGISTRAR ENTREGA (SUGERENCIA 1) */}
          {ultimaEntregaResumen && (
            <View
              style={{
                backgroundColor: '#f0fdf4',
                borderWidth: 1.5,
                borderColor: '#86efac',
                borderRadius: 16,
                padding: 12,
                marginBottom: 12,
              }}
            >
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                  <Ionicons name="checkmark-circle" size={16} color="#16a34a" />
                  <Text style={{ fontSize: 12, fontWeight: '800', color: '#166534', flex: 1 }} numberOfLines={1}>
                    Última: {ultimaEntregaResumen.nombre} ({ultimaEntregaResumen.litros} L)
                  </Text>
                </View>
                <TouchableOpacity onPress={() => setUltimaEntregaResumen(null)}>
                  <Ionicons name="close" size={16} color="#15803d" />
                </TouchableOpacity>
              </View>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <TouchableOpacity
                  style={{
                    flex: 1,
                    backgroundColor: '#16a34a',
                    paddingVertical: 8,
                    borderRadius: 10,
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 5,
                  }}
                  onPress={openQrScanner}
                  activeOpacity={0.85}
                >
                  <Ionicons name="qr-code-outline" size={14} color="#ffffff" />
                  <Text style={{ color: '#ffffff', fontSize: 11.5, fontWeight: '800' }}>
                    Escanear Siguiente
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={{
                    flex: 1,
                    backgroundColor: '#ffffff',
                    borderWidth: 1,
                    borderColor: '#86efac',
                    paddingVertical: 8,
                    borderRadius: 10,
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 5,
                  }}
                  onPress={() => setActiveTab('BENEFICIARIOS')}
                  activeOpacity={0.85}
                >
                  <Ionicons name="people-outline" size={14} color="#15803d" />
                  <Text style={{ color: '#15803d', fontSize: 11.5, fontWeight: '800' }}>
                    Ir al Padrón
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {/* ACCIONES PRINCIPALES DE ENTREGA: QR Y DEPÓSITO SECTOR */}
          <View
            style={styles.identificacionCard}
            onLayout={(e) => {
              const y = e.nativeEvent.layout.y;
              if (y > 0) setSearchCardY(y);
            }}
          >
            {/* FILA DE 2 BOTONES MATERIAL DESIGN: QR INDIVIDUAL Y DEPÓSITO SECTOR */}
            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
              <TouchableOpacity
                style={[styles.scanPrimaryBtn, { flex: 1, paddingVertical: 12, paddingHorizontal: 12 }]}
                onPress={openQrScanner}
                activeOpacity={0.88}
              >
                <Ionicons name="qr-code-outline" size={20} color="#ffffff" />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.scanPrimaryTitle, { fontSize: 12.5 }]}>ESCANEAR QR</Text>
                  <Text style={[styles.scanPrimarySubtitle, { fontSize: 10 }]}>Vale individual</Text>
                </View>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.scanPrimaryBtn,
                  {
                    flex: 1,
                    paddingVertical: 12,
                    paddingHorizontal: 12,
                    backgroundColor: '#0d9488',
                  },
                ]}
                onPress={() => handleOpenDepositoModal(sectorSeleccionado)}
                activeOpacity={0.88}
              >
                <Ionicons name="water-outline" size={20} color="#ffffff" />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.scanPrimaryTitle, { fontSize: 12.5 }]}>DEPÓSITO SECTOR</Text>
                  <Text style={[styles.scanPrimarySubtitle, { fontSize: 10, color: '#ccfbf1' }]}>Entrega grupal</Text>
                </View>
              </TouchableOpacity>
            </View>

            {/* BARRA DE BÚSQUEDA MANUAL (DNI, CÓDIGO O NOMBRE) */}
            <View style={styles.searchManualRow}>
              <View style={styles.searchInputWrapper}>
                <Ionicons name="search-outline" size={16} color="#0284c7" style={{ marginRight: 6 }} />
                <TextInput
                  style={styles.input}
                  placeholder="Buscar por DNI, Vale o Nombre..."
                  placeholderTextColor="#94a3b8"
                  value={dni}
                  onChangeText={setDni}
                  keyboardType="default"
                  autoCapitalize="words"
                  maxLength={60}
                  onFocus={() => {
                    const targetY = searchCardY > 0 ? Math.max(0, searchCardY + 40) : 220;
                    focusScrollTo('MAIN', targetY);
                  }}
                  onSubmitEditing={() => {
                    Keyboard.dismiss();
                    handleSearchDNI();
                  }}
                />
                {dni ? (
                  <TouchableOpacity onPress={() => setDni('')} style={{ padding: 4 }}>
                    <Ionicons name="close-circle" size={16} color="#94a3b8" />
                  </TouchableOpacity>
                ) : null}
              </View>

              <TouchableOpacity
                style={styles.searchBtn}
                onPress={() => {
                  Keyboard.dismiss();
                  handleSearchDNI();
                }}
                disabled={searching}
                activeOpacity={0.85}
              >
                {searching ? (
                  <ActivityIndicator color="#fff" size="small" />
                ) : (
                  <Text style={styles.btnText}>Buscar</Text>
                )}
              </TouchableOpacity>
            </View>

            {/* BOTÓN DIRECTO PARA VER BENEFICIARIOS PROGRAMADOS */}
            <TouchableOpacity
              style={styles.verBeneficiariosBtn}
              onPress={() => {
                setActiveTab('BENEFICIARIOS');
                if (selectedProg?.id && beneficiariosSector.length === 0) {
                  loadBeneficiariosSector(selectedProg.id);
                }
              }}
              activeOpacity={0.85}
            >
              <Ionicons name="people-outline" size={15} color="#0284c7" />
              <Text style={styles.verBeneficiariosBtnText}>
                Padrón del sector ({beneficiariosSector.length} familias)
              </Text>
              <Ionicons name="chevron-forward" size={15} color="#0284c7" />
            </TouchableOpacity>
          </View>

          {/* TARJETA COMPACTA DE CISTERNA Y CONTROL SANITARIO */}
          <View style={styles.flotaCard}>
            <View style={styles.flotaRow}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <Text style={styles.flotaLabel}>Cisterna:</Text>
                <View style={styles.selectorContainer}>
                  {cisternas && cisternas.length > 0 ? (
                    cisternas.map((c) => (
                      <TouchableOpacity
                        key={c.id}
                        style={[styles.chipBtn, (selectedCisternaId === c.id || cisternas.length === 1) && styles.chipBtnActive]}
                        onPress={() => setSelectedCisternaId(c.id)}
                        activeOpacity={0.8}
                      >
                        <Text style={[styles.chipText, (selectedCisternaId === c.id || cisternas.length === 1) && styles.chipTextActive]}>
                          {c.placa} ({c.capacidad_m3 || 19}m³)
                        </Text>
                      </TouchableOpacity>
                    ))
                  ) : (
                    <View style={[styles.chipBtn, styles.chipBtnActive]}>
                      <Text style={[styles.chipText, styles.chipTextActive]}>
                        {selectedProg?.cisterna_placa || 'CAT-849 (19m³)'}
                      </Text>
                    </View>
                  )}
                </View>
              </View>

              <View style={{ flex: 1 }}>
                <Text style={styles.flotaLabel}>Conductor:</Text>
                <View style={styles.selectorContainer}>
                  {conductores && conductores.length > 0 ? (
                    conductores.map((p) => (
                      <TouchableOpacity
                        key={p.id}
                        style={[styles.chipBtn, (selectedConductorId === p.id || conductores.length === 1) && styles.chipBtnActive]}
                        onPress={() => setSelectedConductorId(p.id)}
                        activeOpacity={0.8}
                      >
                        <Text style={[styles.chipText, (selectedConductorId === p.id || conductores.length === 1) && styles.chipTextActive]}>
                          {p.nombres ? `${p.nombres.split(' ')[0]} ${p.apellidos ? p.apellidos.split(' ')[0] : ''}` : 'Conductor'}
                        </Text>
                      </TouchableOpacity>
                    ))
                  ) : (
                    <View style={[styles.chipBtn, styles.chipBtnActive]}>
                      <Text style={[styles.chipText, styles.chipTextActive]}>
                        {selectedProg?.conductor_nombre || user?.nombres || 'Conductor'}
                      </Text>
                    </View>
                  )}
                </View>
              </View>
            </View>

            {/* CONTROL SANITARIO INTEGRADO EN UNA FILA */}
            <View style={[styles.logisticsStrip, { marginTop: 10 }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                <Ionicons name="flask-outline" size={14} color="#0369a1" />
                <Text style={{ fontSize: 11.5, color: '#0f172a', fontWeight: '700' }}>
                  Cloro: <Text style={{ color: '#0284c7', fontWeight: '800' }}>{cloroPpm} ppm</Text> • Turb: <Text style={{ color: '#0284c7', fontWeight: '800' }}>{turbiedadNtu} NTU</Text>
                </Text>
              </View>
              <TouchableOpacity
                style={[styles.calidadActionBtn, { paddingVertical: 5, paddingHorizontal: 10 }]}
                onPress={handleOpenCalidadModal}
                activeOpacity={0.85}
              >
                <Ionicons name="flask-outline" size={11} color="#ffffff" />
                <Text style={[styles.calidadActionBtnText, { fontSize: 11 }]}>Medir</Text>
              </TouchableOpacity>
            </View>
          </View>
        </>
      ) : null}

      {/* TARJETA DE ENTREGA AL BENEFICIARIO (MATERIAL DESIGN 3 LIMPIO Y ENFOCADO) */}
      {beneficiario && (
        <View
          style={styles.card}
          onLayout={(e) => setBeneficiaryCardY(e.nativeEvent.layout.y)}
        >
          {/* TOP CARD HEADER: SECTOR + DÍA + CERRAR */}
          <View style={styles.cardHeaderRow}>
            <View style={styles.cardBadges}>
              <View style={styles.badgeSector}>
                <Ionicons name="location-outline" size={11} color="#0284c7" style={{ marginRight: 3 }} />
                <Text style={styles.badgeSectorText}>
                  {beneficiario.sector_aahh || beneficiario.sector || 'Sector'}
                </Text>
              </View>
              {valeCodigo && (
                <View style={styles.badgeVale}>
                  <Ionicons name="ticket-outline" size={11} color="#059669" style={{ marginRight: 3 }} />
                  <Text style={styles.badgeValeText}>{valeCodigo}</Text>
                </View>
              )}
            </View>

            <View style={styles.cardHeaderRightActions}>
              <TouchableOpacity
                style={[
                  styles.badgeDiaEntrega,
                  !diaSeleccionado?.esHoy && styles.badgeDiaEntregaDiferido,
                ]}
                onPress={() => setDiaPickerModalVisible(true)}
                activeOpacity={0.8}
              >
                <Ionicons
                  name="calendar"
                  size={12}
                  color={diaSeleccionado?.esHoy ? '#0284c7' : '#d97706'}
                  style={{ marginRight: 3 }}
                />
                <Text
                  style={[
                    styles.badgeDiaEntregaText,
                    !diaSeleccionado?.esHoy && styles.badgeDiaEntregaDiferidoText,
                  ]}
                  numberOfLines={1}
                >
                  {diaSeleccionado?.nombre} {diaSeleccionado?.esHoy ? '(Hoy)' : `(${diaSeleccionado?.fechaCorta})`}
                </Text>
                <Ionicons
                  name="chevron-down"
                  size={12}
                  color={diaSeleccionado?.esHoy ? '#0284c7' : '#d97706'}
                  style={{ marginLeft: 2 }}
                />
              </TouchableOpacity>

              <TouchableOpacity style={styles.closeCardBtn} onPress={handleCancelBeneficiary} activeOpacity={0.7}>
                <Ionicons name="close" size={16} color="#dc2626" />
              </TouchableOpacity>
            </View>
          </View>

          {/* NOMBRE Y DATOS COMPACTOS EN CHIPS (SIN FILAS LARGAS DE TEXTO) */}
          <Text style={[styles.cardTitle, { marginBottom: 6 }]}>{beneficiario.nombres_apellidos}</Text>

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
            <View style={{ backgroundColor: '#f1f5f9', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 }}>
              <Text style={{ fontSize: 11.5, color: '#334155', fontWeight: '700' }}>
                🪪 DNI: <Text style={{ color: '#0f172a', fontWeight: '800' }}>{beneficiario.dni}</Text>
              </Text>
            </View>
            <View style={{ backgroundColor: '#f0f9ff', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 }}>
              <Text style={{ fontSize: 11.5, color: '#0369a1', fontWeight: '800' }}>
                👥 {beneficiario.num_miembros || 1} hab.
              </Text>
            </View>
            {direccionCompleta ? (
              <View style={{ backgroundColor: '#f8fafc', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, borderWidth: 1, borderColor: '#e2e8f0', flexShrink: 1 }}>
                <Text style={{ fontSize: 11.5, color: '#475569', fontWeight: '600' }} numberOfLines={1}>
                  🏠 {direccionCompleta}
                </Text>
              </View>
            ) : null}
          </View>

          {/* CARRUSEL COMPACTO DE DÍAS Y BOTONES RÁPIDOS DE RACIÓN */}
          <View style={[styles.diaSelectorBox, { paddingVertical: 8, paddingHorizontal: 10, marginBottom: 10 }]}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.diasScrollRow}>
              {diasSemana.map((d: any) => {
                const isSelected = diaSeleccionado?.fechaIso === d.fechaIso;
                return (
                  <TouchableOpacity
                    key={`dia-pill-${d.fechaIso}`}
                    style={[
                      styles.diaPillBtn,
                      isSelected && styles.diaPillBtnActive,
                      d.esHoy && !isSelected && styles.diaPillBtnHoy,
                    ]}
                    onPress={() => setDiaSeleccionado(d)}
                    activeOpacity={0.8}
                  >
                    <Text style={[styles.diaPillCodigo, isSelected && styles.diaPillCodigoActive]}>
                      {d.codigo}
                    </Text>
                    <Text style={[styles.diaPillFecha, isSelected && styles.diaPillFechaActive]}>
                      {d.diaNum}
                    </Text>
                    {d.esHoy ? (
                      <View style={[styles.diaPillHoyBadge, isSelected && styles.diaPillHoyBadgeActive]}>
                        <Text style={[styles.diaPillHoyText, isSelected && styles.diaPillHoyTextActive]}>HOY</Text>
                      </View>
                    ) : (
                      <Text style={[styles.diaPillMes, isSelected && styles.diaPillMesActive]}>
                        {d.fechaCorta.split(' ')[1]}
                      </Text>
                    )}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            <View style={[styles.quickLitrosRow, { marginTop: 8 }]}>
              <TouchableOpacity
                style={styles.quickLitroBtn}
                onPress={() => {
                  const diaria = (beneficiario.num_miembros || 1) * DOTACION_POR_HABITANTE;
                  setLitrosEntregar(String(diaria));
                }}
                activeOpacity={0.8}
              >
                <Ionicons name="sunny-outline" size={12} color="#0284c7" />
                <Text style={styles.quickLitroBtnText}>
                  Día ({(beneficiario.num_miembros || 1) * DOTACION_POR_HABITANTE} L)
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.quickLitroBtn, { borderColor: '#bae6fd', backgroundColor: '#e0f2fe' }]}
                onPress={() => {
                  setLitrosEntregar(String(saldoPendiente > 0 ? saldoPendiente : cuotaTotal));
                }}
                activeOpacity={0.8}
              >
                <Ionicons name="calendar-outline" size={12} color="#0369a1" />
                <Text style={[styles.quickLitroBtnText, { color: '#0369a1' }]}>
                  Restante ({Number(saldoPendiente > 0 ? saldoPendiente : cuotaTotal).toFixed(2)} L)
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* DOTACIÓN Y LITROS A ENTREGAR */}
          {(() => {
            const ltsNum = Math.round((parseFloat(litrosEntregar) || 0) * 100) / 100;
            const saldoBase = Math.round((tieneEntregaPrevia ? saldoPendiente : cuotaTotal) * 100) / 100;
            const saldoQueQuedara = Math.max(0, Math.round((saldoBase - ltsNum) * 100) / 100);
            const esParcial = saldoQueQuedara > 0;
            const excedeCuota = ltsNum > saldoBase;

            return (
              <View style={styles.waterCalcBox}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <Text style={styles.waterCalcTitle}>Meta Semanal: {cuotaTotal} L</Text>
                  {tieneEntregaPrevia ? (
                    <Text style={{ fontSize: 11, color: '#b45309', fontWeight: '800' }}>
                      Previo: {Number(entregadoPrevio).toFixed(2)} L
                    </Text>
                  ) : null}
                </View>

                <View style={styles.litersInputRow}>
                  <Text style={styles.litersInputLabel}>Litros a Entregar:</Text>
                  <View style={styles.litersInputContainer}>
                    <TextInput
                      style={styles.litersInput}
                      value={litrosEntregar}
                      onChangeText={setLitrosEntregar}
                      keyboardType="numeric"
                      onFocus={() => {
                        const targetY = beneficiaryCardY > 0 ? beneficiaryCardY + 140 : 320;
                        focusScrollTo('MAIN', targetY);
                      }}
                    />
                    <Text style={styles.litersSuffix}>Lts</Text>
                  </View>
                </View>

                {excedeCuota ? (
                  <View style={{ backgroundColor: '#eff6ff', paddingVertical: 5, paddingHorizontal: 10, borderRadius: 8, marginTop: 6, borderWidth: 1, borderColor: '#bfdbfe' }}>
                    <Text style={{ fontSize: 11, color: '#1d4ed8', fontWeight: '700' }}>
                      ℹ️ Dotación Especial (+{Number(ltsNum - saldoBase).toFixed(2)} L sobre cuota)
                    </Text>
                  </View>
                ) : esParcial ? (
                  <View style={{ backgroundColor: '#fffbeb', paddingVertical: 5, paddingHorizontal: 10, borderRadius: 8, marginTop: 6, borderWidth: 1, borderColor: '#f59e0b', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={{ fontSize: 11, color: '#b45309', fontWeight: '800' }}>
                      🟡 Entrega Parcial
                    </Text>
                    <Text style={{ fontSize: 11, color: '#92400e', fontWeight: '900' }}>
                      Resta: {Number(Math.round(saldoQueQuedara * 100) / 100).toFixed(2)} L
                    </Text>
                  </View>
                ) : (
                  <View style={{ backgroundColor: '#f0fdf4', paddingVertical: 5, paddingHorizontal: 10, borderRadius: 8, marginTop: 6, borderWidth: 1, borderColor: '#22c55e', flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                    <Ionicons name="checkmark-circle" size={14} color="#16a34a" />
                    <Text style={{ fontSize: 11, color: '#15803d', fontWeight: '800' }}>
                      Cuota Semanal 100% Cubierta
                    </Text>
                  </View>
                )}
              </View>
            );
          })()}

          {/* EVIDENCIA OPCIONAL (CÁMARA, GALERÍA Y FIRMA EN DISEÑO MATERIAL COMPACTO) */}
          <View style={{ marginTop: 10, marginBottom: 4 }}>
            <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#475569', marginBottom: 6 }}>
              Evidencia en Campo (Opcional)
            </Text>

            <View style={{ flexDirection: 'row', gap: 6 }}>
              {/* BOTÓN TOMAR FOTO (CÁMARA) */}
              <TouchableOpacity
                style={{
                  flex: 1,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 5,
                  paddingVertical: 10,
                  paddingHorizontal: 8,
                  borderRadius: 12,
                  borderWidth: 1.5,
                  borderColor: photoUri ? '#16a34a' : '#bae6fd',
                  backgroundColor: photoUri ? '#f0fdf4' : '#f8fafc',
                }}
                onPress={handleTakePhoto}
                activeOpacity={0.8}
              >
                <Ionicons name={photoUri ? 'checkmark-circle' : 'camera-outline'} size={16} color={photoUri ? '#16a34a' : '#0284c7'} />
                <Text style={{ fontSize: 11.5, fontWeight: '800', color: photoUri ? '#15803d' : '#0284c7' }}>
                  {photoUri ? 'Cámara' : 'Cámara'}
                </Text>
              </TouchableOpacity>

              {/* BOTÓN SUBIR DESDE GALERÍA */}
              <TouchableOpacity
                style={{
                  flex: 1,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 5,
                  paddingVertical: 10,
                  paddingHorizontal: 8,
                  borderRadius: 12,
                  borderWidth: 1.5,
                  borderColor: photoUri ? '#16a34a' : '#bae6fd',
                  backgroundColor: photoUri ? '#f0fdf4' : '#f8fafc',
                }}
                onPress={handlePickPhotoFromGallery}
                activeOpacity={0.8}
              >
                <Ionicons name={photoUri ? 'images' : 'images-outline'} size={16} color={photoUri ? '#16a34a' : '#0284c7'} />
                <Text style={{ fontSize: 11.5, fontWeight: '800', color: photoUri ? '#15803d' : '#0284c7' }}>
                  Galería
                </Text>
              </TouchableOpacity>

              {/* BOTÓN / ESTADO FIRMA */}
              <TouchableOpacity
                style={{
                  flex: 1,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 5,
                  paddingVertical: 10,
                  paddingHorizontal: 8,
                  borderRadius: 12,
                  borderWidth: 1.5,
                  borderColor: hasSignature ? '#16a34a' : (showSignaturePad ? '#0284c7' : '#bae6fd'),
                  backgroundColor: hasSignature ? '#f0fdf4' : (showSignaturePad ? '#e0f2fe' : '#f8fafc'),
                }}
                onPress={() => setShowSignaturePad(!showSignaturePad)}
                activeOpacity={0.8}
              >
                <Ionicons name={hasSignature ? 'checkmark-circle' : 'create-outline'} size={16} color={hasSignature ? '#16a34a' : '#0284c7'} />
                <Text style={{ fontSize: 11.5, fontWeight: '800', color: hasSignature ? '#15803d' : '#0284c7' }}>
                  {hasSignature ? 'Firmado' : (showSignaturePad ? 'Ocultar' : 'Firmar')}
                </Text>
              </TouchableOpacity>
            </View>

            {/* PREVIEW COMPACTO DE FOTO SI EXISTE */}
            {photoUri && (
              <View style={[styles.photoPreviewRow, { marginTop: 8 }]}>
                <TouchableOpacity
                  activeOpacity={0.9}
                  onPress={() => {
                    setTempPhotoUri(photoUri);
                    setPhotoPreviewVisible(true);
                  }}
                  style={styles.photoThumbContainer}
                >
                  <Image source={{ uri: photoUri }} style={styles.photoThumbnail} />
                </TouchableOpacity>
                <View style={{ flex: 1, marginLeft: 10 }}>
                  <Text style={styles.photoSavedText}>Foto con GPS adjunta</Text>
                  <View style={{ flexDirection: 'row', gap: 6, marginTop: 4 }}>
                    <TouchableOpacity
                      style={styles.viewPhotoBtn}
                      onPress={() => {
                        setTempPhotoUri(photoUri);
                        setPhotoPreviewVisible(true);
                      }}
                    >
                      <Text style={styles.viewPhotoBtnText}>Ver</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.retakeBtn, { borderColor: '#fca5a5', backgroundColor: '#fef2f2' }]}
                      onPress={() => {
                        setPhotoUri(null);
                        setPhotoTimestamp('');
                        setPhotoGpsCoords(null);
                        setTempPhotoUri(null);
                      }}
                    >
                      <Text style={[styles.retakeBtnText, { color: '#dc2626' }]}>Quitar</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </View>
            )}

            {/* LIENZO DE FIRMA DESPLEGABLE */}
            {showSignaturePad && (
              <View style={{ marginTop: 8 }}>
                <View
                  style={styles.signatureContainer}
                  onTouchStart={() => setScrollEnabled(false)}
                  onTouchEnd={() => setScrollEnabled(true)}
                >
                  <SignatureScreen
                    ref={signatureRef}
                    onOK={handleSignatureOK}
                    onBegin={() => {
                      setScrollEnabled(false);
                      setHasSignature(true);
                    }}
                    onEnd={() => {
                      setScrollEnabled(true);
                    }}
                    nestedScrollEnabled={false}
                    webStyle={`.m-signature-pad {box-shadow: none; border: none; touch-action: none;} .m-signature-pad--body {border: none;} body,html {width: 100%; height: 100%; touch-action: none; overflow: hidden;}`}
                    autoClear={false}
                    descriptionText="Firme aquí"
                  />
                </View>

                <View style={[styles.sigButtonsRow, { justifyContent: 'space-between' }]}>
                  <TouchableOpacity
                    style={styles.removeSigBtn}
                    onPress={() => {
                      signatureRef.current?.clearSignature();
                      setHasSignature(false);
                      setShowSignaturePad(false);
                    }}
                  >
                    <Text style={styles.removeSigBtnText}>✕ Cerrar</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.clearSigBtn}
                    onPress={() => {
                      signatureRef.current?.clearSignature();
                      setHasSignature(false);
                    }}
                  >
                    <Text style={styles.clearSigBtnText}>Limpiar</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}
          </View>

          {/* REGISTER DELIVERY BUTTON */}
          <TouchableOpacity style={styles.saveBtn} onPress={handleSaveDelivery} activeOpacity={0.85}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
              <Ionicons name="checkmark-done-circle-outline" size={20} color="#ffffff" />
              <Text style={styles.saveBtnText}>REGISTRAR ENTREGA</Text>
            </View>
          </TouchableOpacity>
        </View>
      )}
    </View>
  )}

      {/* PHOTO PREVIEW MODAL (CONFIRM / RETAKE CON MARCA DE AGUA VISIBLE) */}
      <Modal visible={photoPreviewVisible} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.modalCardEvidence}>
            <View style={styles.modalEvidenceHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle}>Evidencia Fotográfica de Entrega</Text>
                <Text style={styles.modalSubtitleCian}>📍 Datos satelitales y georreferenciación oficial</Text>
              </View>
              <View style={styles.liveGpsPill}>
                <View style={styles.liveGpsDot} />
                <Text style={styles.liveGpsPillText}>GPS ACTIVO</Text>
              </View>
            </View>

            {/* FOTOGRAFÍA CON BANNER DE EVIDENCIA ESTAMPADO VISIBLEMENTE */}
            <View style={styles.evidencePhotoWrapper}>
              {tempPhotoUri && (
                <Image source={{ uri: tempPhotoUri }} style={styles.evidencePhotoImage} resizeMode="cover" />
              )}

              {/* FRANJA DE METADATOS INTEGRADA DIRECTAMENTE SOBRE LA FOTO */}
              <View style={styles.evidenceWatermarkBanner}>
                <View style={styles.watermarkLineOrg}>
                  <Text style={styles.watermarkOrgTitle}>🏢 EPS MOYOBAMBA</Text>
                  <Text style={styles.watermarkUnitBadge}>
                    🚛 {cisternas.find((c) => c.id === selectedCisternaId)?.placa || selectedProg?.cisterna_placa || 'EGA-902'}
                  </Text>
                </View>

                <Text style={styles.watermarkLineTextWhite} numberOfLines={1}>
                  👤 {beneficiario?.nombres_apellidos || 'Beneficiario Acreditado'} • DNI: {beneficiario?.dni || '-'}
                </Text>

                <Text style={styles.watermarkLineTextGray} numberOfLines={1}>
                  📍 {beneficiario?.sector_aahh || beneficiario?.sector || selectedProg?.zona || 'Moyobamba'} • {beneficiario?.calle_direccion || beneficiario?.direccion || '-'}
                </Text>

                <View style={styles.watermarkGpsRow}>
                  <Text style={styles.watermarkGpsGreen}>
                    🌐 GPS: Lat {photoGpsCoords?.lat || '-6.034172'}, Long {photoGpsCoords?.lng || '-76.971391'} (±{photoGpsCoords?.acc || '5'}m)
                  </Text>
                </View>

                <View style={styles.watermarkFooterRow}>
                  <Text style={styles.watermarkFooterTime}>
                    🕒 {photoTimestamp || new Date().toLocaleString('es-PE')}
                  </Text>
                  <Text style={styles.watermarkStatusTag}>FEHACIENTE</Text>
                </View>
              </View>
            </View>

            <View style={styles.modalBtnRow}>
              <TouchableOpacity style={styles.modalRetakeBtn} onPress={handleRetakePhoto} activeOpacity={0.8}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                  <Ionicons name="camera-reverse-outline" size={15} color="#334155" />
                  <Text style={styles.btnTextBlack}>Volver a tomar</Text>
                </View>
              </TouchableOpacity>
              <TouchableOpacity style={styles.modalConfirmBtn} onPress={handleConfirmPhoto} activeOpacity={0.85}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                  <Ionicons name="checkmark-circle-outline" size={16} color="#ffffff" />
                  <Text style={styles.btnText}>Confirmar y Usar</Text>
                </View>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* WATER QUALITY TEST MODAL (MODERNO, ESPACIOSO Y ERGONÓMICO CON SCROLL Y SELECTOR DE SECTOR) */}
      <Modal
        visible={calidadModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setCalidadModalVisible(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={[
            styles.modalOverlay,
            keyboardHeight > 0 && {
              justifyContent: 'flex-start',
              paddingTop: Platform.OS === 'ios' ? 42 : 16,
              paddingBottom: Math.min(keyboardHeight * 0.65, 220),
            },
          ]}
        >
          <View style={[styles.modalCardCalidad, { maxHeight: keyboardHeight > 0 ? '96%' : '90%' }]}>
            {/* MODAL HEADER CON BOTÓN CERRAR */}
            <View style={styles.modalCalidadHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                <View style={styles.modalFlaskCircle}>
                  <Ionicons name="flask" size={20} color="#0284c7" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.modalCalidadTitle}>Control de Calidad</Text>
                  <Text style={styles.modalCalidadSubtitle}>TDR EPS Moyobamba • D.S. 031-2010</Text>
                </View>
              </View>
              <TouchableOpacity
                style={styles.modalCloseCircle}
                onPress={() => setCalidadModalVisible(false)}
                activeOpacity={0.7}
              >
                <Ionicons name="close" size={18} color="#64748b" />
              </TouchableOpacity>
            </View>

            <ScrollView
              ref={calidadScrollRef}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{
                paddingBottom: keyboardHeight > 0 ? keyboardHeight * 0.75 + 48 : 6,
              }}
            >
              {/* SECCIÓN 1: ETAPA DEL CONTROL SANITARIO (FILAS DE SELECCIÓN ERGONÓMICAS) */}
              <Text style={styles.modalSectionLabel}>ETAPA DEL CONTROL SANITARIO:</Text>
              
              <View style={styles.etapaOptionsContainer}>
                {/* ETAPA 1: AL CARGAR */}
                <TouchableOpacity
                  style={[styles.etapaRowCard, etapaControl === 'CARGA' && styles.etapaRowCardActive]}
                  onPress={() => {
                    setEtapaControl('CARGA');
                    setSectorCalidad('Surtidor / Planta');
                  }}
                  activeOpacity={0.8}
                >
                  <View style={[styles.etapaRowIconBox, etapaControl === 'CARGA' && styles.etapaRowIconBoxActive]}>
                    <Ionicons name="water-outline" size={16} color={etapaControl === 'CARGA' ? '#ffffff' : '#0284c7'} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.etapaRowName, etapaControl === 'CARGA' && styles.etapaRowNameActive]}>
                      1. Al Cargar la Cisterna
                    </Text>
                    <Text style={styles.etapaRowDesc}>Llenado en Surtidor o Planta</Text>
                  </View>
                  <Ionicons
                    name={etapaControl === 'CARGA' ? "radio-button-on" : "radio-button-off"}
                    size={20}
                    color={etapaControl === 'CARGA' ? '#0284c7' : '#cbd5e1'}
                  />
                </TouchableOpacity>

                {/* ETAPA 2: EN RUTA */}
                <TouchableOpacity
                  style={[styles.etapaRowCard, etapaControl === 'RUTA' && styles.etapaRowCardActive]}
                  onPress={() => {
                    setEtapaControl('RUTA');
                    if (sectorCalidad === 'Surtidor / Planta') {
                      const defSec = beneficiario?.sector || (sectorSeleccionado !== 'TODOS' ? sectorSeleccionado : 'SOL DE INDAÑE');
                      setSectorCalidad(defSec);
                    }
                  }}
                  activeOpacity={0.8}
                >
                  <View style={[styles.etapaRowIconBox, etapaControl === 'RUTA' && styles.etapaRowIconBoxActive]}>
                    <MaterialCommunityIcons name="truck-delivery-outline" size={16} color={etapaControl === 'RUTA' ? '#ffffff' : '#15803d'} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.etapaRowName, etapaControl === 'RUTA' && styles.etapaRowNameActive]}>
                      2. En Ruta de Reparto
                    </Text>
                    <Text style={styles.etapaRowDesc}>Durante la entrega en sector</Text>
                  </View>
                  <Ionicons
                    name={etapaControl === 'RUTA' ? "radio-button-on" : "radio-button-off"}
                    size={20}
                    color={etapaControl === 'RUTA' ? '#15803d' : '#cbd5e1'}
                  />
                </TouchableOpacity>

                {/* ETAPA 3: ADICIONAL */}
                <TouchableOpacity
                  style={[styles.etapaRowCard, etapaControl === 'ADICIONAL' && styles.etapaRowCardActive]}
                  onPress={() => {
                    setEtapaControl('ADICIONAL');
                    if (sectorCalidad === 'Surtidor / Planta') {
                      const defSec = beneficiario?.sector || (sectorSeleccionado !== 'TODOS' ? sectorSeleccionado : 'SOL DE INDAÑE');
                      setSectorCalidad(defSec);
                    }
                  }}
                  activeOpacity={0.8}
                >
                  <View style={[styles.etapaRowIconBox, etapaControl === 'ADICIONAL' && styles.etapaRowIconBoxActive]}>
                    <Ionicons name="add-circle-outline" size={16} color={etapaControl === 'ADICIONAL' ? '#ffffff' : '#7e22ce'} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.etapaRowName, etapaControl === 'ADICIONAL' && styles.etapaRowNameActive]}>
                      3. Muestreo Adicional
                    </Text>
                    <Text style={styles.etapaRowDesc}>Control facultativo en campo</Text>
                  </View>
                  <Ionicons
                    name={etapaControl === 'ADICIONAL' ? "radio-button-on" : "radio-button-off"}
                    size={20}
                    color={etapaControl === 'ADICIONAL' ? '#7e22ce' : '#cbd5e1'}
                  />
                </TouchableOpacity>
              </View>

              {/* SECCIÓN 1.5: SECTOR / LUGAR DONDE SE REALIZA EL CONTROL */}
              <View style={{ marginBottom: 10 }}>
                <Text style={styles.paramInputLabel}>SECTOR / LUGAR DEL CONTROL SANITARIO</Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  keyboardShouldPersistTaps="handled"
                  contentContainerStyle={{ gap: 6, paddingBottom: 6 }}
                >
                  {getSectoresCalidadOpciones().map((secOption, idx) => {
                    const isSelected = sectorCalidad.toUpperCase() === secOption.toUpperCase();
                    return (
                      <TouchableOpacity
                        key={idx}
                        onPress={() => setSectorCalidad(secOption)}
                        activeOpacity={0.8}
                        style={{
                          paddingHorizontal: 10,
                          paddingVertical: 6,
                          borderRadius: 14,
                          borderWidth: 1.5,
                          borderColor: isSelected ? '#0284c7' : '#cbd5e1',
                          backgroundColor: isSelected ? '#e0f2fe' : '#f8fafc',
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 4,
                        }}
                      >
                        <Ionicons
                          name={secOption.includes('Surtidor') ? 'business-outline' : 'location-outline'}
                          size={12}
                          color={isSelected ? '#0369a1' : '#64748b'}
                        />
                        <Text
                          style={{
                            fontSize: 11,
                            fontWeight: isSelected ? '800' : '600',
                            color: isSelected ? '#0369a1' : '#475569',
                          }}
                        >
                          {secOption}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>

                <View style={styles.paramInputWrapper}>
                  <Ionicons name="location-outline" size={16} color="#0284c7" style={{ marginRight: 6 }} />
                  <TextInput
                    style={[styles.paramInputText, { flex: 1, textAlign: 'left', fontSize: 13 }]}
                    value={sectorCalidad}
                    onChangeText={setSectorCalidad}
                    placeholder="Seleccione o escriba el sector / punto de muestreo..."
                    placeholderTextColor="#94a3b8"
                    onFocus={() => focusScrollTo('CALIDAD', 180)}
                  />
                </View>
              </View>

              {/* SECCIÓN 2: PARÁMETROS SANITARIOS (MEDIDAS LADO A LADO CON SUFIJOS) */}
              <View style={styles.paramInputsRow}>
                {/* CLORO */}
                <View style={styles.paramInputCol}>
                  <Text style={styles.paramInputLabel}>CLORO LIBRE</Text>
                  <View style={styles.paramInputWrapper}>
                    <TextInput
                      style={styles.paramInputText}
                      value={cloroPpm}
                      onChangeText={setCloroPpm}
                      keyboardType="numeric"
                      placeholder="1.20"
                      placeholderTextColor="#94a3b8"
                      onFocus={() => focusScrollTo('CALIDAD', 280)}
                    />
                    <Text style={styles.paramInputUnit}>ppm</Text>
                  </View>
                  <Text style={styles.paramInputHint}>Óptimo: 0.5 - 2.0 ppm</Text>
                </View>

                {/* TURBIEDAD */}
                <View style={styles.paramInputCol}>
                  <Text style={styles.paramInputLabel}>TURBIEDAD</Text>
                  <View style={styles.paramInputWrapper}>
                    <TextInput
                      style={styles.paramInputText}
                      value={turbiedadNtu}
                      onChangeText={setTurbiedadNtu}
                      keyboardType="numeric"
                      placeholder="1.40"
                      placeholderTextColor="#94a3b8"
                      onFocus={() => focusScrollTo('CALIDAD', 280)}
                    />
                    <Text style={styles.paramInputUnit}>NTU</Text>
                  </View>
                  <Text style={styles.paramInputHint}>Límite: ≤ {systemConfig?.turbiedad_max_ntu ?? 5.0} NTU</Text>
                </View>
              </View>

              {/* ASPECTO ORGANOLÉPTICO */}
              <View style={{ marginTop: 8 }}>
                <Text style={styles.paramInputLabel}>ASPECTO ORGANOLÉPTICO</Text>
                <View style={styles.paramInputWrapper}>
                  <TextInput
                    style={[styles.paramInputText, { flex: 1, textAlign: 'left' }]}
                    value={aspectoCalidad}
                    onChangeText={setAspectoCalidad}
                    placeholder="Límpido / Incoloro"
                    placeholderTextColor="#94a3b8"
                    onFocus={() => focusScrollTo('CALIDAD', 380)}
                  />
                </View>
              </View>

              {/* BOTONES DE ACCIÓN PILL */}
              <View style={styles.modalCalidadBtnRow}>
                <TouchableOpacity
                  style={styles.modalCalidadCancelBtn}
                  onPress={() => setCalidadModalVisible(false)}
                  activeOpacity={0.8}
                >
                  <Text style={styles.modalCalidadCancelText}>Cancelar</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.modalCalidadSaveBtn}
                  onPress={handleSaveCalidad}
                  activeOpacity={0.85}
                >
                  <Ionicons name="checkmark-circle-outline" size={17} color="#ffffff" />
                  <Text style={styles.modalCalidadSaveText}>Guardar Test</Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* MODAL ENTREGA COMPLETA EN DEPÓSITO ÚNICO POR SECTOR */}
      <Modal
        visible={depositoModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => !savingDeposito && setDepositoModalVisible(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={[
            styles.modalOverlay,
            keyboardHeight > 0 && {
              justifyContent: 'flex-start',
              paddingTop: Platform.OS === 'ios' ? 40 : 14,
              paddingBottom: Math.min(keyboardHeight * 0.65, 220),
            },
          ]}
        >
          <View
            style={[
              styles.modalCardCalidad,
              {
                maxWidth: 420,
                maxHeight: keyboardHeight > 0 ? '96%' : '92%',
                paddingHorizontal: 16,
                paddingVertical: 16,
              },
            ]}
          >
            {/* HEADER */}
            <View style={styles.modalCalidadHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                <View style={[styles.modalFlaskCircle, { backgroundColor: '#e0f2fe' }]}>
                  <Ionicons name="water" size={20} color="#0284c7" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.modalCalidadTitle}>Entrega en Depósito Único</Text>
                  <Text style={styles.modalCalidadSubtitle}>
                    Divide el agua del día entre los beneficiarios marcados del sector
                  </Text>
                </View>
              </View>
              <TouchableOpacity
                style={styles.modalCloseCircle}
                onPress={() => !savingDeposito && setDepositoModalVisible(false)}
              >
                <Ionicons name="close" size={18} color="#64748b" />
              </TouchableOpacity>
            </View>

            {(() => {
              const listaDelSector = getBeneficiariosPorSectorNombre(sectorDeposito);
              const filtradosModal = listaDelSector.filter((b: any) => {
                if (!filtroBusquedaDeposito.trim()) return true;
                const q = filtroBusquedaDeposito.toLowerCase().trim();
                return (
                  String(b.nombres_apellidos || b.nombres || '').toLowerCase().includes(q) ||
                  String(b.dni || '').includes(q)
                );
              });
              const litrosNum = parseFloat(litrosTotalesDeposito) || 0;
              const marcadosCount = selectedBenefIdsDeposito.length;
              const desmarcadosCount = Math.max(0, listaDelSector.length - marcadosCount);
              const litrosPorBenef = marcadosCount > 0 ? Number((litrosNum / marcadosCount).toFixed(2)) : 0;

              const listaMarcados = listaDelSector.filter((b: any) =>
                selectedBenefIdsDeposito.includes(Number(b.id))
              );
              const {
                cuotaSemanal: cuotaSemanalSector,
                cuotaDiaria: cuotaDiariaSector,
                entregadoSemana: entregadoSemanaSector,
                restanteSemana: restanteAntesDeHoySector,
                habitantes: habitantesSector,
              } = calcularEstimadoSemanalListaApp(listaMarcados);

              const acumuladoConHoySector = Number((entregadoSemanaSector + litrosNum).toFixed(2));
              const restanteDespuesDeHoySector = Math.max(
                0,
                Number((cuotaSemanalSector - acumuladoConHoySector).toFixed(2))
              );
              const pctAvanceSem =
                cuotaSemanalSector > 0
                  ? Math.min(100, Number(((acumuladoConHoySector / cuotaSemanalSector) * 100).toFixed(1)))
                  : 0;

              return (
                <ScrollView
                  ref={depositoScrollRef}
                  showsVerticalScrollIndicator={false}
                  keyboardShouldPersistTaps="handled"
                  contentContainerStyle={{
                    paddingBottom: keyboardHeight > 0 ? keyboardHeight * 0.75 + 60 : 14,
                  }}
                >
                  {/* 1. SELECCIÓN DE SECTOR */}
                  <Text style={styles.paramInputLabel}>1. SELECCIONE EL SECTOR DEL DEPÓSITO:</Text>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    keyboardShouldPersistTaps="handled"
                    contentContainerStyle={{ gap: 6, paddingBottom: 8 }}
                  >
                    {getSectoresDisponiblesDeposito().map((secName, idx) => {
                      const active = sectorDeposito.toLowerCase() === secName.toLowerCase();
                      const countSec = getBeneficiariosPorSectorNombre(secName).length;
                      return (
                        <TouchableOpacity
                          key={idx}
                          onPress={() => handleChangeSectorDeposito(secName)}
                          style={{
                            paddingHorizontal: 11,
                            paddingVertical: 7,
                            borderRadius: 14,
                            borderWidth: 1.5,
                            borderColor: active ? '#0284c7' : '#cbd5e1',
                            backgroundColor: active ? '#0284c7' : '#f8fafc',
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 5,
                          }}
                        >
                          <Ionicons
                            name="location-outline"
                            size={12}
                            color={active ? '#ffffff' : '#0369a1'}
                          />
                          <Text
                            style={{
                              fontSize: 11,
                              fontWeight: '800',
                              color: active ? '#ffffff' : '#334155',
                            }}
                          >
                            {secName} ({countSec})
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>

                  {/* CONTROL SEMANAL DEL SECTOR (META ESTIMADA VS. ENTREGAS DIARIAS Y RESTANTE) */}
                  <View
                    style={{
                      backgroundColor: '#eff6ff',
                      borderWidth: 1.5,
                      borderColor: '#93c5fd',
                      borderRadius: 14,
                      padding: 10,
                      marginBottom: 8,
                    }}
                  >
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                      <Text style={{ fontSize: 10.5, fontWeight: '900', color: '#1e3a8a' }}>
                        📅 CONTROL SEMANAL ({marcadosCount} fam. • {habitantesSector} hab.)
                      </Text>
                      <Text style={{ fontSize: 10.5, fontWeight: '800', color: pctAvanceSem >= 100 ? '#15803d' : '#1d4ed8' }}>
                        {pctAvanceSem}% sem.
                      </Text>
                    </View>

                    <View style={{ flexDirection: 'row', gap: 6, marginBottom: 6 }}>
                      <View style={{ flex: 1, backgroundColor: '#ffffff', borderRadius: 8, padding: 6, borderWidth: 1, borderColor: '#bfdbfe' }}>
                        <Text style={{ fontSize: 9, fontWeight: '700', color: '#64748b' }}>ESTIMADO SEM.</Text>
                        <Text style={{ fontSize: 12, fontWeight: '900', color: '#1e40af' }}>
                          {Number(cuotaSemanalSector).toFixed(2)} L
                        </Text>
                      </View>
                      <View style={{ flex: 1, backgroundColor: '#ffffff', borderRadius: 8, padding: 6, borderWidth: 1, borderColor: '#cbd5e1' }}>
                        <Text style={{ fontSize: 9, fontWeight: '700', color: '#64748b' }}>YA ENTREGADO</Text>
                        <Text style={{ fontSize: 12, fontWeight: '900', color: '#0f766e' }}>
                          {Number(entregadoSemanaSector).toFixed(2)} L
                        </Text>
                      </View>
                      <View
                        style={{
                          flex: 1.15,
                          backgroundColor: restanteDespuesDeHoySector > 0 ? '#fffbeb' : '#dcfce7',
                          borderRadius: 8,
                          padding: 6,
                          borderWidth: 1,
                          borderColor: restanteDespuesDeHoySector > 0 ? '#fcd34d' : '#86efac',
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 9,
                            fontWeight: '800',
                            color: restanteDespuesDeHoySector > 0 ? '#b45309' : '#166534',
                          }}
                        >
                          RESTANTE SEM.
                        </Text>
                        <Text
                          style={{
                            fontSize: 12,
                            fontWeight: '900',
                            color: restanteDespuesDeHoySector > 0 ? '#d97706' : '#15803d',
                          }}
                        >
                          {Number(restanteDespuesDeHoySector).toFixed(2)} L
                        </Text>
                      </View>
                    </View>

                    <View style={{ height: 6, backgroundColor: '#dbeafe', borderRadius: 999, overflow: 'hidden' }}>
                      <View
                        style={{
                          width: `${pctAvanceSem}%`,
                          height: '100%',
                          backgroundColor: pctAvanceSem >= 100 ? '#16a34a' : '#0284c7',
                        }}
                      />
                    </View>
                  </View>

                  {/* 2. VOLUMEN TOTAL ENTREGADO EN EL DEPÓSITO HOY */}
                  <View style={{ marginTop: 4, marginBottom: 8 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      <Text style={styles.paramInputLabel}>2. AGUA TOTAL ENTREGADA EN EL DEPÓSITO (LITROS):</Text>
                      <TouchableOpacity onPress={() => setDiaPickerModalVisible(true)}>
                        <Text style={{ fontSize: 11, fontWeight: '800', color: '#0284c7' }}>
                          📅 {diaSeleccionado?.fechaDisplay || 'Hoy'}
                        </Text>
                      </TouchableOpacity>
                    </View>

                    <View style={styles.paramInputWrapper}>
                      <TextInput
                        style={[styles.paramInputText, { fontSize: 16 }]}
                        value={litrosTotalesDeposito}
                        onChangeText={setLitrosTotalesDeposito}
                        keyboardType="numeric"
                        placeholder={`Ej. ${restanteAntesDeHoySector || cuotaSemanalSector}`}
                        placeholderTextColor="#94a3b8"
                        onFocus={() => focusScrollTo('DEPOSITO', 150)}
                      />
                      <Text style={styles.paramInputUnit}>Litros</Text>
                    </View>

                    {/* BOTONES RÁPIDOS DE VOLUMEN (SEMANAL, RESTANTE, DIARIO Y CISTERNA) */}
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      keyboardShouldPersistTaps="handled"
                      contentContainerStyle={{ gap: 6, marginTop: 6 }}
                    >
                      {[
                        ...(cuotaDiariaSector > 0
                          ? [{ label: `☀️ Cuota Día (${cuotaDiariaSector} L)`, val: String(cuotaDiariaSector) }]
                          : []),
                        ...(restanteAntesDeHoySector > 0 && restanteAntesDeHoySector !== cuotaSemanalSector
                          ? [{ label: `⏳ Restante Sem. (${restanteAntesDeHoySector} L)`, val: String(restanteAntesDeHoySector) }]
                          : []),
                        ...(cuotaSemanalSector > 0
                          ? [{ label: `📅 Estimado Sem. (${cuotaSemanalSector} L)`, val: String(cuotaSemanalSector) }]
                          : []),
                        { label: '15,000 L (15m³)', val: '15000' },
                        { label: '19,000 L (19m³)', val: '19000' },
                      ].map((preset, idx) => (
                        <TouchableOpacity
                          key={idx}
                          onPress={() => setLitrosTotalesDeposito(preset.val)}
                          style={{
                            backgroundColor: litrosTotalesDeposito === preset.val ? '#e0f2fe' : '#f1f5f9',
                            borderWidth: 1,
                            borderColor: litrosTotalesDeposito === preset.val ? '#0284c7' : '#cbd5e1',
                            borderRadius: 10,
                            paddingHorizontal: 9,
                            paddingVertical: 4,
                          }}
                        >
                          <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#0369a1' }}>
                            {preset.label}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </ScrollView>
                  </View>

                  {/* RESUMEN AUTOMÁTICO DE LA DIVISIÓN */}
                  <View
                    style={{
                      backgroundColor: '#f0fdf4',
                      borderWidth: 1.5,
                      borderColor: '#86efac',
                      borderRadius: 14,
                      padding: 10,
                      marginBottom: 10,
                    }}
                  >
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      <Text style={{ fontSize: 11, fontWeight: '800', color: '#166534' }}>
                        ➗ DIVISIÓN ENTRE BENEFICIARIOS MARCADOS:
                      </Text>
                      <Text style={{ fontSize: 13, fontWeight: '900', color: '#15803d' }}>
                        {litrosPorBenef.toLocaleString()} L / fam.
                      </Text>
                    </View>
                    <Text style={{ fontSize: 11, color: '#15803d', marginTop: 2 }}>
                      {litrosNum.toLocaleString()} L ÷ {marcadosCount} beneficiarios seleccionados ={' '}
                      <Text style={{ fontWeight: '800' }}>{litrosPorBenef.toLocaleString()} L c/u</Text>
                      {desmarcadosCount > 0 ? ` (${desmarcadosCount} excluidos para otro depósito)` : ''}
                    </Text>
                  </View>

                  {/* 3. LISTA DE BENEFICIARIOS CON OPCIÓN DE DESMARCAR CASOS ESPECIALES */}
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <Text style={styles.paramInputLabel}>
                      3. BENEFICIARIOS ({marcadosCount}/{listaDelSector.length} MARCADOS):
                    </Text>
                    <View style={{ flexDirection: 'row', gap: 6 }}>
                      <TouchableOpacity
                        onPress={() => {
                          const pendientes = listaDelSector.filter(isBeneficiarioPendienteSemanaApp);
                          const pIds = (pendientes.length > 0 ? pendientes : listaDelSector).map((b: any) => Number(b.id));
                          setSelectedBenefIdsDeposito(pIds);
                          const calc = calcularEstimadoSemanalListaApp(pendientes.length > 0 ? pendientes : listaDelSector);
                          if (calc.cuotaDiaria > 0) setLitrosTotalesDeposito(String(calc.cuotaDiaria));
                        }}
                        style={{
                          backgroundColor: '#fef3c7',
                          paddingHorizontal: 8,
                          paddingVertical: 3,
                          borderRadius: 8,
                        }}
                      >
                        <Text style={{ fontSize: 10.5, fontWeight: '800', color: '#b45309' }}>⏳ Pendientes</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => {
                          const allIds = listaDelSector.map((b: any) => Number(b.id));
                          setSelectedBenefIdsDeposito(allIds);
                          const calc = calcularEstimadoSemanalListaApp(listaDelSector);
                          if (calc.cuotaDiaria > 0) setLitrosTotalesDeposito(String(calc.cuotaDiaria));
                        }}
                        style={{
                          backgroundColor: '#e0f2fe',
                          paddingHorizontal: 8,
                          paddingVertical: 3,
                          borderRadius: 8,
                        }}
                      >
                        <Text style={{ fontSize: 10.5, fontWeight: '800', color: '#0369a1' }}>☑ Todos</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => setSelectedBenefIdsDeposito([])}
                        style={{
                          backgroundColor: '#fee2e2',
                          paddingHorizontal: 8,
                          paddingVertical: 3,
                          borderRadius: 8,
                        }}
                      >
                        <Text style={{ fontSize: 10.5, fontWeight: '800', color: '#b91c1c' }}>☐ Ninguno</Text>
                      </TouchableOpacity>
                    </View>
                  </View>

                  {/* BUSCADOR PARA DESMARCAR CASO ESPECIAL */}
                  <View style={[styles.sectorMiniSearchWrapper, { marginBottom: 6 }]}>
                    <Ionicons name="search-outline" size={14} color="#64748b" style={{ marginRight: 6 }} />
                    <TextInput
                      style={styles.sectorMiniSearchInput}
                      placeholder="Buscar beneficiario para desmarcar caso especial..."
                      placeholderTextColor="#94a3b8"
                      value={filtroBusquedaDeposito}
                      onChangeText={setFiltroBusquedaDeposito}
                      onFocus={() => focusScrollTo('DEPOSITO', 340)}
                    />
                    {filtroBusquedaDeposito ? (
                      <TouchableOpacity onPress={() => setFiltroBusquedaDeposito('')}>
                        <Ionicons name="close-circle" size={14} color="#94a3b8" />
                      </TouchableOpacity>
                    ) : null}
                  </View>

                  <View
                    style={{
                      maxHeight: 195,
                      borderWidth: 1,
                      borderColor: '#e2e8f0',
                      borderRadius: 12,
                      backgroundColor: '#f8fafc',
                      padding: 6,
                      marginBottom: 10,
                    }}
                  >
                    <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled">
                      {filtradosModal.map((b: any) => {
                        const isChecked = selectedBenefIdsDeposito.includes(Number(b.id));
                        const miembrosFam = Number(b.num_miembros || 1);
                        const cuotaSemFam = Number(b.cuota_semanal || miembrosFam * 350);
                        const entregadoPrevFam = Number(b.litros_esta_semana || b.litros_entregados_semana || 0);
                        const restanteSemFam = Math.max(
                          0,
                          Number((cuotaSemFam - entregadoPrevFam - (isChecked ? litrosPorBenef : 0)).toFixed(2))
                        );
                        return (
                          <TouchableOpacity
                            key={b.id}
                            onPress={() => handleToggleBenefDeposito(Number(b.id))}
                            activeOpacity={0.75}
                            style={{
                              flexDirection: 'row',
                              alignItems: 'center',
                              paddingVertical: 7,
                              paddingHorizontal: 8,
                              marginBottom: 4,
                              borderRadius: 10,
                              backgroundColor: isChecked ? '#ffffff' : '#fef2f2',
                              borderWidth: 1,
                              borderColor: isChecked ? '#bae6fd' : '#fecaca',
                              gap: 8,
                            }}
                          >
                            <Ionicons
                              name={isChecked ? 'checkbox' : 'square-outline'}
                              size={20}
                              color={isChecked ? '#0284c7' : '#ef4444'}
                            />
                            <View style={{ flex: 1 }}>
                              <Text
                                style={{
                                  fontSize: 12,
                                  fontWeight: '700',
                                  color: isChecked ? '#0f172a' : '#991b1b',
                                  textDecorationLine: isChecked ? 'none' : 'line-through',
                                }}
                                numberOfLines={1}
                              >
                                {b.nombres_apellidos || b.nombres}
                              </Text>
                              <Text style={{ fontSize: 10, color: '#64748b' }}>
                                DNI: {b.dni} • 👥 {miembrosFam} hab. (Sem: {cuotaSemFam}L)
                                {!isChecked ? ' • Otro depósito' : ` • Resta: ${Number(restanteSemFam).toFixed(2)}L`}
                              </Text>
                            </View>
                            <View
                              style={{
                                backgroundColor: isChecked ? '#dcfce7' : '#fee2e2',
                                paddingHorizontal: 7,
                                paddingVertical: 3,
                                borderRadius: 8,
                              }}
                            >
                              <Text
                                style={{
                                  fontSize: 11,
                                  fontWeight: '800',
                                  color: isChecked ? '#15803d' : '#b91c1c',
                                }}
                              >
                                {isChecked ? `+${Number(litrosPorBenef).toFixed(2)} L` : '0 L'}
                              </Text>
                            </View>
                          </TouchableOpacity>
                        );
                      })}
                    </ScrollView>
                  </View>

                  {/* 4. FOTO OPCIONAL DEL DEPÓSITO (CÁMARA O GALERÍA) */}
                  <View style={{ marginBottom: 12 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <TouchableOpacity
                        onPress={handleTakePhotoDeposito}
                        style={{
                          flex: 1,
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: 6,
                          paddingVertical: 9,
                          borderRadius: 12,
                          borderWidth: 1.5,
                          borderColor: fotoDepositoUri ? '#16a34a' : '#0284c7',
                          backgroundColor: fotoDepositoUri ? '#f0fdf4' : '#f0f9ff',
                        }}
                      >
                        <Ionicons
                          name="camera-outline"
                          size={16}
                          color={fotoDepositoUri ? '#15803d' : '#0284c7'}
                        />
                        <Text
                          style={{
                            fontSize: 12,
                            fontWeight: '800',
                            color: fotoDepositoUri ? '#15803d' : '#0284c7',
                          }}
                        >
                          Tomar Foto
                        </Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        onPress={handlePickPhotoDepositoFromGallery}
                        style={{
                          flex: 1,
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: 6,
                          paddingVertical: 9,
                          borderRadius: 12,
                          borderWidth: 1.5,
                          borderColor: fotoDepositoUri ? '#16a34a' : '#0284c7',
                          backgroundColor: fotoDepositoUri ? '#f0fdf4' : '#f0f9ff',
                        }}
                      >
                        <Ionicons
                          name="images-outline"
                          size={16}
                          color={fotoDepositoUri ? '#15803d' : '#0284c7'}
                        />
                        <Text
                          style={{
                            fontSize: 12,
                            fontWeight: '800',
                            color: fotoDepositoUri ? '#15803d' : '#0284c7',
                          }}
                        >
                          Subir de Galería
                        </Text>
                      </TouchableOpacity>
                    </View>

                    {fotoDepositoUri ? (
                      <View
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          marginTop: 6,
                          backgroundColor: '#f0fdf4',
                          borderRadius: 10,
                          paddingHorizontal: 10,
                          paddingVertical: 6,
                          borderWidth: 1,
                          borderColor: '#bbf7d0',
                        }}
                      >
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <Ionicons name="checkmark-circle" size={16} color="#16a34a" />
                          <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#15803d' }}>
                            Fotografía del depósito lista
                          </Text>
                        </View>
                        <TouchableOpacity onPress={() => setFotoDepositoUri(null)}>
                          <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#dc2626' }}>Quitar</Text>
                        </TouchableOpacity>
                      </View>
                    ) : null}
                  </View>

                  {/* BOTONES ACCIÓN */}
                  <View style={styles.modalCalidadBtnRow}>
                    <TouchableOpacity
                      style={styles.modalCalidadCancelBtn}
                      disabled={savingDeposito}
                      onPress={() => setDepositoModalVisible(false)}
                    >
                      <Text style={styles.modalCalidadCancelText}>Cancelar</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[styles.modalCalidadSaveBtn, { flex: 1.6 }]}
                      disabled={savingDeposito || marcadosCount === 0}
                      onPress={() => handleGuardarEntregaDepositoSector(false)}
                    >
                      {savingDeposito ? (
                        <ActivityIndicator size="small" color="#ffffff" />
                      ) : (
                        <>
                          <Ionicons name="checkmark-done-circle-outline" size={18} color="#ffffff" />
                          <Text style={styles.modalCalidadSaveText}>
                            Entregar ({marcadosCount} fam • {Number(litrosPorBenef).toFixed(2)}L)
                          </Text>
                        </>
                      )}
                    </TouchableOpacity>
                  </View>
                </ScrollView>
              );
            })()}
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* MODAL COINCIDENCIAS DE BÚSQUEDA (CUANDO SE ENCUENTRAN VARIOS BENEFICIARIOS) */}
      <Modal
        visible={coincidenciasModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setCoincidenciasModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.coincidenciasModalContent}>
            {/* HEADER MODAL */}
            <View style={styles.modalCalidadHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                <View style={[styles.avatarCircle, { width: 34, height: 34, borderRadius: 17, backgroundColor: '#e0f2fe' }]}>
                  <Ionicons name="people" size={18} color="#0284c7" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.modalCalidadTitle}>
                    {coincidenciasResultados.length} Coincidencias Encontradas
                  </Text>
                  <Text style={{ fontSize: 11, color: '#64748b' }}>
                    Seleccione el beneficiario para registrar la entrega
                  </Text>
                </View>
              </View>

              <TouchableOpacity
                onPress={() => setCoincidenciasModalVisible(false)}
                style={styles.modalCloseCircle}
                activeOpacity={0.7}
              >
                <Ionicons name="close" size={20} color="#64748b" />
              </TouchableOpacity>
            </View>

            {/* LISTA CON SCROLL DE COINCIDENCIAS */}
            <ScrollView style={{ maxHeight: 380, marginTop: 10 }}>
              <View style={{ gap: 8 }}>
                {coincidenciasResultados.map((item, idx) => {
                  const itemNombre = item.nombres || item.nombres_apellidos || 'Sin nombre';
                  const itemSector = item.sector_aahh || item.sector || 'Sector';
                  const itemDni = item.dni || '-';
                  const itemVale = item.vale_codigo || null;
                  const itemAtendido = !!item.atendido_esta_semana || (Number(item.saldo_semanal) <= 0 && Number(item.litros_entregados_semana) > 0);

                  return (
                    <TouchableOpacity
                      key={item.id ? `c-${item.id}` : `c-idx-${idx}`}
                      style={styles.coincidenciaCard}
                      onPress={() => {
                        setCoincidenciasModalVisible(false);
                        seleccionarBeneficiarioFinal(item);
                      }}
                      activeOpacity={0.85}
                    >
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                        <View style={{ flex: 1, marginRight: 8 }}>
                          <Text style={styles.coincidenciaNombre} numberOfLines={1}>
                            {itemNombre}
                          </Text>

                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 3, flexWrap: 'wrap' }}>
                            <Text style={styles.coincidenciaDni}>
                              DNI: <Text style={{ fontWeight: '800', color: '#0f172a' }}>{itemDni}</Text>
                            </Text>
                            <Text style={styles.coincidenciaSector}>
                              📍 {itemSector}
                            </Text>
                          </View>

                          {itemVale ? (
                            <View style={[styles.miniValeBadge, { marginTop: 4, alignSelf: 'flex-start' }]}>
                              <Text style={styles.miniValeBadgeText}>🎫 {itemVale}</Text>
                            </View>
                          ) : null}
                        </View>

                        <View style={{ alignItems: 'flex-end', gap: 4 }}>
                          <View style={itemAtendido ? styles.benefStatusOk : styles.benefStatusPending}>
                            <Text style={itemAtendido ? styles.benefStatusOkText : styles.benefStatusPendingText}>
                              {itemAtendido ? 'Atendido' : 'Pendiente'}
                            </Text>
                          </View>

                          <View style={styles.coincidenciaSelectBtn}>
                            <Text style={styles.coincidenciaSelectBtnText}>Elegir</Text>
                            <Ionicons name="arrow-forward" size={11} color="#0284c7" />
                          </View>
                        </View>
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </ScrollView>

            <TouchableOpacity
              style={styles.modalCancelPillBtn}
              onPress={() => setCoincidenciasModalVisible(false)}
              activeOpacity={0.8}
            >
              <Text style={styles.modalCancelPillText}>Cerrar</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* MODAL SELECTOR DE DÍA DE ENTREGA (7 DÍAS DEL CICLO SEMANAL) */}
      <Modal
        visible={diaPickerModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setDiaPickerModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.diaPickerModalContent}>
            {/* MODAL HEADER */}
            <View style={styles.modalCalidadHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                <View style={styles.modalDiaCalendarIconBox}>
                  <Ionicons name="calendar" size={20} color="#0284c7" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.modalCalidadTitle}>Elegir Fecha de Reparto</Text>
                  <Text style={styles.modalCalidadSubtitle}>Semana actual, anteriores o cualquier fecha</Text>
                </View>
              </View>

              <TouchableOpacity
                onPress={() => setDiaPickerModalVisible(false)}
                style={styles.modalCloseCircle}
                activeOpacity={0.7}
              >
                <Ionicons name="close" size={18} color="#64748b" />
              </TouchableOpacity>
            </View>

            {/* NAVEGACIÓN DE SEMANAS ANTERIORES / SIGUIENTES */}
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginBottom: 10 }}>
              <TouchableOpacity
                onPress={() => cambiarSemanaReparto(weekOffset - 1)}
                style={{ flex: 1, backgroundColor: '#f1f5f9', borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 8, paddingVertical: 8, alignItems: 'center' }}
                activeOpacity={0.8}
              >
                <Text style={{ fontSize: 12, fontWeight: '800', color: '#0f172a' }}>◀ Sem. Ant.</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => cambiarSemanaReparto(0)}
                style={{ paddingHorizontal: 12, backgroundColor: weekOffset === 0 ? '#0284c7' : '#e0f2fe', borderRadius: 8, paddingVertical: 8, alignItems: 'center' }}
                activeOpacity={0.8}
              >
                <Text style={{ fontSize: 12, fontWeight: '800', color: weekOffset === 0 ? '#ffffff' : '#0369a1' }}>Hoy</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => cambiarSemanaReparto(weekOffset + 1)}
                style={{ flex: 1, backgroundColor: '#f1f5f9', borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 8, paddingVertical: 8, alignItems: 'center' }}
                activeOpacity={0.8}
              >
                <Text style={{ fontSize: 12, fontWeight: '800', color: '#0f172a' }}>Sem. Sig. ▶</Text>
              </TouchableOpacity>
            </View>

            {/* INGRESO DIRECTO DE CUALQUIER FECHA ANTERIOR */}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 12 }}>
              <TextInput
                value={fechaManualInput}
                onChangeText={setFechaManualInput}
                placeholder="Otra fecha: DD/MM/AAAA (ej. 03/12/2026)"
                placeholderTextColor="#94a3b8"
                keyboardType="numbers-and-punctuation"
                style={{
                  flex: 1,
                  backgroundColor: '#f8fafc',
                  borderWidth: 1,
                  borderColor: '#cbd5e1',
                  borderRadius: 8,
                  paddingHorizontal: 10,
                  paddingVertical: 8,
                  fontSize: 12.5,
                  color: '#0f172a',
                }}
              />
              <TouchableOpacity
                onPress={aplicarFechaManualReparto}
                style={{ backgroundColor: '#0284c7', borderRadius: 8, paddingHorizontal: 14, paddingVertical: 9 }}
                activeOpacity={0.8}
              >
                <Text style={{ color: '#ffffff', fontSize: 12.5, fontWeight: '800' }}>Ir</Text>
              </TouchableOpacity>
            </View>

            {/* LISTA DE LOS 7 DÍAS DE LA SEMANA SELECCIONADA */}
            <ScrollView style={{ maxHeight: 300 }}>
              <View style={{ gap: 8 }}>
                {diasSemana.map((d: any) => {
                  const isSelected = diaSeleccionado?.fechaIso === d.fechaIso;
                  return (
                    <TouchableOpacity
                      key={`modal-dia-opt-${d.fechaIso}`}
                      style={[
                        styles.diaModalRowCard,
                        isSelected && styles.diaModalRowCardActive,
                      ]}
                      onPress={() => {
                        setDiaSeleccionado(d);
                        setDiaPickerModalVisible(false);
                      }}
                      activeOpacity={0.82}
                    >
                      <View style={[styles.diaModalIconBox, isSelected && styles.diaModalIconBoxActive]}>
                        <Text style={[styles.diaModalCodigo, isSelected && styles.diaModalCodigoActive]}>
                          {d.codigo}
                        </Text>
                      </View>

                      <View style={{ flex: 1, marginLeft: 10 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <Text style={[styles.diaModalNombre, isSelected && styles.diaModalNombreActive]}>
                            {d.nombre}
                          </Text>
                          {d.esHoy ? (
                            <View style={styles.diaPillHoyBadgeModal}>
                              <Text style={styles.diaPillHoyTextModal}>HOY (ACTUAL)</Text>
                            </View>
                          ) : null}
                        </View>
                        <Text style={styles.diaModalFechaSub}>
                          Fecha: {d.fechaDisplay}
                        </Text>
                      </View>

                      <Ionicons
                        name={isSelected ? "radio-button-on" : "radio-button-off"}
                        size={20}
                        color={isSelected ? "#0284c7" : "#cbd5e1"}
                      />
                    </TouchableOpacity>
                  );
                })}
              </View>
            </ScrollView>

            <TouchableOpacity
              style={[styles.modalCancelPillBtn, { marginTop: 14 }]}
              onPress={() => setDiaPickerModalVisible(false)}
              activeOpacity={0.8}
            >
              <Text style={styles.modalCancelPillText}>Cerrar</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* MODAL DETALLE DE ENTREGAS REALIZADAS HOY / FECHA SELECCIONADA */}
      <Modal
        visible={modalEntregasDiaVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setModalEntregasDiaVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.entregasDiaModalContent}>
            {/* MODAL HEADER */}
            <View style={styles.modalCalidadHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                <View style={[styles.avatarCircle, { width: 38, height: 38, borderRadius: 19, backgroundColor: '#e0f2fe' }]}>
                  <Ionicons name="clipboard" size={20} color="#0284c7" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.modalCalidadTitle}>Entregas Realizadas</Text>
                  <Text style={styles.modalCalidadSubtitle}>
                    {getFechaLarga(diaSeleccionado)}
                  </Text>
                </View>
              </View>

              <TouchableOpacity
                onPress={() => setModalEntregasDiaVisible(false)}
                style={styles.modalCloseCircle}
                activeOpacity={0.7}
              >
                <Ionicons name="close" size={20} color="#64748b" />
              </TouchableOpacity>
            </View>

            {/* KPI CHIPS RESUMEN */}
            <View style={styles.entregasKpiRow}>
              <View style={styles.entregaKpiChip}>
                <Ionicons name="water" size={12} color="#0284c7" />
                <Text style={styles.entregaKpiChipText}>
                  {diaMetrics.volRepartido.toLocaleString('es-PE')} Lts
                </Text>
              </View>

              <View style={[styles.entregaKpiChip, { backgroundColor: '#f0fdf4', borderColor: '#bbf7d0' }]}>
                <Ionicons name="people" size={12} color="#16a34a" />
                <Text style={[styles.entregaKpiChipText, { color: '#166534' }]}>
                  {diaMetrics.familias} Familias
                </Text>
              </View>

              <View style={[styles.entregaKpiChip, { backgroundColor: '#f8fafc', borderColor: '#cbd5e1' }]}>
                <Ionicons name="cloud-done-outline" size={12} color="#0369a1" />
                <Text style={[styles.entregaKpiChipText, { color: '#334155' }]}>
                  {entregasDelDia.filter(e => e.sincronizado === 1 || e.sync_status === 'SYNCED').length} Sinc.
                </Text>
              </View>

              {entregasDelDia.some(e => e.sincronizado === 0 || e.sync_status !== 'SYNCED') && (
                <View style={[styles.entregaKpiChip, { backgroundColor: '#fef3c7', borderColor: '#fde68a' }]}>
                  <Ionicons name="time-outline" size={12} color="#b45309" />
                  <Text style={[styles.entregaKpiChipText, { color: '#b45309' }]}>
                    {entregasDelDia.filter(e => e.sincronizado === 0 || e.sync_status !== 'SYNCED').length} Pend.
                  </Text>
                </View>
              )}
            </View>

            {/* BUSCADOR DENTRO DEL MODAL */}
            <View style={styles.modalFilterSearchBox}>
              <Ionicons name="search" size={15} color="#94a3b8" />
              <TextInput
                style={styles.modalFilterSearchInput}
                placeholder="Buscar por nombre, DNI o sector..."
                placeholderTextColor="#94a3b8"
                value={filtroModalEntregas}
                onChangeText={setFiltroModalEntregas}
              />
              {filtroModalEntregas.length > 0 && (
                <TouchableOpacity onPress={() => setFiltroModalEntregas('')}>
                  <Ionicons name="close-circle" size={16} color="#94a3b8" />
                </TouchableOpacity>
              )}
            </View>

            {/* LISTA DE ENTREGAS */}
            {loadingEntregasDia ? (
              <View style={{ paddingVertical: 40, alignItems: 'center' }}>
                <ActivityIndicator size="large" color="#0284c7" />
                <Text style={{ fontSize: 12, color: '#64748b', marginTop: 10 }}>Cargando registros...</Text>
              </View>
            ) : (() => {
              const term = filtroModalEntregas.trim().toLowerCase();
              const filtradas = entregasDelDia.filter((e) => {
                if (!term) return true;
                const nom = (e.nombres_apellidos || '').toLowerCase();
                const d = (e.dni || '').toLowerCase();
                const s = (e.sector || '').toLowerCase();
                return nom.includes(term) || d.includes(term) || s.includes(term);
              });

              if (filtradas.length === 0) {
                return (
                  <View style={styles.entregasEmptyBox}>
                    <Ionicons name="file-tray-outline" size={40} color="#cbd5e1" />
                    <Text style={styles.entregasEmptyTitle}>
                      {entregasDelDia.length === 0
                        ? 'Sin entregas registradas en esta fecha'
                        : 'No se encontraron coincidencias'}
                    </Text>
                    <Text style={styles.entregasEmptySub}>
                      {entregasDelDia.length === 0
                        ? 'Las entregas individuales y de depósitos únicos registradas para esta jornada se mostrarán aquí.'
                        : 'Prueba con otro término de búsqueda.'}
                    </Text>
                  </View>
                );
              }

              return (
                <ScrollView style={{ maxHeight: 420 }} showsVerticalScrollIndicator={false}>
                  <View style={{ gap: 8, paddingVertical: 4 }}>
                    {filtradas.map((item, idx) => {
                      const esDep = String(item.local_id || '').startsWith('dep-') || String(item.observaciones_entrega || '').includes('Depósito Único');
                      const isSynced = item.sincronizado === 1 || item.sync_status === 'SYNCED';
                      const fotoUri = item.foto_local_uri || item.foto_evidencia;

                      return (
                        <View key={`ent-dia-${item.id || item.local_id || idx}`} style={styles.entregaDiaCard}>
                          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                            <View style={{ flex: 1, marginRight: 8 }}>
                              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                <Text style={styles.entregaDiaNombre} numberOfLines={1}>
                                  {idx + 1}. {item.nombres_apellidos}
                                </Text>
                                <View style={[styles.tagTipoEntrega, esDep ? styles.tagTipoDeposito : styles.tagTipoIndividual]}>
                                  <Text style={[styles.tagTipoEntregaText, esDep ? styles.tagTipoDepositoText : styles.tagTipoIndividualText]}>
                                    {esDep ? '🏢 Depósito' : '🏠 Domicilio'}
                                  </Text>
                                </View>
                              </View>

                              <Text style={styles.entregaDiaMeta}>
                                DNI: {item.dni || 'Sin DNI'} • {item.sector || 'Sector'} {item.mz ? `• Mz. ${item.mz}` : ''} {item.lt ? `Lt. ${item.lt}` : ''}
                              </Text>
                            </View>

                            <View style={styles.entregaDiaLitrosBadge}>
                              <Ionicons name="water" size={11} color="#0284c7" />
                              <Text style={styles.entregaDiaLitrosText}>
                                {Number(item.litros_entregados || 0).toLocaleString('es-PE')} L
                              </Text>
                            </View>
                          </View>

                          <View style={styles.entregaDiaFooterRow}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                              <Ionicons name="time-outline" size={12} color="#64748b" />
                              <Text style={styles.entregaDiaHoraText}>
                                {formatHoraEntrega(item.fecha_captura || item.fecha_hora)}
                              </Text>
                            </View>

                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                              {fotoUri ? (
                                <TouchableOpacity
                                  style={styles.btnMiniVerFoto}
                                  onPress={() => {
                                    setTempPhotoUri(fotoUri);
                                    setPhotoPreviewVisible(true);
                                  }}
                                  activeOpacity={0.7}
                                >
                                  <Ionicons name="image-outline" size={11} color="#0284c7" />
                                  <Text style={styles.btnMiniVerFotoText}>Foto</Text>
                                </TouchableOpacity>
                              ) : null}

                              <View style={[styles.tagSyncBadge, isSynced ? styles.tagSyncBadgeOk : styles.tagSyncBadgePend]}>
                                <Ionicons
                                  name={isSynced ? "cloud-done" : "cloud-upload-outline"}
                                  size={10}
                                  color={isSynced ? "#15803d" : "#b45309"}
                                />
                                <Text style={[styles.tagSyncBadgeText, isSynced ? styles.tagSyncBadgeTextOk : styles.tagSyncBadgeTextPend]}>
                                  {isSynced ? 'Sincronizado' : 'En Celular'}
                                </Text>
                              </View>
                            </View>
                          </View>

                          {item.observaciones_entrega &&
                            !String(item.observaciones_entrega).startsWith('Entrega en Depósito Único') &&
                            !String(item.observaciones_entrega).startsWith('Entrega domiciliaria') && (
                              <Text style={styles.entregaDiaObs} numberOfLines={1}>
                                📝 {item.observaciones_entrega}
                              </Text>
                            )}
                        </View>
                      );
                    })}
                  </View>
                </ScrollView>
              );
            })()}

            <TouchableOpacity
              style={[styles.modalCancelPillBtn, { marginTop: 14 }]}
              onPress={() => setModalEntregasDiaVisible(false)}
              activeOpacity={0.8}
            >
              <Text style={styles.modalCancelPillText}>Cerrar</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* MODAL DE CIERRE DE JORNADA DIARIO (SUGERENCIA 4) */}
      <Modal
        visible={cierreJornadaModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setCierreJornadaModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.entregasDiaModalContent}>
            <View style={styles.modalCalidadHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                <View style={[styles.avatarCircle, { width: 38, height: 38, borderRadius: 19, backgroundColor: '#dcfce7' }]}>
                  <Ionicons name="shield-checkmark" size={20} color="#16a34a" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.modalCalidadTitle}>Cierre de Jornada</Text>
                  <Text style={styles.modalCalidadSubtitle}>{getFechaLarga(diaSeleccionado)}</Text>
                </View>
              </View>
              <TouchableOpacity
                onPress={() => setCierreJornadaModalVisible(false)}
                style={styles.modalCloseCircle}
              >
                <Ionicons name="close" size={20} color="#64748b" />
              </TouchableOpacity>
            </View>

            {(() => {
              const entregasDom = entregasDelDia.filter(
                (e) => !String(e.local_id || '').startsWith('dep-') && !String(e.observaciones_entrega || '').includes('Depósito Único')
              );
              const entregasDep = entregasDelDia.filter(
                (e) => String(e.local_id || '').startsWith('dep-') || String(e.observaciones_entrega || '').includes('Depósito Único')
              );
              const litrosDom = Math.round(entregasDom.reduce((acc, e) => acc + (Number(e.litros_entregados) || 0), 0) * 100) / 100;
              const litrosDep = Math.round(entregasDep.reduce((acc, e) => acc + (Number(e.litros_entregados) || 0), 0) * 100) / 100;

              return (
                <View style={{ gap: 10, marginTop: 4 }}>
                  {/* ESTADO DE SINCRONIZACIÓN */}
                  <View
                    style={{
                      backgroundColor: pendientesSyncDiaCount > 0 ? '#fffbeb' : '#f0fdf4',
                      borderWidth: 1.5,
                      borderColor: pendientesSyncDiaCount > 0 ? '#fcd34d' : '#86efac',
                      borderRadius: 14,
                      padding: 12,
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                    }}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                      <Ionicons
                        name={pendientesSyncDiaCount > 0 ? 'cloud-upload-outline' : 'cloud-done'}
                        size={20}
                        color={pendientesSyncDiaCount > 0 ? '#d97706' : '#16a34a'}
                      />
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 12, fontWeight: '800', color: pendientesSyncDiaCount > 0 ? '#b45309' : '#166534' }}>
                          {pendientesSyncDiaCount > 0
                            ? `${pendientesSyncDiaCount} entrega(s) pendientes de subir`
                            : '100% Sincronizado con Servidor EPS'}
                        </Text>
                        <Text style={{ fontSize: 10.5, color: pendientesSyncDiaCount > 0 ? '#92400e' : '#15803d' }}>
                          {pendientesSyncDiaCount > 0
                            ? 'Se sincronizarán automáticamente al confirmar cierre'
                            : 'Todos los registros están respaldados en la nube'}
                        </Text>
                      </View>
                    </View>
                  </View>

                  {/* RESUMEN DE FLOTA Y VIAJES */}
                  <View style={{ backgroundColor: '#f8fafc', borderRadius: 14, padding: 12, borderWidth: 1, borderColor: '#e2e8f0', gap: 6 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                      <Text style={{ fontSize: 11.5, color: '#64748b', fontWeight: '700' }}>Cisterna / Ruta:</Text>
                      <Text style={{ fontSize: 12, color: '#0f172a', fontWeight: '800' }}>
                        🚛 {activeCisterna?.placa || selectedProg?.cisterna_placa || 'CAT-849'} • {viajeEfectivo} Viaje(s)
                      </Text>
                    </View>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                      <Text style={{ fontSize: 11.5, color: '#64748b', fontWeight: '700' }}>Conductor:</Text>
                      <Text style={{ fontSize: 12, color: '#0f172a', fontWeight: '700' }}>
                        {selectedProg?.conductor_nombre || user?.nombres || 'Conductor'}
                      </Text>
                    </View>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                      <Text style={{ fontSize: 11.5, color: '#64748b', fontWeight: '700' }}>Control Sanitario:</Text>
                      <Text style={{ fontSize: 12, color: '#0284c7', fontWeight: '800' }}>
                        Cloro {cloroPpm} ppm • Turb. {turbiedadNtu} NTU
                      </Text>
                    </View>
                  </View>

                  {/* DESGLOSE DE VOLUMEN Y ATENCIÓN */}
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <View style={{ flex: 1, backgroundColor: '#f0f9ff', borderRadius: 12, padding: 10, borderWidth: 1, borderColor: '#bae6fd' }}>
                      <Text style={{ fontSize: 10, fontWeight: '800', color: '#0369a1' }}>🏠 EN DOMICILIO</Text>
                      <Text style={{ fontSize: 14, fontWeight: '900', color: '#0284c7', marginTop: 2 }}>
                        {litrosDom.toLocaleString('es-PE')} L
                      </Text>
                      <Text style={{ fontSize: 10.5, color: '#0369a1', fontWeight: '600' }}>
                        {entregasDom.length} entregas
                      </Text>
                    </View>
                    <View style={{ flex: 1, backgroundColor: '#f0fdfa', borderRadius: 12, padding: 10, borderWidth: 1, borderColor: '#99f6e4' }}>
                      <Text style={{ fontSize: 10, fontWeight: '800', color: '#0f766e' }}>🏢 DEPÓSITO SECTOR</Text>
                      <Text style={{ fontSize: 14, fontWeight: '900', color: '#0d9488', marginTop: 2 }}>
                        {litrosDep.toLocaleString('es-PE')} L
                      </Text>
                      <Text style={{ fontSize: 10.5, color: '#0f766e', fontWeight: '600' }}>
                        {entregasDep.length} familias
                      </Text>
                    </View>
                  </View>

                  {/* TOTAL GENERAL CONSOLIDADO */}
                  <View style={{ backgroundColor: '#0f172a', borderRadius: 14, padding: 14, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <View>
                      <Text style={{ fontSize: 10.5, fontWeight: '800', color: '#94a3b8' }}>TOTAL DESPACHADO HOY</Text>
                      <Text style={{ fontSize: 18, fontWeight: '900', color: '#ffffff', marginTop: 2 }}>
                        {diaMetrics.volRepartido.toLocaleString('es-PE')} L ({(diaMetrics.volRepartido / 1000).toFixed(2)} m³)
                      </Text>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={{ fontSize: 10.5, fontWeight: '800', color: '#86efac' }}>{diaMetrics.familias} Familias</Text>
                      <Text style={{ fontSize: 13, fontWeight: '800', color: '#4ade80', marginTop: 2 }}>
                        S/. {diaMetrics.monto.toFixed(2)}
                      </Text>
                    </View>
                  </View>

                  {/* BOTÓN DE CONFIRMACIÓN Y SINCRONIZACIÓN DE CIERRE */}
                  <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
                    <TouchableOpacity
                      style={[styles.modalCalidadCancelBtn, { flex: 1 }]}
                      onPress={() => setCierreJornadaModalVisible(false)}
                    >
                      <Text style={styles.modalCalidadCancelText}>Volver</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.modalCalidadSaveBtn, { flex: 1.6, backgroundColor: '#16a34a' }]}
                      disabled={isSyncing}
                      onPress={async () => {
                        setIsSyncing(true);
                        try {
                          await autoRecoverPendingSync();
                          await syncData(true);
                          await loadEntregasDelDia(diaSeleccionado?.fechaIso);
                          setJornadaCerradaHoy(true);
                          setCierreJornadaModalVisible(false);
                          Alert.alert(
                            '✅ Jornada Cerrada y Sincronizada',
                            `Se verificó el cierre de la jornada (${diaMetrics.volRepartido.toLocaleString('es-PE')} L • ${diaMetrics.familias} familias atendidas en ${viajeEfectivo} viaje(s)).`
                          );
                        } catch (_) {
                          setJornadaCerradaHoy(true);
                          setCierreJornadaModalVisible(false);
                        } finally {
                          setIsSyncing(false);
                        }
                      }}
                    >
                      {isSyncing ? (
                        <ActivityIndicator size="small" color="#ffffff" />
                      ) : (
                        <>
                          <Ionicons name="checkmark-done-circle-outline" size={18} color="#ffffff" />
                          <Text style={styles.modalCalidadSaveText}>Confirmar Cierre</Text>
                        </>
                      )}
                    </TouchableOpacity>
                  </View>
                </View>
              );
            })()}
          </View>
        </View>
      </Modal>

      {/* MODAL DE ACTUALIZACIÓN DIRECTA EN 1 CLIC (EAS OTA) */}
      <AppUpdateModal
        visible={updateModalVisible}
        onClose={() => setUpdateModalVisible(false)}
      />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flexGrow: 1,
    padding: 16,
    backgroundColor: '#f1f5f9', // Canvas claro y suave
  },

  // 1. MODERN CURVED HEADER (INSPIRADO EN LA REFERENCIA)
  headerModernCurve: {
    backgroundColor: '#0284c7',
    paddingTop: 16,
    paddingBottom: 22,
    paddingHorizontal: 16,
    borderRadius: 28,
    marginBottom: 14,
    shadowColor: '#0284c7',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.28,
    shadowRadius: 12,
    elevation: 4,
  },
  headerTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  headerBrand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    marginRight: 8,
  },
  avatarCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.22)',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.45)',
  },
  welcomeText: {
    fontSize: 16.5,
    fontWeight: '900',
    color: '#ffffff',
    letterSpacing: 0.2,
  },
  roleSubtext: {
    fontSize: 11,
    color: '#bae6fd',
    fontWeight: '700',
    marginTop: 2,
  },
  headerActions: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  headerActionsBar: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.2)',
  },
  updateBtnPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: '#ffffff',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 18,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 2,
    borderWidth: 1,
    borderColor: '#a7f3d0',
  },
  updateBtnPillText: {
    color: '#059669',
    fontSize: 12,
    fontWeight: '800',
  },
  syncBtnPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: '#ffffff',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 18,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 2,
  },
  syncBtnPillText: {
    color: '#0284c7',
    fontSize: 12,
    fontWeight: '800',
  },
  logoutBtnPill: {
    backgroundColor: 'rgba(255,255,255,0.2)',
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.3)',
  },
  logoutBtnPillText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '900',
  },

  // 2. SEGMENTED PILL BAR FLOTANTE
  topTabsBarPill: {
    flexDirection: 'row',
    backgroundColor: '#ffffff',
    borderRadius: 24,
    padding: 4,
    marginBottom: 16,
    shadowColor: '#0284c7',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 10,
    elevation: 3,
    borderWidth: 1.5,
    borderColor: '#e2e8f0',
  },
  topTabBtnPill: {
    flex: 1,
    paddingVertical: 9,
    paddingHorizontal: 2,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 20,
  },
  topTabBtnPillActive: {
    backgroundColor: '#0284c7',
    shadowColor: '#0284c7',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.3,
    shadowRadius: 6,
    elevation: 3,
  },
  topTabText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#64748b',
    textAlign: 'center',
  },
  topTabTextActive: {
    color: '#ffffff',
    fontWeight: '900',
  },
  activeDotIndicator: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#ffffff',
    marginTop: 3,
  },

  // ESTILOS DE PAGINACIÓN DE BENEFICIARIOS
  paginationCard: {
    backgroundColor: '#ffffff',
    borderRadius: 20,
    padding: 14,
    marginTop: 10,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 6,
    elevation: 2,
  },
  paginationInfoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  paginationInfoText: {
    fontSize: 11.5,
    color: '#64748b',
    fontWeight: '600',
  },
  pageBadgePill: {
    backgroundColor: '#e0f2fe',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
  },
  pageBadgePillText: {
    fontSize: 11,
    color: '#0369a1',
    fontWeight: '800',
  },
  paginationBtnsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  pageNavBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f1f5f9',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  pageNavBtnDisabled: {
    backgroundColor: '#f8fafc',
    borderColor: '#e2e8f0',
  },
  pageNavBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0284c7',
  },
  pageNavBtnTextDisabled: {
    color: '#94a3b8',
  },
  pageNumbersScroll: {
    flexDirection: 'row',
    gap: 6,
    alignItems: 'center',
    paddingHorizontal: 4,
  },
  pageNumberChip: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    justifyContent: 'center',
    alignItems: 'center',
  },
  pageNumberChipActive: {
    backgroundColor: '#0284c7',
    borderColor: '#0284c7',
  },
  pageNumberChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475569',
  },
  pageNumberChipTextActive: {
    color: '#ffffff',
    fontWeight: '800',
  },

  // PROGRAMACION VIEW STYLES
  progViewContainer: {
    width: '100%',
    gap: 14,
  },
  progHeaderCard: {
    backgroundColor: '#ffffff',
    padding: 16,
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: '#e2e8f0',
    shadowColor: '#0284c7',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },
  progActiveBadge: {
    backgroundColor: '#dcfce7',
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#bbf7d0',
  },
  progTitle: {
    fontSize: 16.5,
    fontWeight: '900',
    color: '#0f172a',
    marginTop: 8,
  },
  progSubtitle: {
    fontSize: 11.5,
    color: '#64748b',
    marginTop: 3,
    lineHeight: 16,
  },
  progChip: {
    backgroundColor: '#ffffff',
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: '#cbd5e1',
    marginRight: 8,
  },
  progChipActive: {
    backgroundColor: '#e0f2fe',
    borderColor: '#0284c7',
  },
  progChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475569',
  },
  progChipTextActive: {
    color: '#0369a1',
    fontWeight: '800',
  },

  // 3. CISTERNA DETAIL CARD (ESTILO FLEET CARD / CREDIT CARD)
  cisternaDetailCard: {
    backgroundColor: '#ffffff',
    padding: 18,
    borderRadius: 26,
    borderWidth: 1.5,
    borderColor: '#bae6fd',
    shadowColor: '#0284c7',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.1,
    shadowRadius: 14,
    elevation: 4,
  },
  cisternaIconCircle: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: '#e0f2fe',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: '#7dd3fc',
  },
  cisternaPlacaTitle: {
    fontSize: 17,
    fontWeight: '900',
    color: '#0369a1',
    letterSpacing: 0.4,
  },
  cisternaMarcaText: {
    fontSize: 12.5,
    color: '#64748b',
    fontWeight: '600',
    marginTop: 2,
  },
  operativoPill: {
    backgroundColor: '#dcfce7',
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#86efac',
    flexShrink: 0,
    alignSelf: 'center',
  },
  operativoText: {
    fontSize: 10,
    fontWeight: '900',
    color: '#15803d',
    letterSpacing: 0.2,
  },
  volumenBox: {
    marginTop: 14,
    backgroundColor: '#f8fafc',
    padding: 12,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: '#e2e8f0',
  },
  volumenLabel: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#64748b',
  },
  volumenValue: {
    fontSize: 13,
    fontWeight: '900',
    color: '#0284c7',
  },
  volumenProgressBarBg: {
    height: 10,
    backgroundColor: '#e2e8f0',
    borderRadius: 6,
    marginVertical: 10,
    overflow: 'hidden',
  },
  volumenProgressBarFill: {
    height: '100%',
    backgroundColor: '#0284c7',
    borderRadius: 6,
  },
  volumenHint: {
    fontSize: 10.5,
    color: '#64748b',
    lineHeight: 15,
  },

  // 4. CUADRILLA CARD (LIKE CATEGORY BOXES)
  cuadrillaCard: {
    backgroundColor: '#ffffff',
    padding: 18,
    borderRadius: 26,
    borderWidth: 1.5,
    borderColor: '#e2e8f0',
    shadowColor: '#0284c7',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 10,
    elevation: 3,
  },
  cuadrillaRow: {
    flexDirection: 'row',
    gap: 12,
  },
  cuadrillaMemberBox: {
    flex: 1,
    padding: 14,
    borderRadius: 22,
    borderWidth: 1.5,
    borderColor: '#e2e8f0',
    backgroundColor: '#f8fafc',
  },
  cuadrillaRoleLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: '#0284c7',
    letterSpacing: 0.3,
  },
  cuadrillaMemberName: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#0f172a',
    marginTop: 5,
  },
  cuadrillaMemberContact: {
    fontSize: 11,
    color: '#64748b',
    fontWeight: '700',
    marginTop: 3,
  },

  // SIN PROGRAMACION CARD
  noProgCard: {
    backgroundColor: '#ffffff',
    padding: 26,
    borderRadius: 26,
    borderWidth: 1.5,
    borderColor: '#e2e8f0',
    alignItems: 'center',
    marginTop: 12,
    gap: 10,
  },
  noProgTitle: {
    fontSize: 17,
    fontWeight: '900',
    color: '#0f172a',
    marginTop: 6,
  },
  noProgSubtitle: {
    fontSize: 13,
    color: '#64748b',
    textAlign: 'center',
    lineHeight: 19,
    marginBottom: 10,
  },
  refreshBtnInline: {
    backgroundColor: '#e0f2fe',
    borderWidth: 1.5,
    borderColor: '#bae6fd',
    paddingVertical: 12,
    paddingHorizontal: 22,
    borderRadius: 20,
  },
  refreshBtnInlineText: {
    color: '#0284c7',
    fontSize: 13,
    fontWeight: '800',
  },

  // 5. SECTORES CARD
  sectoresCard: {
    backgroundColor: '#ffffff',
    padding: 18,
    borderRadius: 26,
    borderWidth: 1.5,
    borderColor: '#e2e8f0',
    shadowColor: '#0284c7',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 10,
    elevation: 3,
  },
  sectoresCardTitle: {
    fontSize: 15,
    fontWeight: '900',
    color: '#0f172a',
  },
  sectoresPillsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 14,
  },
  sectorItemBadge: {
    backgroundColor: '#e0f2fe',
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: '#bae6fd',
    flexDirection: 'row',
    alignItems: 'center',
  },
  sectorItemBadgeText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#0369a1',
  },
  sectoresMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  metaItem: {
    flex: 1,
  },
  metaLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: '#64748b',
  },
  metaValue: {
    fontSize: 13,
    fontWeight: '900',
    color: '#0f172a',
    marginTop: 3,
  },

  // 6. TDR CALIDAD CARD
  tdrCalidadCard: {
    backgroundColor: '#ffffff',
    padding: 18,
    borderRadius: 26,
    borderWidth: 1.5,
    borderColor: '#e2e8f0',
    shadowColor: '#0284c7',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 10,
    elevation: 3,
  },
  tdrCardTitle: {
    fontSize: 14,
    fontWeight: '900',
    color: '#0f172a',
  },
  btnMedirMini: {
    backgroundColor: '#e0f2fe',
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: '#bae6fd',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 0,
  },
  btnMedirMiniText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#0284c7',
  },
  tdrStepsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  tdrStepBox: {
    flex: 1,
    padding: 12,
    borderRadius: 18,
    borderWidth: 1.5,
  },

  // AVANCE CARD
  avanceCard: {
    backgroundColor: '#ffffff',
    padding: 16,
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: '#e2e8f0',
  },
  avanceLabel: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#64748b',
  },
  avanceValue: {
    fontSize: 13.5,
    fontWeight: '900',
    color: '#0f172a',
    marginTop: 3,
  },
  avanceHeaderContainer: {
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
    marginBottom: 8,
  },
  avanceFechaTitle: {
    fontSize: 13.5,
    fontWeight: '900',
    color: '#0f172a',
  },
  avanceSubHeader: {
    fontSize: 10.5,
    color: '#64748b',
    fontWeight: '600',
    flex: 1,
    marginRight: 6,
  },
  avanceBadgeJornada: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
  },
  avanceBadgeJornadaHoy: {
    backgroundColor: '#dcfce7',
    borderWidth: 1,
    borderColor: '#86efac',
  },
  avanceBadgeJornadaDiferido: {
    backgroundColor: '#fef3c7',
    borderWidth: 1,
    borderColor: '#fde68a',
  },
  avanceBadgeJornadaText: {
    fontSize: 10,
    fontWeight: '900',
  },
  avanceBadgeJornadaTextHoy: {
    color: '#15803d',
  },
  avanceBadgeJornadaTextDiferido: {
    color: '#b45309',
  },
  btnCambiarDiaInline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#f0f9ff',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#bae6fd',
  },
  btnCambiarDiaInlineText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#0284c7',
  },
  // COMPARATIVA META VS DESPACHADO
  comparativaContainer: {
    flexDirection: 'row',
    backgroundColor: '#f8fafc',
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginTop: 8,
    marginBottom: 6,
  },
  comparativaCol: {
    flex: 1,
  },
  comparativaDivider: {
    width: 1,
    backgroundColor: '#e2e8f0',
    marginHorizontal: 8,
  },
  comparativaColLabel: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#64748b',
    letterSpacing: 0.3,
  },
  comparativaColValue: {
    fontSize: 16,
    fontWeight: '900',
    color: '#0f172a',
    marginVertical: 2,
  },
  comparativaColSub: {
    fontSize: 10,
    color: '#64748b',
    fontWeight: '600',
    marginTop: 1,
  },
  // BARRA PROGRESO CISTERNA
  progressBarWrapper: {
    backgroundColor: '#f8fafc',
    padding: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginBottom: 6,
  },
  progressBarLabel: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#334155',
  },
  progressBarPercent: {
    fontSize: 11,
    fontWeight: '900',
    color: '#0284c7',
  },
  progressBarTrack: {
    height: 8,
    backgroundColor: '#e2e8f0',
    borderRadius: 4,
    overflow: 'hidden',
    marginVertical: 4,
  },
  progressBarFill: {
    height: '100%',
    backgroundColor: '#0284c7',
    borderRadius: 4,
  },
  progressBarSub: {
    fontSize: 9.5,
    color: '#64748b',
    fontWeight: '600',
  },
  // BOTÓN VER DETALLE ENTREGAS REALIZADAS
  btnVerDetalleEntregas: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#f0f9ff',
    borderRadius: 16,
    padding: 12,
    borderWidth: 1.5,
    borderColor: '#bae6fd',
    marginTop: 8,
  },
  iconBoxDetalleEntregas: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#e0f2fe',
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnVerDetalleEntregasText: {
    fontSize: 12,
    fontWeight: '900',
    color: '#0369a1',
  },
  btnVerDetalleEntregasSub: {
    fontSize: 10,
    color: '#0284c7',
    fontWeight: '600',
    marginTop: 1,
  },
  // MODAL ENTREGAS REALIZADAS DEL DÍA
  entregasDiaModalContent: {
    width: '92%',
    maxWidth: 500,
    backgroundColor: '#ffffff',
    borderRadius: 24,
    padding: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.15,
    shadowRadius: 14,
    elevation: 8,
  },
  entregasKpiRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginVertical: 10,
  },
  entregaKpiChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#f0f9ff',
    borderWidth: 1,
    borderColor: '#bae6fd',
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 12,
  },
  entregaKpiChipText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#0369a1',
  },
  modalFilterSearchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#f8fafc',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    paddingHorizontal: 10,
    paddingVertical: 7,
    marginBottom: 8,
  },
  modalFilterSearchInput: {
    flex: 1,
    fontSize: 11.5,
    color: '#0f172a',
    padding: 0,
  },
  entregasEmptyBox: {
    paddingVertical: 32,
    alignItems: 'center',
    gap: 6,
  },
  entregasEmptyTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#334155',
    textAlign: 'center',
  },
  entregasEmptySub: {
    fontSize: 11,
    color: '#94a3b8',
    textAlign: 'center',
    paddingHorizontal: 16,
  },
  entregaDiaCard: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    padding: 10,
    gap: 4,
  },
  entregaDiaNombre: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#0f172a',
    flexShrink: 1,
  },
  entregaDiaMeta: {
    fontSize: 10.5,
    color: '#64748b',
    marginTop: 2,
  },
  entregaDiaLitrosBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#e0f2fe',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#bae6fd',
  },
  entregaDiaLitrosText: {
    fontSize: 12,
    fontWeight: '900',
    color: '#0284c7',
  },
  entregaDiaFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
    paddingTop: 4,
    borderTopWidth: 1,
    borderTopColor: '#f8fafc',
  },
  entregaDiaHoraText: {
    fontSize: 10,
    color: '#64748b',
    fontWeight: '600',
  },
  btnMiniVerFoto: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#f0f9ff',
    borderWidth: 1,
    borderColor: '#bae6fd',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  btnMiniVerFotoText: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#0284c7',
  },
  tagTipoEntrega: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  tagTipoDeposito: {
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#bfdbfe',
  },
  tagTipoIndividual: {
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  tagTipoEntregaText: {
    fontSize: 9,
    fontWeight: '800',
  },
  tagTipoDepositoText: {
    color: '#1d4ed8',
  },
  tagTipoIndividualText: {
    color: '#475569',
  },
  tagSyncBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  tagSyncBadgeOk: {
    backgroundColor: '#dcfce7',
    borderWidth: 1,
    borderColor: '#bbf7d0',
  },
  tagSyncBadgePend: {
    backgroundColor: '#fef3c7',
    borderWidth: 1,
    borderColor: '#fde68a',
  },
  tagSyncBadgeText: {
    fontSize: 9,
    fontWeight: '800',
  },
  tagSyncBadgeTextOk: {
    color: '#15803d',
  },
  tagSyncBadgeTextPend: {
    color: '#b45309',
  },
  entregaDiaObs: {
    fontSize: 9.5,
    color: '#64748b',
    backgroundColor: '#f8fafc',
    padding: 4,
    borderRadius: 6,
    marginTop: 2,
  },

  // BOTÓN INICIAR REPARTO (PILL SHAPED)
  btnIniciarReparto: {
    backgroundColor: '#0284c7',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 15,
    paddingHorizontal: 18,
    borderRadius: 28,
    marginTop: 6,
    shadowColor: '#0284c7',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35,
    shadowRadius: 12,
    elevation: 5,
  },
  btnIniciarRepartoText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '900',
    letterSpacing: 0.3,
  },

  // 4 MÉTRICAS OPERATIVAS CLAVE (VOL. REPARTIDO, PROMEDIO, POBLACIÓN, MONTO)
  metricsQuadGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 10,
    marginBottom: 4,
  },
  metricQuadCard: {
    flex: 1,
    minWidth: '45%',
    padding: 10,
    borderRadius: 14,
    borderWidth: 1,
  },
  metricQuadTag: {
    fontSize: 9.5,
    fontWeight: '800',
    marginBottom: 4,
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  metricQuadValue: {
    fontSize: 15,
    fontWeight: '900',
    marginBottom: 2,
  },
  metricQuadSub: {
    fontSize: 9.5,
    color: '#64748b',
    fontWeight: '600',
  },
  metricsSummaryContainer: {
    backgroundColor: '#ffffff',
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: '#e0f2fe',
    padding: 12,
    marginBottom: 14,
    shadowColor: '#0284c7',
    shadowOpacity: 0.06,
    shadowOffset: { width: 0, height: 3 },
    shadowRadius: 8,
    elevation: 2,
  },
  metricsSummaryHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
    paddingBottom: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  metricsSummaryTitle: {
    fontSize: 11,
    fontWeight: '900',
    color: '#0369a1',
    letterSpacing: 0.5,
  },
  metricsSummaryBadge: {
    fontSize: 10,
    fontWeight: '800',
    color: '#0284c7',
    backgroundColor: '#e0f2fe',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
  },

  // GPS RADAR BANNER
  gpsBanner: {
    backgroundColor: '#ffffff',
    borderWidth: 1.5,
    borderColor: '#bae6fd',
    borderRadius: 22,
    paddingVertical: 10,
    paddingHorizontal: 14,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
    shadowColor: '#0284c7',
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 2,
  },
  gpsPulseDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#10b981',
  },
  gpsText: {
    fontSize: 12,
    color: '#334155',
  },
  gpsRefreshBtn: {
    padding: 4,
  },
  gpsRefreshText: {
    fontSize: 14,
  },

  // FLOTA & LOGISTICS CARD
  flotaCard: {
    backgroundColor: '#ffffff',
    padding: 16,
    borderRadius: 26,
    borderWidth: 1.5,
    borderColor: '#bae6fd',
    marginBottom: 14,
    shadowColor: '#0284c7',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 10,
    elevation: 3,
  },
  flotaCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  flotaCardIcon: {
    fontSize: 16,
  },
  flotaCardTitle: {
    fontSize: 12,
    fontWeight: '900',
    color: '#0369a1',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  flotaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  flotaLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: '#64748b',
    marginBottom: 6,
  },
  selectorContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  chipBtn: {
    backgroundColor: '#f0f9ff',
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: '#bae6fd',
  },
  chipBtnActive: {
    backgroundColor: '#0284c7',
    borderColor: '#0284c7',
    shadowColor: '#0284c7',
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 2,
  },
  chipText: {
    fontSize: 11,
    color: '#0369a1',
    fontWeight: '700',
  },
  chipTextActive: {
    color: '#ffffff',
    fontWeight: '900',
  },
  logisticsStrip: {
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#e0f2fe',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  tripBadge: {
    backgroundColor: '#ecfdf5',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: '#a7f3d0',
    flexDirection: 'row',
    alignItems: 'center',
  },
  tripBadgeText: {
    fontSize: 10.5,
    color: '#059669',
    fontWeight: '800',
  },

  // CALIDAD SANITARIA CARD
  calidadCard: {
    backgroundColor: '#ffffff',
    padding: 16,
    borderRadius: 26,
    borderWidth: 1.5,
    borderColor: '#bae6fd',
    marginBottom: 14,
    shadowColor: '#0284c7',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 10,
    elevation: 3,
  },
  calidadCardTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  calidadCardTitle: {
    fontSize: 12,
    fontWeight: '900',
    color: '#0369a1',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  calidadStatusPillOk: {
    backgroundColor: '#dcfce7',
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#86efac',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    flexShrink: 0,
  },
  calidadStatusTextOk: {
    fontSize: 10,
    fontWeight: '900',
    color: '#15803d',
  },
  calidadStatusPillWarn: {
    backgroundColor: '#fee2e2',
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#fca5a5',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    flexShrink: 0,
  },
  calidadStatusTextWarn: {
    fontSize: 10,
    fontWeight: '900',
    color: '#b91c1c',
  },
  calidadParamsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  calidadMetricBox: {
    flex: 1,
    backgroundColor: '#f8fafc',
    borderRadius: 16,
    paddingVertical: 7,
    paddingHorizontal: 8,
    borderWidth: 1.5,
    borderColor: '#e2e8f0',
    alignItems: 'center',
  },
  calidadMetricLabel: {
    fontSize: 9,
    fontWeight: '800',
    color: '#64748b',
    textTransform: 'uppercase',
  },
  calidadMetricValue: {
    fontSize: 13,
    fontWeight: '900',
    color: '#0284c7',
    marginTop: 2,
  },
  calidadActionBtn: {
    backgroundColor: '#0284c7',
    borderRadius: 18,
    paddingVertical: 8,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    flexShrink: 0,
    shadowColor: '#0284c7',
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 2,
  },
  calidadActionBtnText: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '800',
  },

  // 7. SECCIÓN IDENTIFICACIÓN (QR & DNI) - CARD FLOTANTE CON BORDES REDONDEADOS
  identificacionCard: {
    backgroundColor: '#ffffff',
    padding: 18,
    borderRadius: 28,
    borderWidth: 1.5,
    borderColor: '#bae6fd',
    marginBottom: 16,
    shadowColor: '#0284c7',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.12,
    shadowRadius: 14,
    elevation: 4,
  },
  scanPrimaryBtn: {
    backgroundColor: '#0284c7',
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 26,
    gap: 12,
    shadowColor: '#0284c7',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 4,
  },
  scanIconBox: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: 'rgba(255,255,255,0.22)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  scanPrimaryTitle: {
    color: '#ffffff',
    fontSize: 14.5,
    fontWeight: '900',
    letterSpacing: 0.3,
  },
  scanPrimarySubtitle: {
    color: '#e0f2fe',
    fontSize: 11,
    fontWeight: '600',
    marginTop: 2,
  },
  orDivider: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 14,
    gap: 8,
  },
  orLine: {
    flex: 1,
    height: 1,
    backgroundColor: '#e2e8f0',
  },
  orText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#94a3b8',
    letterSpacing: 0.6,
  },
  searchManualRow: {
    flexDirection: 'row',
    gap: 10,
  },
  searchInputWrapper: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f8fafc',
    borderWidth: 1.5,
    borderColor: '#cbd5e1',
    borderRadius: 22,
    paddingHorizontal: 14,
    height: 50,
  },
  input: {
    flex: 1,
    fontSize: 16,
    color: '#0f172a',
    fontWeight: '800',
    letterSpacing: 1.2,
  },
  searchBtn: {
    backgroundColor: '#0d9488',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
    borderRadius: 22,
    height: 50,
    shadowColor: '#0d9488',
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 2,
  },
  btnText: {
    color: '#ffffff',
    fontWeight: '800',
    fontSize: 13,
  },
  btnTextBlack: {
    color: '#334155',
    fontWeight: '700',
    fontSize: 12.5,
  },

  // 8. BENEFICIARY CARD (LIKE PRODUCT / DETAIL CARD)
  card: {
    backgroundColor: '#ffffff',
    padding: 18,
    borderRadius: 28,
    borderWidth: 1.5,
    borderColor: '#bae6fd',
    shadowColor: '#0284c7',
    shadowOpacity: 0.1,
    shadowRadius: 14,
    elevation: 4,
    marginBottom: 20,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  cardBadges: {
    flexDirection: 'row',
    gap: 8,
    flexWrap: 'wrap',
    flex: 1,
    marginRight: 8,
  },
  badgeSector: {
    backgroundColor: '#e0f2fe',
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: '#bae6fd',
  },
  badgeSectorText: {
    color: '#0284c7',
    fontSize: 11,
    fontWeight: '800',
  },
  badgeVale: {
    backgroundColor: '#ecfdf5',
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: '#a7f3d0',
  },
  badgeValeText: {
    color: '#059669',
    fontSize: 11,
    fontWeight: '800',
  },
  closeCardBtn: {
    backgroundColor: '#fee2e2',
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#fca5a5',
  },
  closeCardBtnText: {
    color: '#dc2626',
    fontWeight: '900',
    fontSize: 14,
  },
  cardTitle: {
    fontSize: 17.5,
    fontWeight: '900',
    color: '#0f172a',
    marginBottom: 10,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 6,
    flexWrap: 'nowrap',
  },
  infoLabel: {
    fontWeight: '700',
    color: '#64748b',
    flex: 0.38,
    fontSize: 12.5,
  },
  infoValue: {
    flex: 0.62,
    fontWeight: '700',
    color: '#0f172a',
    fontSize: 12.5,
    flexWrap: 'wrap',
  },

  // WATER CALC BOX
  waterCalcBox: {
    backgroundColor: '#f0f9ff',
    borderWidth: 1.5,
    borderColor: '#bae6fd',
    padding: 14,
    borderRadius: 22,
    marginVertical: 14,
  },
  waterCalcTitle: {
    fontSize: 11.5,
    color: '#0369a1',
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  dotacionPill: {
    fontSize: 10.5,
    color: '#0284c7',
    fontWeight: '800',
    backgroundColor: '#e0f2fe',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
  },
  waterCalcSub: {
    fontSize: 12,
    color: '#0284c7',
    marginTop: 4,
    marginBottom: 10,
  },
  litersInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  litersInputLabel: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0f172a',
  },
  litersInputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    borderWidth: 1.5,
    borderColor: '#0284c7',
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  litersInput: {
    fontSize: 17,
    fontWeight: '900',
    color: '#0284c7',
    minWidth: 55,
    textAlign: 'center',
  },
  litersSuffix: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#64748b',
    marginLeft: 4,
  },
  partialNote: {
    fontSize: 11,
    color: '#64748b',
    fontStyle: 'italic',
    marginTop: 6,
  },

  // PHOTO & SIGNATURE SECTIONS
  photoSection: {
    marginVertical: 8,
    padding: 12,
    backgroundColor: '#f8fafc',
    borderRadius: 22,
    borderWidth: 1.5,
    borderColor: '#e2e8f0',
  },
  sigSection: {
    marginVertical: 8,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  label: {
    fontSize: 13,
    fontWeight: '800',
    color: '#0f172a',
  },
  statusPillOk: {
    backgroundColor: '#ecfdf5',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#a7f3d0',
  },
  statusPillOkText: {
    color: '#059669',
    fontSize: 11,
    fontWeight: '800',
  },
  statusPillPending: {
    backgroundColor: '#fffbeb',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#fde68a',
  },
  statusPillPendingText: {
    color: '#d97706',
    fontSize: 11,
    fontWeight: '800',
  },
  takePhotoBtn: {
    backgroundColor: '#0284c7',
    padding: 13,
    borderRadius: 20,
    alignItems: 'center',
    marginTop: 4,
    shadowColor: '#0284c7',
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 3,
  },
  takePhotoBtnText: {
    color: '#fff',
    fontWeight: '800',
    fontSize: 13.5,
  },
  photoPreviewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
  },
  photoThumbnail: {
    width: 68,
    height: 68,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: '#cbd5e1',
  },
  photoSavedText: {
    fontSize: 12,
    color: '#059669',
    fontWeight: '800',
  },
  retakeBtn: {
    marginTop: 5,
    backgroundColor: '#f1f5f9',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 14,
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  retakeBtnText: {
    fontSize: 11,
    color: '#334155',
    fontWeight: '700',
  },
  signatureContainer: {
    height: 175,
    borderColor: '#bae6fd',
    borderWidth: 1.5,
    borderRadius: 22,
    overflow: 'hidden',
    backgroundColor: '#fff',
    marginBottom: 8,
  },
  sigButtonsRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginBottom: 10,
  },
  clearSigBtn: {
    backgroundColor: '#f1f5f9',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  clearSigBtnText: {
    color: '#475569',
    fontSize: 12,
    fontWeight: '700',
  },
  removeSigBtn: {
    backgroundColor: '#fff1f2',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#fecdd3',
  },
  removeSigBtnText: {
    color: '#e11d48',
    fontSize: 12,
    fontWeight: '700',
  },
  addSignatureBtn: {
    backgroundColor: '#f8fafc',
    borderWidth: 1.5,
    borderColor: '#cbd5e1',
    borderStyle: 'dashed',
    borderRadius: 20,
    paddingVertical: 18,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  addSignatureBtnText: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#0284c7',
  },
  addSignatureBtnSubtext: {
    fontSize: 11,
    color: '#64748b',
    marginTop: 4,
    textAlign: 'center',
  },

  // 9. FINAL SAVE BUTTON (LIKE "PAY NOW" PILL BUTTON IN REFERENCE IMAGE)
  saveBtn: {
    backgroundColor: '#0284c7',
    paddingVertical: 16,
    borderRadius: 28,
    alignItems: 'center',
    shadowColor: '#0284c7',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35,
    shadowRadius: 12,
    elevation: 5,
    marginTop: 10,
  },
  saveBtnText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '900',
    letterSpacing: 0.4,
  },

  // MODAL
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.7)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    backgroundColor: '#fff',
    borderRadius: 28,
    padding: 20,
    width: '100%',
    maxWidth: 360,
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: '#e2e8f0',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.2,
    shadowRadius: 12,
    elevation: 6,
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '900',
    color: '#0f172a',
    marginBottom: 12,
  },
  modalCardEvidence: {
    backgroundColor: '#ffffff',
    borderRadius: 26,
    padding: 18,
    width: '100%',
    maxWidth: 390,
    borderWidth: 1.5,
    borderColor: '#e0f2fe',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.25,
    shadowRadius: 16,
    elevation: 8,
  },
  modalEvidenceHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  modalSubtitleCian: {
    fontSize: 11,
    color: '#0284c7',
    fontWeight: '700',
    marginTop: 2,
  },
  liveGpsPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#ecfdf5',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#a7f3d0',
  },
  liveGpsDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#10b981',
  },
  liveGpsPillText: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#047857',
    letterSpacing: 0.4,
  },
  evidencePhotoWrapper: {
    width: '100%',
    height: 310,
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: '#0f172a',
    position: 'relative',
    marginBottom: 14,
    borderWidth: 1.5,
    borderColor: '#0284c7',
  },
  evidencePhotoImage: {
    width: '100%',
    height: '100%',
  },
  evidenceWatermarkBanner: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: 'rgba(15, 23, 42, 0.90)',
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderTopWidth: 2,
    borderTopColor: '#0284c7',
  },
  watermarkLineOrg: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 3,
  },
  watermarkOrgTitle: {
    fontSize: 11,
    fontWeight: '900',
    color: '#38bdf8',
    letterSpacing: 0.2,
  },
  watermarkUnitBadge: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#f8fafc',
    backgroundColor: '#0369a1',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 6,
  },
  watermarkLineTextWhite: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#ffffff',
    lineHeight: 14,
  },
  watermarkLineTextGray: {
    fontSize: 10,
    fontWeight: '600',
    color: '#cbd5e1',
    lineHeight: 13,
  },
  watermarkGpsRow: {
    marginTop: 2,
    marginBottom: 2,
  },
  watermarkGpsGreen: {
    fontSize: 10,
    fontWeight: '800',
    color: '#4ade80',
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
  },
  watermarkFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
    paddingTop: 3,
    borderTopWidth: 0.5,
    borderTopColor: 'rgba(255,255,255,0.15)',
  },
  watermarkFooterTime: {
    fontSize: 9.5,
    fontWeight: '600',
    color: '#94a3b8',
  },
  watermarkStatusTag: {
    fontSize: 8.5,
    fontWeight: '900',
    color: '#38bdf8',
    letterSpacing: 0.5,
  },
  modalBtnRow: {
    flexDirection: 'row',
    gap: 10,
    width: '100%',
  },
  modalRetakeBtn: {
    flex: 1,
    backgroundColor: '#f1f5f9',
    paddingVertical: 12,
    borderRadius: 18,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  modalConfirmBtn: {
    flex: 1.3,
    backgroundColor: '#0284c7',
    paddingVertical: 12,
    borderRadius: 18,
    alignItems: 'center',
    shadowColor: '#0284c7',
    shadowOpacity: 0.3,
    shadowRadius: 6,
    elevation: 3,
  },
  photoThumbContainer: {
    position: 'relative',
  },
  thumbGpsBadge: {
    position: 'absolute',
    bottom: -3,
    right: -3,
    backgroundColor: '#059669',
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#ffffff',
  },
  viewPhotoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#f0f9ff',
    paddingVertical: 5,
    paddingHorizontal: 9,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#bae6fd',
  },
  viewPhotoBtnText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#0284c7',
  },

  // MODERN WATER QUALITY MODAL (INSPIRADO EN LA REFERENCIA)
  modalCardCalidad: {
    backgroundColor: '#ffffff',
    borderRadius: 28,
    padding: 20,
    width: '100%',
    maxWidth: 370,
    borderWidth: 1.5,
    borderColor: '#e0f2fe',
    shadowColor: '#0284c7',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.25,
    shadowRadius: 20,
    elevation: 8,
  },
  modalCalidadHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  modalFlaskCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#e0f2fe',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#bae6fd',
  },
  modalCalidadTitle: {
    fontSize: 16.5,
    fontWeight: '900',
    color: '#0f172a',
  },
  modalCalidadSubtitle: {
    fontSize: 11,
    color: '#64748b',
    fontWeight: '600',
    marginTop: 1,
  },
  modalCloseCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalSectionLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: '#64748b',
    marginBottom: 8,
    letterSpacing: 0.3,
  },
  etapaOptionsContainer: {
    gap: 7,
    marginBottom: 12,
  },
  etapaRowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: '#e2e8f0',
    backgroundColor: '#f8fafc',
    gap: 10,
  },
  etapaRowCardActive: {
    borderColor: '#0284c7',
    backgroundColor: '#f0f9ff',
  },
  etapaRowIconBox: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#e0f2fe',
    alignItems: 'center',
    justifyContent: 'center',
  },
  etapaRowIconBoxActive: {
    backgroundColor: '#0284c7',
  },
  etapaRowName: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#334155',
  },
  etapaRowNameActive: {
    color: '#0369a1',
    fontWeight: '900',
  },
  etapaRowDesc: {
    fontSize: 10.5,
    color: '#64748b',
    marginTop: 1,
  },
  paramInputsRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 6,
  },
  paramInputCol: {
    flex: 1,
  },
  paramInputLabel: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#64748b',
    marginBottom: 4,
    letterSpacing: 0.2,
  },
  paramInputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f8fafc',
    borderWidth: 1.5,
    borderColor: '#cbd5e1',
    borderRadius: 16,
    paddingHorizontal: 12,
    height: 44,
  },
  paramInputText: {
    flex: 1,
    fontSize: 14,
    fontWeight: '800',
    color: '#0f172a',
  },
  paramInputUnit: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#0284c7',
    marginLeft: 4,
  },
  paramInputHint: {
    fontSize: 9.5,
    color: '#64748b',
    marginTop: 2.5,
    fontWeight: '600',
  },
  modalCalidadBtnRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 16,
  },
  modalCalidadCancelBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  modalCalidadCancelText: {
    color: '#475569',
    fontSize: 13,
    fontWeight: '800',
  },
  modalCalidadSaveBtn: {
    flex: 1.5,
    paddingVertical: 12,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 6,
    backgroundColor: '#0284c7',
    shadowColor: '#0284c7',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 4,
  },
  modalCalidadSaveText: {
    color: '#ffffff',
    fontSize: 13.5,
    fontWeight: '900',
    letterSpacing: 0.3,
  },

  // SCANNER FULLSCREEN
  scannerContainer: {
    flex: 1,
    backgroundColor: '#000',
  },
  scannerOverlay: {
    position: 'absolute', top: 0, left: 0, bottom: 0, right: 0,
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 50,
    paddingHorizontal: 20,
  },
  scannerHeader: {
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.6)',
    paddingVertical: 10,
    paddingHorizontal: 20,
    borderRadius: 22,
  },
  scannerTitle: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '900',
  },
  scannerSubtitle: {
    color: '#cbd5e1',
    fontSize: 12,
    marginTop: 4,
  },
  targetFrame: {
    width: 250,
    height: 250,
    position: 'relative',
    justifyContent: 'center',
    alignItems: 'center',
  },
  corner: {
    position: 'absolute',
    width: 30,
    height: 30,
    borderColor: '#10b981',
  },
  cornerTL: { top: 0, left: 0, borderTopWidth: 4, borderLeftWidth: 4, borderTopLeftRadius: 10 },
  cornerTR: { top: 0, right: 0, borderTopWidth: 4, borderRightWidth: 4, borderTopRightRadius: 10 },
  cornerBL: { bottom: 0, left: 0, borderBottomWidth: 4, borderLeftWidth: 4, borderBottomLeftRadius: 10 },
  cornerBR: { bottom: 0, right: 0, borderBottomWidth: 4, borderRightWidth: 4, borderBottomRightRadius: 10 },
  laserLine: {
    width: '90%',
    height: 2,
    backgroundColor: '#ef4444',
    shadowColor: '#ef4444',
    shadowOpacity: 0.8,
    shadowRadius: 4,
  },
  scannerFooter: {
    width: '100%',
    alignItems: 'center',
    gap: 12,
  },
  scannerHelpText: {
    color: '#cbd5e1',
    fontSize: 12,
    textAlign: 'center',
    backgroundColor: 'rgba(0,0,0,0.6)',
    paddingHorizontal: 16,
    paddingVertical: 6,
    borderRadius: 16,
  },
  cancelScannerBtn: {
    backgroundColor: 'rgba(239, 68, 68, 0.9)',
    paddingVertical: 12,
    paddingHorizontal: 28,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#fca5a5',
  },
  cancelScannerBtnText: { color: '#ffffff', fontWeight: '800', fontSize: 14 },

  /* ─── ESTILOS LISTA DE BENEFICIARIOS POR SECTOR ─── */
  beneficiariosViewContainer: {
    width: '100%',
    paddingBottom: 30,
  },
  benefHeaderCard: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 5,
    elevation: 2,
  },
  benefHeaderTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0f172a',
  },
  benefRefreshBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    backgroundColor: '#f0f9ff',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#bae6fd',
  },
  benefRefreshText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#0284c7',
  },
  benefSubtitle: {
    fontSize: 12.5,
    color: '#64748b',
    marginTop: 6,
    marginBottom: 12,
  },
  benefSearchWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 12,
  },
  benefSearchInput: {
    flex: 1,
    fontSize: 14,
    color: '#0f172a',
    paddingVertical: 2,
  },
  benefFilterRow: {
    flexDirection: 'row',
    gap: 8,
  },
  benefFilterChip: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 6,
    borderRadius: 8,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  benefFilterChipActive: {
    backgroundColor: '#0284c7',
  },
  benefFilterChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748b',
  },
  benefFilterChipTextActive: {
    color: '#ffffff',
  },
  benefEmptyCard: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 28,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginTop: 8,
  },
  benefEmptyTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#334155',
    marginTop: 10,
  },
  benefEmptySubtitle: {
    fontSize: 12.5,
    color: '#64748b',
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 18,
  },
  benefCardItem: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 3,
    elevation: 1,
  },
  benefNombreText: {
    fontSize: 14.5,
    fontWeight: '800',
    color: '#0f172a',
    marginBottom: 3,
  },
  benefDniText: {
    fontSize: 12,
    color: '#475569',
    marginBottom: 2,
  },
  benefDirText: {
    fontSize: 11.5,
    color: '#64748b',
    marginTop: 1,
  },
  benefStatusOk: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ecfdf5',
    borderWidth: 1,
    borderColor: '#a7f3d0',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
  },
  benefStatusOkText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#059669',
  },
  benefStatusPending: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fef3c7',
    borderWidth: 1,
    borderColor: '#fde68a',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
  },
  benefStatusPendingText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#b45309',
  },
  benefMetricsRow: {
    flexDirection: 'row',
    gap: 6,
    marginTop: 10,
    marginBottom: 10,
    backgroundColor: '#f8fafc',
    borderRadius: 10,
    padding: 8,
  },
  benefMetricMiniBox: {
    flex: 1,
    alignItems: 'center',
  },
  benefMetricMiniLabel: {
    fontSize: 9,
    fontWeight: '800',
    color: '#64748b',
    marginBottom: 2,
  },
  benefMetricMiniVal: {
    fontSize: 12,
    fontWeight: '800',
    color: '#0f172a',
  },
  benefSelectBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#0284c7',
    paddingVertical: 9,
    borderRadius: 10,
  },
  benefSelectBtnText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#ffffff',
  },
  verBeneficiariosBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#f0f9ff',
    borderWidth: 1,
    borderColor: '#bae6fd',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 10,
    marginTop: 12,
  },
  verBeneficiariosBtnText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '700',
    color: '#0369a1',
    marginLeft: 6,
  },

  // SECTOR FILTER PILLS
  sectorFilterPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#f0f9ff',
    borderWidth: 1,
    borderColor: '#bae6fd',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 20,
  },
  sectorFilterPillActive: {
    backgroundColor: '#0284c7',
    borderColor: '#0284c7',
  },
  sectorFilterPillText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#0369a1',
  },
  sectorFilterPillTextActive: {
    color: '#ffffff',
    fontWeight: '800',
  },

  // MINI SEARCH EN CARD DE SECTOR
  sectorMiniSearchWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 10,
    paddingHorizontal: 10,
    height: 38,
    marginBottom: 8,
  },
  sectorMiniSearchInput: {
    flex: 1,
    fontSize: 12,
    color: '#0f172a',
    paddingVertical: 0,
  },

  // PREVIEW BENEFICIARIOS EN PROGRAMACION CARD
  progBenefItemRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    padding: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 1,
  },
  progBenefItemName: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#0f172a',
  },
  progBenefItemSub: {
    fontSize: 11,
    color: '#64748b',
    marginTop: 2,
  },
  progBenefDeliverBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#0284c7',
    paddingVertical: 5,
    paddingHorizontal: 9,
    borderRadius: 8,
  },
  progBenefDeliverBtnText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#ffffff',
  },
  progBenefViewAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#f0f9ff',
    borderWidth: 1,
    borderColor: '#bae6fd',
    paddingVertical: 8,
    borderRadius: 10,
    marginTop: 4,
  },
  progBenefViewAllBtnText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#0284c7',
  },

  // MINI VALE BADGE
  miniValeBadge: {
    backgroundColor: '#f0fdf4',
    borderWidth: 1,
    borderColor: '#bbf7d0',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  miniValeBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#15803d',
  },

  // COINCIDENCIAS SEARCH MODAL
  coincidenciasModalContent: {
    width: '92%',
    maxWidth: 480,
    borderRadius: 24,
    backgroundColor: '#ffffff',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    padding: 18,
    paddingBottom: 28,
    maxHeight: '82%',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.15,
    shadowRadius: 10,
    elevation: 10,
  },
  coincidenciaCard: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 14,
    padding: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    elevation: 1,
  },
  coincidenciaNombre: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#0f172a',
  },
  coincidenciaDni: {
    fontSize: 11.5,
    color: '#64748b',
  },
  coincidenciaSector: {
    fontSize: 11.5,
    color: '#0284c7',
    fontWeight: '600',
  },
  coincidenciaSelectBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#e0f2fe',
    borderWidth: 1,
    borderColor: '#bae6fd',
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 8,
  },
  coincidenciaSelectBtnText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#0284c7',
  },
  modalCancelPillBtn: {
    marginTop: 14,
    backgroundColor: '#f1f5f9',
    paddingVertical: 10,
    borderRadius: 12,
    alignItems: 'center',
  },
  modalCancelPillText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#64748b',
  },

  // AVANCE SEMANAL POR SECTOR
  sectorWeeklyProgressBox: {
    backgroundColor: '#ffffff',
    borderWidth: 1.5,
    borderColor: '#e0f2fe',
    borderRadius: 14,
    padding: 12,
    marginBottom: 10,
    shadowColor: '#0284c7',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 5,
    elevation: 2,
  },
  sectorWeeklyTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0f172a',
  },
  sectorWeeklyBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 12,
  },
  sectorWeeklyBadgeText: {
    fontSize: 10.5,
    fontWeight: '800',
  },
  sectorProgressBarBg: {
    height: 7,
    backgroundColor: '#e2e8f0',
    borderRadius: 4,
    overflow: 'hidden',
    marginBottom: 10,
  },
  sectorProgressBarFill: {
    height: '100%',
    borderRadius: 4,
  },
  sectorMetricsRow: {
    flexDirection: 'row',
    gap: 6,
    backgroundColor: '#f8fafc',
    borderRadius: 10,
    padding: 8,
  },
  sectorMetricBox: {
    flex: 1,
    alignItems: 'center',
  },
  sectorMetricLabel: {
    fontSize: 8.5,
    fontWeight: '800',
    color: '#64748b',
    marginBottom: 2,
    textAlign: 'center',
  },
  sectorMetricVal: {
    fontSize: 12,
    fontWeight: '800',
    textAlign: 'center',
  },
  sectorMetricSub: {
    fontSize: 8.5,
    color: '#94a3b8',
    marginTop: 1,
    textAlign: 'center',
  },

  // AVANCE SEMANAL INDIVIDUAL BENEFICIARIO
  benefMiniProgressBarBg: {
    height: 5,
    backgroundColor: '#e2e8f0',
    borderRadius: 3,
    overflow: 'hidden',
  },
  benefMiniProgressBarFill: {
    height: '100%',
    borderRadius: 3,
  },

  // ─── ESTILOS DÍA DE ENTREGA / REPARTO SEMANAL (7 DÍAS) ───
  cardHeaderRightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  badgeDiaEntrega: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#eff6ff',
    borderWidth: 1.5,
    borderColor: '#bfdbfe',
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 14,
  },
  badgeDiaEntregaDiferido: {
    backgroundColor: '#fffbeb',
    borderColor: '#fde68a',
  },
  badgeDiaEntregaText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#0284c7',
  },
  badgeDiaEntregaDiferidoText: {
    color: '#d97706',
  },

  diaSelectorBox: {
    backgroundColor: '#f8fafc',
    borderWidth: 1.5,
    borderColor: '#e2e8f0',
    borderRadius: 20,
    padding: 12,
    marginVertical: 10,
  },
  diaSelectorHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  diaSelectorTitle: {
    fontSize: 12.5,
    fontWeight: '900',
    color: '#0f172a',
    letterSpacing: 0.2,
  },
  diaStatusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#ecfdf5',
    borderWidth: 1,
    borderColor: '#a7f3d0',
    paddingVertical: 2.5,
    paddingHorizontal: 7,
    borderRadius: 10,
  },
  diaStatusPillDiferido: {
    backgroundColor: '#fffbeb',
    borderColor: '#fde68a',
  },
  diaStatusText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#15803d',
  },
  diaStatusTextDiferido: {
    color: '#b45309',
  },

  diasScrollRow: {
    flexDirection: 'row',
    gap: 7,
    paddingVertical: 2,
    paddingHorizontal: 1,
  },
  diaPillBtn: {
    width: 52,
    paddingVertical: 7,
    borderRadius: 14,
    backgroundColor: '#ffffff',
    borderWidth: 1.5,
    borderColor: '#cbd5e1',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 2,
    elevation: 1,
  },
  diaPillBtnActive: {
    backgroundColor: '#0284c7',
    borderColor: '#0369a1',
    shadowColor: '#0284c7',
    shadowOpacity: 0.35,
    shadowRadius: 5,
    elevation: 3,
  },
  diaPillBtnHoy: {
    borderColor: '#38bdf8',
    backgroundColor: '#f0f9ff',
  },
  diaPillCodigo: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#64748b',
    textTransform: 'uppercase',
  },
  diaPillCodigoActive: {
    color: '#e0f2fe',
    fontWeight: '900',
  },
  diaPillFecha: {
    fontSize: 15,
    fontWeight: '900',
    color: '#0f172a',
    marginVertical: 1,
  },
  diaPillFechaActive: {
    color: '#ffffff',
  },
  diaPillMes: {
    fontSize: 9,
    fontWeight: '700',
    color: '#94a3b8',
    textTransform: 'capitalize',
  },
  diaPillMesActive: {
    color: '#bae6fd',
    fontWeight: '800',
  },
  diaPillHoyBadge: {
    backgroundColor: '#0284c7',
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: 4,
    marginTop: 1,
  },
  diaPillHoyBadgeActive: {
    backgroundColor: '#ffffff',
  },
  diaPillHoyText: {
    fontSize: 7.5,
    fontWeight: '900',
    color: '#ffffff',
  },
  diaPillHoyTextActive: {
    color: '#0284c7',
  },

  diaDiferidoAlert: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: '#fffbeb',
    borderWidth: 1.5,
    borderColor: '#fde68a',
    borderRadius: 12,
    padding: 9,
    marginTop: 10,
  },
  diaDiferidoAlertTitle: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#92400e',
  },
  diaDiferidoAlertSub: {
    fontSize: 10.5,
    fontWeight: '600',
    color: '#b45309',
    marginTop: 2,
  },

  quickLitrosRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
  },
  quickLitroBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: '#ffffff',
    borderWidth: 1.5,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    paddingVertical: 7,
    paddingHorizontal: 8,
  },
  quickLitroBtnText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#0f172a',
  },

  // MODAL DÍA DE ENTREGA
  diaPickerModalContent: {
    width: '92%',
    maxWidth: 480,
    borderRadius: 24,
    backgroundColor: '#ffffff',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    padding: 18,
    paddingBottom: 28,
    maxHeight: '85%',
  },
  modalDiaCalendarIconBox: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#e0f2fe',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#bae6fd',
  },
  diaModalRowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: '#e2e8f0',
    backgroundColor: '#ffffff',
  },
  diaModalRowCardActive: {
    borderColor: '#0284c7',
    backgroundColor: '#f0f9ff',
  },
  diaModalIconBox: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  diaModalIconBoxActive: {
    backgroundColor: '#0284c7',
    borderColor: '#0369a1',
  },
  diaModalCodigo: {
    fontSize: 11,
    fontWeight: '900',
    color: '#475569',
  },
  diaModalCodigoActive: {
    color: '#ffffff',
  },
  diaModalNombre: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#0f172a',
  },
  diaModalNombreActive: {
    color: '#0284c7',
    fontWeight: '900',
  },
  diaPillHoyBadgeModal: {
    backgroundColor: '#ecfdf5',
    borderWidth: 1,
    borderColor: '#a7f3d0',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 6,
  },
  diaPillHoyTextModal: {
    fontSize: 8.5,
    fontWeight: '900',
    color: '#047857',
  },
  diaModalFechaSub: {
    fontSize: 11,
    color: '#64748b',
    marginTop: 2,
  },
});
