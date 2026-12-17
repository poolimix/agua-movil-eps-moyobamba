import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import api from '../config/api';
import './FleetLiveMap.css';

export interface PosicionHistorialItem {
  id: number;
  latitud: number;
  longitud: number;
  velocidad_kmh: number;
  rumbo: number;
  altitud?: number | null;
  odometro_km?: number | null;
  combustible_pct?: number | null;
  estado_motor: string;
  trigger_type: string;
  fecha_hora: string;
  hora_local: string;
}

interface HistorialResumen {
  total_puntos: number;
  distancia_km: number;
  duracion_min: number;
  velocidad_max_kmh: number;
  hora_inicio: string | null;
  hora_fin: string | null;
  combustible_pct: number | null;
}

const getTodayLocalIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const shiftDateIso = (iso: string, deltaDays: number) => {
  const [y, m, day] = iso.split('-').map(Number);
  const d = new Date(y, (m || 1) - 1, (day || 1) + deltaDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const formatDuracion = (min: number) => {
  if (!min || min <= 0) return '0 min';
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h > 0 ? `${h} h ${m} min` : `${m} min`;
};

export interface CisternaUbicacion {
  id: number;
  placa: string;
  marca_modelo: string;
  capacidad_m3: number | string;
  capacidad_litros: number | string;
  estado: string;
  codigo_gps?: string | null;
  latitud_actual?: number | string | null;
  longitud_actual?: number | string | null;
  enlace_gps_tracking?: string | null;
  ultima_actualizacion_gps?: string | null;
  conductor_habitual_nombre?: string | null;
  conductor_habitual_telefono?: string | null;
}

interface FleetLiveMapProps {
  cisternas: CisternaUbicacion[];
  onRefresh?: () => void;
  onSelectCisterna?: (placa: string | null) => void;
  selectedCisternaPlaca?: string | null;
  focusCoords?: { lat: number; lng: number; label?: string } | null;
}

// Centro de operaciones EPS Moyobamba
const MOYOBAMBA_CENTER: [number, number] = [-6.03417, -76.97139];

export type MapTileMode = 'HYBRID' | 'STREETS' | 'OSM';

export default function FleetLiveMap({
  cisternas = [],
  onRefresh,
  onSelectCisterna,
  selectedCisternaPlaca,
  focusCoords,
}: FleetLiveMapProps) {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const markersRef = useRef<{ [key: number]: L.Marker }>({});
  const activeTileLayersRef = useRef<L.Layer[]>([]);
  const hasAutoCenteredRef = useRef<boolean>(false);

  const [mapReady, setMapReady] = useState(false);
  const [tileMode, setTileMode] = useState<MapTileMode>('HYBRID');
  const [selectedCisternaId, setSelectedCisternaId] = useState<number | null>(null);
  const [filterEstado, setFilterEstado] = useState<'TODOS' | 'OPERATIVO' | 'MANTENIMIENTO'>('TODOS');

  // Historial de posiciones estilo Volvo Connect
  const [viewMode, setViewMode] = useState<'LIVE' | 'HISTORY'>('LIVE');
  const [showTodayTrailInLive, setShowTodayTrailInLive] = useState<boolean>(true);
  const [historyDate, setHistoryDate] = useState<string>(() => getTodayLocalIso());
  const [historyLoading, setHistoryLoading] = useState<boolean>(false);
  const [historyPoints, setHistoryPoints] = useState<PosicionHistorialItem[]>([]);
  const [historyResumen, setHistoryResumen] = useState<HistorialResumen | null>(null);
  const [historyWarning, setHistoryWarning] = useState<string | null>(null);
  const [selectedPointId, setSelectedPointId] = useState<number | null>(null);
  const routeLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const historyMarkersMapRef = useRef<Map<number, L.Marker>>(new Map());

  // Inicializar mapa de Leaflet una sola vez
  useEffect(() => {
    if (!mapContainerRef.current || mapInstanceRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: MOYOBAMBA_CENTER,
      zoom: 14,
      maxZoom: 21,
      zoomControl: true,
      attributionControl: true,
    });

    mapInstanceRef.current = map;
    setMapReady(true);

    const timer = setTimeout(() => {
      map.invalidateSize();
    }, 250);

    return () => {
      clearTimeout(timer);
      map.remove();
      mapInstanceRef.current = null;
    };
  }, []);

  // Manejar cambio de tipo de mapa (Satélite HD / Calles Modernas / Radar Oscuro / Estándar)
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !mapReady) return;

    // Remover capas de mapas anteriores
    activeTileLayersRef.current.forEach((layer) => {
      map.removeLayer(layer);
    });
    activeTileLayersRef.current = [];

    if (tileMode === 'HYBRID') {
      // 🛰️ Google Satélite Híbrido HD (Fotos Satelitales oficiales + Nombres de calles y carreteras hasta zoom 21)
      const satLayer = L.tileLayer(
        'https://mt{s}.google.com/vt/lyrs=y&x={x}&y={y}&z={z}',
        {
          attribution: '&copy; Google Maps Satélite | EPS Moyobamba',
          subdomains: ['0', '1', '2', '3'],
          maxZoom: 21,
          maxNativeZoom: 20,
        }
      );
      satLayer.addTo(map);
      activeTileLayersRef.current = [satLayer];
    } else if (tileMode === 'STREETS') {
      // 🗺️ Google Maps Calles HD (Calles limpias de alta resolución y legibilidad)
      const streetsLayer = L.tileLayer(
        'https://mt{s}.google.com/vt/lyrs=m&x={x}&y={y}&z={z}',
        {
          attribution: '&copy; Google Maps | EPS Moyobamba',
          subdomains: ['0', '1', '2', '3'],
          maxZoom: 21,
          maxNativeZoom: 20,
        }
      );
      streetsLayer.addTo(map);
      activeTileLayersRef.current = [streetsLayer];
    } else {
      // OpenStreetMap Estándar
      const osmLayer = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap | EPS Moyobamba',
        maxZoom: 19,
      });
      osmLayer.addTo(map);
      activeTileLayersRef.current = [osmLayer];
    }
  }, [mapReady, tileMode]);

  // Reaccionar a coordenadas de foco exterior (ej. desde entregas)
  useEffect(() => {
    if (focusCoords && mapInstanceRef.current && focusCoords.lat && focusCoords.lng) {
      mapInstanceRef.current.flyTo([focusCoords.lat, focusCoords.lng], 16, { duration: 1.2 });
      L.popup()
        .setLatLng([focusCoords.lat, focusCoords.lng])
        .setContent(`<strong>📍 Entrega Georreferenciada</strong><br/>${focusCoords.label || ''}`)
        .openOn(mapInstanceRef.current);
    }
  }, [focusCoords]);

  // Filtrar cisternas
  const filteredCisternas = cisternas.filter((c) => {
    if (filterEstado === 'TODOS') return true;
    return c.estado === filterEstado;
  });

  const cisternasConGps = filteredCisternas.filter(
    (c) =>
      c.latitud_actual !== null &&
      c.longitud_actual !== null &&
      !isNaN(Number(c.latitud_actual)) &&
      !isNaN(Number(c.longitud_actual)) &&
      Number(c.latitud_actual) !== 0 &&
      Number(c.longitud_actual) !== 0
  );

  // Clave reactiva para asegurar que cualquier cambio en coordenadas actualice el mapa
  const coordsFingerprint = cisternasConGps
    .map((c) => `${c.id}:${c.latitud_actual}:${c.longitud_actual}:${c.estado}:${c.placa}`)
    .join(';');

  // Renderizar y sincronizar marcadores de cisternas
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !mapReady) return;

    // Remover marcadores anteriores
    Object.values(markersRef.current).forEach((marker) => marker.remove());
    markersRef.current = {};

    const bounds: [number, number][] = [];

    cisternasConGps.forEach((c) => {
      const lat = Number(c.latitud_actual);
      const lng = Number(c.longitud_actual);
      bounds.push([lat, lng]);

      const isOperativo = c.estado === 'OPERATIVO';
      const pinColor = isOperativo ? '#10b981' : '#f59e0b';
      const pulseColor = isOperativo ? 'rgba(16, 185, 129, 0.45)' : 'rgba(245, 158, 11, 0.45)';

      // Icono HTML moderno y estilizado para cisterna con pulso radar en vivo
      const icon = L.divIcon({
        className: 'custom-fleet-marker-container',
        html: `
          <div class="fleet-marker-wrapper" style="--pulse-color: ${pulseColor};">
            <div class="fleet-marker-pulse"></div>
            <div class="fleet-marker-pin" style="background-color: ${pinColor};">
              <span class="fleet-marker-truck">🚛</span>
              <span class="fleet-marker-live-dot"></span>
            </div>
            <div class="fleet-marker-plate-pill">
              <span class="plate-text">${c.placa}</span>
              <span class="status-micro">${isOperativo ? 'EN RUTA' : c.estado}</span>
            </div>
          </div>
        `,
        iconSize: [80, 80],
        iconAnchor: [40, 50],
        popupAnchor: [0, -48],
      });

      const marker = L.marker([lat, lng], { icon, title: `Cisterna ${c.placa} - EPS Moyobamba` }).addTo(map);

      // Popup informativo con detalle de la cisterna y acciones
      const popupHtml = `
        <div class="fleet-popup-card">
          <div class="fleet-popup-header" style="border-bottom: 2px solid ${pinColor};">
            <div class="fleet-popup-title">
              <strong>${c.placa}</strong>
              <span class="fleet-popup-status" style="background: ${isOperativo ? '#ecfdf5' : '#fffbeb'}; color: ${pinColor};">
                ${c.estado}
              </span>
            </div>
            <div class="fleet-popup-subtitle">${c.marca_modelo || 'Cisterna EPS'}</div>
          </div>
          <div class="fleet-popup-body">
            <div class="fleet-popup-row">
              <span class="fleet-popup-label">Capacidad:</span>
              <span class="fleet-popup-value"><strong>${c.capacidad_m3} m³</strong> (${Number(c.capacidad_litros).toLocaleString('es-PE')} L)</span>
            </div>
            <div class="fleet-popup-row">
              <span class="fleet-popup-label">Conductor:</span>
              <span class="fleet-popup-value">${c.conductor_habitual_nombre || 'No asignado'}</span>
            </div>
            ${c.conductor_habitual_telefono ? `
              <div class="fleet-popup-row">
                <span class="fleet-popup-label">Contacto:</span>
                <span class="fleet-popup-value"><a href="tel:${c.conductor_habitual_telefono}">📞 ${c.conductor_habitual_telefono}</a></span>
              </div>
            ` : ''}
            <div class="fleet-popup-row">
              <span class="fleet-popup-label">Telemetría GPS:</span>
              <span class="fleet-popup-value font-mono font-bold text-emerald">${lat.toFixed(5)}, ${lng.toFixed(5)}</span>
            </div>
            ${c.ultima_actualizacion_gps ? `
              <div class="fleet-popup-row">
                <span class="fleet-popup-label">Última señal:</span>
                <span class="fleet-popup-value text-muted">${new Date(c.ultima_actualizacion_gps).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
              </div>
            ` : ''}
          </div>
          <div class="fleet-popup-actions">
            <a href="https://www.google.com/maps/search/?api=1&query=${lat},${lng}" target="_blank" rel="noopener noreferrer" class="btn-popup-gmaps">
              📍 Ver en Google Maps
            </a>
            ${c.enlace_gps_tracking ? `
              <a href="${c.enlace_gps_tracking}" target="_blank" rel="noopener noreferrer" class="btn-popup-tracking">
                🛰️ Abrir Volvo Connect
              </a>
            ` : ''}
          </div>
        </div>
      `;

      marker.bindPopup(popupHtml, { maxWidth: 320 });

      marker.on('click', () => {
        setSelectedCisternaId(c.id);
        onSelectCisterna?.(c.placa);
      });

      markersRef.current[c.id] = marker;
    });

    // Auto-centrar en la flota con animación la primera vez que se cargan coordenadas
    if (bounds.length > 0 && !hasAutoCenteredRef.current) {
      hasAutoCenteredRef.current = true;
      if (bounds.length === 1) {
        map.flyTo(bounds[0], 15, { duration: 1.5 });
      } else {
        map.fitBounds(bounds, { padding: [70, 70], maxZoom: 16 });
      }
    }
  }, [mapReady, coordsFingerprint, filterEstado]);

  // Auto-seleccionar la primera cisterna con GPS si aún no hay una seleccionada
  const activeCisternaForHistory =
    cisternas.find((c) => c.id === selectedCisternaId) ||
    cisternas.find((c) => selectedCisternaPlaca && c.placa === selectedCisternaPlaca) ||
    cisternas.find((c) => c.codigo_gps) ||
    cisternas[0] ||
    null;

  const fetchPositionHistory = async (cisternaId: number, fecha: string, forceSync = false) => {
    try {
      setHistoryLoading(true);
      setHistoryWarning(null);
      const res = await api.get(
        `/cisternas/${cisternaId}/historial-posiciones?fecha=${encodeURIComponent(fecha)}${forceSync ? '&sync=1' : ''}`
      );
      setHistoryPoints(res.data?.puntos || []);
      setHistoryResumen(res.data?.resumen || null);
      if (res.data?.syncInfo?.warning) {
        setHistoryWarning(res.data.syncInfo.warning);
      }
    } catch (err: any) {
      console.warn('Error cargando historial de posiciones GPS:', err);
      setHistoryPoints([]);
      setHistoryResumen(null);
      setHistoryWarning(err?.response?.data?.message || 'No se pudo consultar el historial de posiciones.');
    } finally {
      setHistoryLoading(false);
    }
  };

  // Cargar historial automáticamente en modo HISTORY o cuando "Ruta de hoy" está activa en LIVE
  useEffect(() => {
    if (!activeCisternaForHistory) return;
    if (viewMode === 'HISTORY') {
      fetchPositionHistory(activeCisternaForHistory.id, historyDate, false);
    } else if (showTodayTrailInLive) {
      fetchPositionHistory(activeCisternaForHistory.id, getTodayLocalIso(), false);
    } else {
      setHistoryPoints([]);
      setHistoryResumen(null);
    }
  }, [activeCisternaForHistory?.id, viewMode, historyDate, showTodayTrailInLive]);

  // Dibujar ruta histórica con flechas direccionales estilo Volvo Connect en Leaflet
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !mapReady) return;

    if (routeLayerGroupRef.current) {
      routeLayerGroupRef.current.clearLayers();
    } else {
      routeLayerGroupRef.current = L.layerGroup().addTo(map);
    }
    historyMarkersMapRef.current.clear();

    const group = routeLayerGroupRef.current;
    if (historyPoints.length === 0) return;

    const latLngs: [number, number][] = historyPoints.map((p) => [p.latitud, p.longitud]);

    // Trazo base blanco (halo de contraste sobre satélite) + línea azul principal
    L.polyline(latLngs, {
      color: '#ffffff',
      weight: 6,
      opacity: 0.85,
      lineJoin: 'round',
    }).addTo(group);

    L.polyline(latLngs, {
      color: '#0284c7',
      weight: 3.5,
      opacity: 0.95,
      lineJoin: 'round',
    }).addTo(group);

    // Marcadores circulares con flecha direccional (espaciados inteligentemente para evitar saturación)
    const step = historyPoints.length > 60 ? Math.ceil(historyPoints.length / 45) : 1;
    historyPoints.forEach((p, idx) => {
      const isFirst = idx === 0;
      const isLast = idx === historyPoints.length - 1;
      if (!isFirst && !isLast && idx % step !== 0) return;

      let marker: L.Marker;
      if (isFirst) {
        const startIcon = L.divIcon({
          className: 'volvo-start-pin',
          html: `<div style="width:26px;height:26px;border-radius:50%;background:#10b981;border:2.5px solid #fff;color:#fff;font-weight:900;font-size:12px;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 8px rgba(0,0,0,0.45);">A</div>`,
          iconSize: [26, 26],
          iconAnchor: [13, 13],
        });
        marker = L.marker([p.latitud, p.longitud], { icon: startIcon });
      } else if (isLast) {
        const endIcon = L.divIcon({
          className: 'volvo-end-pin',
          html: `<div style="width:28px;height:28px;border-radius:50%;background:#dc2626;border:2.5px solid #fff;color:#fff;font-weight:900;font-size:13px;display:flex;align-items:center;justify-content:center;box-shadow:0 3px 10px rgba(0,0,0,0.5);">B</div>`,
          iconSize: [28, 28],
          iconAnchor: [14, 14],
        });
        marker = L.marker([p.latitud, p.longitud], { icon: endIcon });
      } else {
        const rot = Math.round(p.rumbo || 0);
        const arrowIcon = L.divIcon({
          className: 'volvo-arrow-dot',
          html: `<div style="width:20px;height:20px;border-radius:50%;background:#ffffff;border:1.8px solid #334155;color:#0f172a;font-size:11px;font-weight:900;display:flex;align-items:center;justify-content:center;box-shadow:0 1px 4px rgba(0,0,0,0.35);transform:rotate(${rot}deg);">↑</div>`,
          iconSize: [20, 20],
          iconAnchor: [10, 10],
        });
        marker = L.marker([p.latitud, p.longitud], { icon: arrowIcon });
      }

      marker.bindPopup(
        `<div style="font-size:12px;min-width:170px;">
          <strong style="color:#0f172a;">${isFirst ? '🟢 Inicio de ruta (A)' : isLast ? '🔴 Última posición (B)' : '📍 Posición GPS'}</strong>
          <div style="margin-top:4px;color:#334155;">
            <div><strong>Hora:</strong> ${p.hora_local}</div>
            <div><strong>Velocidad:</strong> ${Math.round(p.velocidad_kmh)} km/h</div>
            <div><strong>Coords:</strong> ${p.latitud.toFixed(5)}, ${p.longitud.toFixed(5)}</div>
            ${p.odometro_km != null ? `<div><strong>Odómetro:</strong> ${p.odometro_km.toLocaleString('es-PE')} km</div>` : ''}
            ${p.combustible_pct != null ? `<div><strong>Combustible:</strong> ${p.combustible_pct}%</div>` : ''}
          </div>
        </div>`
      );
      marker.addTo(group);
      historyMarkersMapRef.current.set(p.id, marker);
    });

    if (viewMode === 'HISTORY' && latLngs.length >= 2) {
      map.fitBounds(latLngs, { padding: [55, 55], maxZoom: 16 });
    } else if (viewMode === 'HISTORY' && latLngs.length === 1) {
      map.flyTo(latLngs[0], 16, { duration: 1 });
    }
  }, [mapReady, historyPoints, viewMode]);

  const handleFocusHistoryPoint = (p: PosicionHistorialItem) => {
    setSelectedPointId(p.id);
    const map = mapInstanceRef.current;
    if (!map) return;
    map.flyTo([p.latitud, p.longitud], 16, { duration: 0.9 });
    const existingMarker = historyMarkersMapRef.current.get(p.id);
    if (existingMarker) {
      setTimeout(() => existingMarker.openPopup(), 350);
    } else {
      L.popup()
        .setLatLng([p.latitud, p.longitud])
        .setContent(
          `<div style="font-size:12px;"><strong>📍 Posición ${p.hora_local}</strong><br/>Vel: ${Math.round(p.velocidad_kmh)} km/h<br/>${p.latitud.toFixed(5)}, ${p.longitud.toFixed(5)}</div>`
        )
        .openOn(map);
    }
  };

  // Centrar en una cisterna específica
  const handleSelectCisterna = (c: CisternaUbicacion) => {
    setSelectedCisternaId(c.id);
    onSelectCisterna?.(c.placa);
    const map = mapInstanceRef.current;
    if (!map) return;

    if (c.latitud_actual && c.longitud_actual) {
      const lat = Number(c.latitud_actual);
      const lng = Number(c.longitud_actual);
      if (!isNaN(lat) && !isNaN(lng)) {
        map.flyTo([lat, lng], 16, { duration: 1.3 });

        const marker = markersRef.current[c.id];
        if (marker) {
          setTimeout(() => marker.openPopup(), 400);
        }
      }
    }
  };

  // Función para re-enfocar la flota en cualquier momento
  const handleFitFleet = () => {
    const map = mapInstanceRef.current;
    if (!map) return;

    if (cisternasConGps.length === 1) {
      const c = cisternasConGps[0];
      map.flyTo([Number(c.latitud_actual), Number(c.longitud_actual)], 16, { duration: 1.3 });
      markersRef.current[c.id]?.openPopup();
    } else if (cisternasConGps.length > 1) {
      const bounds: [number, number][] = cisternasConGps.map((c) => [
        Number(c.latitud_actual),
        Number(c.longitud_actual),
      ]);
      map.fitBounds(bounds, { padding: [60, 60], maxZoom: 16 });
    } else {
      map.flyTo(MOYOBAMBA_CENTER, 14, { duration: 1.3 });
    }
  };

  return (
    <div className="fleet-live-map-card">
      <div className="fleet-map-header">
        <div className="fleet-map-title-wrap">
          <div className="fleet-radar-icon">
            <span className="radar-dot"></span>
            🛰️
          </div>
          <div>
            <h2 className="fleet-map-title">Mapa de Flota GPS</h2>
            <p className="fleet-map-subtitle">
              Ubicación de cisternas en vivo
            </p>
          </div>
        </div>

        <div className="fleet-map-controls">
          {/* Selector En Vivo vs Historial de Posiciones (estilo Volvo Connect) */}
          <div className="fleet-tile-selector" title="Alternar entre ubicación en vivo e historial de recorrido">
            <button
              type="button"
              className={`btn-tile-mode ${viewMode === 'LIVE' ? 'active' : ''}`}
              onClick={() => setViewMode('LIVE')}
            >
              🛰️ En Vivo
            </button>
            <button
              type="button"
              className={`btn-tile-mode ${viewMode === 'HISTORY' ? 'active' : ''}`}
              onClick={() => setViewMode('HISTORY')}
            >
              🛣️ Historial de Posiciones
            </button>
          </div>

          {viewMode === 'LIVE' && (
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                fontSize: 11.5,
                fontWeight: 700,
                color: '#0369a1',
                background: '#f0f9ff',
                border: '1px solid #bae6fd',
                borderRadius: 8,
                padding: '5px 10px',
                cursor: 'pointer',
              }}
              title="Mostrar el recorrido GPS del día sobre el mapa en vivo"
            >
              <input
                type="checkbox"
                checked={showTodayTrailInLive}
                onChange={(e) => setShowTodayTrailInLive(e.target.checked)}
              />
              Ruta de hoy ({historyPoints.length})
            </label>
          )}

          {/* Selector de capa de mapa */}
          <div className="fleet-tile-selector" title="Cambiar tipo de mapa">
            <button
              type="button"
              className={`btn-tile-mode ${tileMode === 'HYBRID' ? 'active' : ''}`}
              onClick={() => setTileMode('HYBRID')}
            >
              🛰️ Satélite HD
            </button>
            <button
              type="button"
              className={`btn-tile-mode ${tileMode === 'STREETS' ? 'active' : ''}`}
              onClick={() => setTileMode('STREETS')}
            >
              🗺️ Calles HD
            </button>
          </div>

          <div className="fleet-filter-pills">
            <button
              type="button"
              className={`pill-btn ${filterEstado === 'TODOS' ? 'active' : ''}`}
              onClick={() => setFilterEstado('TODOS')}
            >
              Todas ({cisternas.length})
            </button>
            <button
              type="button"
              className={`pill-btn ${filterEstado === 'OPERATIVO' ? 'active' : ''}`}
              onClick={() => setFilterEstado('OPERATIVO')}
            >
              Operativas ({cisternas.filter((c) => c.estado === 'OPERATIVO').length})
            </button>
            <button
              type="button"
              className={`pill-btn ${filterEstado === 'MANTENIMIENTO' ? 'active' : ''}`}
              onClick={() => setFilterEstado('MANTENIMIENTO')}
            >
              Mantenimiento ({cisternas.filter((c) => c.estado === 'MANTENIMIENTO').length})
            </button>
          </div>

          {onRefresh && (
            <button type="button" className="btn-fleet-refresh" onClick={onRefresh} title="Actualizar posiciones GPS">
              🔄 Refrescar
            </button>
          )}
        </div>
      </div>

      <div className="fleet-map-body-grid">
        {/* Contenedor del Mapa Leaflet */}
        <div className="fleet-map-canvas-container">
          <div ref={mapContainerRef} className="fleet-leaflet-map" />

          {/* Botón flotante para centrar flota activa */}
          <button
            type="button"
            className="fleet-btn-floating-center"
            onClick={handleFitFleet}
            title="Centrar mapa en cisterna activa"
          >
            🎯 Centrar en Cisterna
          </button>

          <div className="fleet-map-overlay-badge">
            <span className="live-indicator"></span>
            <span>
              {cisternasConGps.length} de {cisternas.length} con señal GPS activa
            </span>
          </div>
        </div>

        {/* Panel lateral: Unidades en Despacho (LIVE) o Historial de Posiciones estilo Volvo (HISTORY) */}
        {viewMode === 'HISTORY' ? (
          <div className="fleet-sidebar-list">
            <div className="fleet-sidebar-header" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h3 style={{ margin: 0 }}>🛣️ Historial de Posiciones</h3>
                {activeCisternaForHistory && (
                  <button
                    type="button"
                    disabled={historyLoading}
                    onClick={() => fetchPositionHistory(activeCisternaForHistory.id, historyDate, true)}
                    style={{
                      background: '#0284c7',
                      color: '#fff',
                      border: 'none',
                      borderRadius: 6,
                      padding: '4px 9px',
                      fontSize: 11,
                      fontWeight: 700,
                      cursor: historyLoading ? 'wait' : 'pointer',
                    }}
                    title="Sincronizar posiciones de esta fecha desde Volvo Connect"
                  >
                    {historyLoading ? '⏳...' : '🔄 Volvo'}
                  </button>
                )}
              </div>

              {/* Selector de Vehículo */}
              <select
                value={activeCisternaForHistory?.id || ''}
                onChange={(e) => {
                  const idNum = Number(e.target.value);
                  setSelectedCisternaId(idNum);
                  const found = cisternas.find((c) => c.id === idNum);
                  if (found) onSelectCisterna?.(found.placa);
                }}
                style={{
                  width: '100%',
                  padding: '6px 8px',
                  borderRadius: 8,
                  border: '1px solid #cbd5e1',
                  fontWeight: 800,
                  fontSize: 12.5,
                  background: '#fff',
                }}
              >
                {cisternas.map((c) => (
                  <option key={c.id} value={c.id}>
                    🚛 {c.placa} ({c.marca_modelo || 'Cisterna'})
                  </option>
                ))}
              </select>

              {/* Selector de Fecha con navegación rápida */}
              <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                <button
                  type="button"
                  onClick={() => setHistoryDate((d) => shiftDateIso(d, -1))}
                  style={{ padding: '5px 8px', borderRadius: 6, border: '1px solid #cbd5e1', background: '#fff', fontWeight: 800, cursor: 'pointer', fontSize: 12 }}
                  title="Día anterior"
                >
                  ◀
                </button>
                <input
                  type="date"
                  value={historyDate}
                  max={getTodayLocalIso()}
                  onChange={(e) => e.target.value && setHistoryDate(e.target.value)}
                  style={{ flex: 1, padding: '5px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontWeight: 700, fontSize: 12 }}
                />
                <button
                  type="button"
                  disabled={historyDate >= getTodayLocalIso()}
                  onClick={() => setHistoryDate((d) => shiftDateIso(d, 1))}
                  style={{ padding: '5px 8px', borderRadius: 6, border: '1px solid #cbd5e1', background: '#fff', fontWeight: 800, cursor: historyDate >= getTodayLocalIso() ? 'not-allowed' : 'pointer', fontSize: 12, opacity: historyDate >= getTodayLocalIso() ? 0.5 : 1 }}
                  title="Día siguiente"
                >
                  ▶
                </button>
                <button
                  type="button"
                  onClick={() => setHistoryDate(getTodayLocalIso())}
                  style={{ padding: '5px 8px', borderRadius: 6, border: '1px solid #bae6fd', background: '#e0f2fe', color: '#0369a1', fontWeight: 800, cursor: 'pointer', fontSize: 11 }}
                >
                  Hoy
                </button>
              </div>

              {/* Resumen estilo Volvo Connect (Distancia, Duración, Vel. Máx, Combustible) */}
              {historyResumen && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: 8, fontSize: 11.5 }}>
                  <div>
                    <span style={{ color: '#64748b', display: 'block', fontSize: 10 }}>📏 Distancia</span>
                    <strong style={{ color: '#0f172a' }}>{historyResumen.distancia_km} km</strong>
                  </div>
                  <div>
                    <span style={{ color: '#64748b', display: 'block', fontSize: 10 }}>⏱️ Duración</span>
                    <strong style={{ color: '#0f172a' }}>{formatDuracion(historyResumen.duracion_min)}</strong>
                  </div>
                  <div>
                    <span style={{ color: '#64748b', display: 'block', fontSize: 10 }}>⚡ Vel. Máx.</span>
                    <strong style={{ color: '#0284c7' }}>{historyResumen.velocidad_max_kmh} km/h</strong>
                  </div>
                  <div>
                    <span style={{ color: '#64748b', display: 'block', fontSize: 10 }}>📍 Puntos GPS</span>
                    <strong style={{ color: '#059669' }}>
                      {historyResumen.total_puntos}
                      {historyResumen.combustible_pct != null ? ` • ⛽${historyResumen.combustible_pct}%` : ''}
                    </strong>
                  </div>
                </div>
              )}

              {historyWarning && (
                <div style={{ fontSize: 11, color: '#92400e', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 6, padding: '5px 8px' }}>
                  ℹ️ {historyWarning}
                </div>
              )}
            </div>

            <div className="fleet-units-scroll">
              {historyLoading ? (
                <div className="fleet-no-units">⏳ Consultando historial GPS...</div>
              ) : historyPoints.length === 0 ? (
                <div className="fleet-no-units">
                  No hay posiciones GPS registradas para el <strong>{historyDate}</strong>.
                  <div style={{ fontSize: 11, marginTop: 6, color: '#64748b' }}>
                    Pulsa <strong>🔄 Volvo</strong> para descargar el recorrido del día desde Volvo Connect (se guarda automáticamente en la base de datos).
                  </div>
                </div>
              ) : (
                [...historyPoints].reverse().map((p, idxRev) => {
                  const origIdx = historyPoints.length - 1 - idxRev;
                  const isSelectedPt = selectedPointId === p.id;
                  return (
                    <div
                      key={p.id}
                      onClick={() => handleFocusHistoryPoint(p)}
                      style={{
                        padding: '8px 10px',
                        borderBottom: '1px solid #f1f5f9',
                        cursor: 'pointer',
                        background: isSelectedPt ? '#e0f2fe' : '#ffffff',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 8,
                        fontSize: 12,
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 800, color: '#0f172a' }}>
                          {origIdx === 0 ? '🟢 Inicio' : origIdx === historyPoints.length - 1 ? '🔴 Última pos.' : '📍 Posición'}
                          <span style={{ marginLeft: 6, fontWeight: 700, color: p.velocidad_kmh > 2 ? '#0284c7' : '#64748b', fontSize: 11 }}>
                            {Math.round(p.velocidad_kmh)} km/h
                          </span>
                        </div>
                        <div style={{ fontSize: 10.5, color: '#64748b', fontFamily: 'monospace' }}>
                          {p.latitud.toFixed(5)}, {p.longitud.toFixed(5)}
                        </div>
                      </div>
                      <span style={{ fontWeight: 800, color: '#334155', fontSize: 11.5, whiteSpace: 'nowrap' }}>
                        {p.hora_local.slice(0, 5)}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        ) : (
        <div className="fleet-sidebar-list">
          <div className="fleet-sidebar-header">
            <h3>Unidades en Despacho</h3>
            <span className="units-count">{filteredCisternas.length} camiones</span>
          </div>

          <div className="fleet-units-scroll">
            {filteredCisternas.length === 0 ? (
              <div className="fleet-no-units">No hay cisternas para el filtro seleccionado.</div>
            ) : (
              filteredCisternas.map((c) => {
                const hasGps =
                  c.latitud_actual !== null &&
                  c.longitud_actual !== null &&
                  !isNaN(Number(c.latitud_actual)) &&
                  Number(c.latitud_actual) !== 0;
                const isSelected = selectedCisternaId === c.id || selectedCisternaPlaca === c.placa;

                return (
                  <div
                    key={c.id}
                    className={`fleet-unit-item ${isSelected ? 'selected' : ''} ${
                      c.estado === 'OPERATIVO' ? 'is-operativo' : 'is-mantenimiento'
                    }`}
                    onClick={() => handleSelectCisterna(c)}
                  >
                    <div className="unit-item-top">
                      <div className="unit-plate-badge">
                        <span className="unit-icon">🚛</span>
                        <strong>{c.placa}</strong>
                      </div>
                      <span className={`unit-status-tag status-${c.estado.toLowerCase()}`}>
                        {c.estado}
                      </span>
                    </div>

                    <div className="unit-item-details">
                      <div className="unit-detail-row">
                        <span className="detail-label">Modelo:</span>
                        <span className="detail-val">{c.marca_modelo || 'Cisterna'}</span>
                      </div>
                      <div className="unit-detail-row">
                        <span className="detail-label">Capacidad:</span>
                        <span className="detail-val">
                          <strong>{c.capacidad_m3} m³</strong> ({Number(c.capacidad_litros).toLocaleString('es-PE')} L)
                        </span>
                      </div>
                      <div className="unit-detail-row">
                        <span className="detail-label">Chofer:</span>
                        <span className="detail-val">{c.conductor_habitual_nombre || 'Sin chofer fijo'}</span>
                      </div>
                    </div>

                    <div className="unit-item-foot">
                      {hasGps ? (
                        <span className="gps-status-active">
                          <span className="gps-dot active"></span>
                          GPS: {Number(c.latitud_actual).toFixed(4)}, {Number(c.longitud_actual).toFixed(4)}
                        </span>
                      ) : c.codigo_gps ? (
                        <span className="gps-status-inactive" style={{ color: '#2563eb' }}>
                          <span className="gps-dot" style={{ backgroundColor: '#f59e0b' }}></span>
                          Volvo Connect vinculado (Camión apagado)
                        </span>
                      ) : (
                        <span className="gps-status-inactive">
                          <span className="gps-dot inactive"></span>
                          GPS sin señal registrada
                        </span>
                      )}

                      {hasGps && (
                        <span className="btn-track-action" title="Centrar mapa en este vehículo">
                          🎯 Enfocar
                        </span>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
        )}
      </div>
    </div>
  );
}
