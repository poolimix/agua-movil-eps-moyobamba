import axios from 'axios';
import { query } from '../db';

interface VolvoVehicleInfo {
  vin: string;
  name: string;
  brand: string;
  model: string;
  emissionLevel?: string;
  type?: string;
}

interface VolvoVehiclePosition {
  vin: string;
  latitude: number;
  longitude: number;
  altitude?: number;
  heading?: number;
  speedKilometersPerHour?: number;
  timestamp: string;
  odometerKilometers?: number;
  fuelLevelPercent?: number;
  ignitionState?: 'ON' | 'OFF' | 'RUNNING';
  triggerType?: string;
}

class VolvoConnectService {
  private intervalTimer: NodeJS.Timeout | null = null;
  private lastSyncTime: string | null = null;
  private lastError: string | null = null;
  private cachedVehicles: VolvoVehicleInfo[] = [];
  private lastHistorySyncMap: Map<string, number> = new Map();

  public isEnabled(): boolean {
    return process.env.VOLVO_CONNECT_ENABLED === 'true';
  }

  public getCredentials() {
    return {
      clientId: process.env.VOLVO_CONNECT_CLIENT_ID || '',
      clientSecret: process.env.VOLVO_CONNECT_CLIENT_SECRET || '',
      baseUrl: (process.env.VOLVO_CONNECT_API_URL || 'https://api.volvotrucks.com/rfms').replace(/\/+$/, ''),
    };
  }

  public getStatus() {
    const creds = this.getCredentials();
    return {
      enabled: this.isEnabled(),
      hasCredentials: Boolean(creds.clientId && creds.clientSecret),
      lastSyncTime: this.lastSyncTime,
      lastError: this.lastError,
      apiUrl: creds.baseUrl,
      vehiclesDiscovered: this.cachedVehicles.length,
      vehicles: this.cachedVehicles,
    };
  }

  /**
   * Generar cabecera de autenticación HTTP Basic (Estándar rFMS v2.1 de Volvo Trucks)
   */
  private getAuthHeaders(acceptContentType: string) {
    const { clientId, clientSecret } = this.getCredentials();
    if (!clientId || !clientSecret) {
      throw new Error('Credenciales de Volvo Connect no configuradas (CLIENT_ID y CLIENT_SECRET requeridos).');
    }

    const token = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
    return {
      Authorization: `Basic ${token}`,
      Accept: acceptContentType,
      'User-Agent': 'AguaTrack-EPS-Moyobamba/1.0',
    };
  }

  private lastVehiclesFetchTime: number = 0;

  /**
   * Consultar lista de camiones registrados en Volvo Connect / rFMS
   */
  public async fetchVehicles(forceRefresh = false): Promise<VolvoVehicleInfo[]> {
    if (!forceRefresh && this.cachedVehicles.length > 0 && Date.now() - this.lastVehiclesFetchTime < 10 * 60 * 1000) {
      return this.cachedVehicles;
    }

    const { baseUrl } = this.getCredentials();
    const headers = this.getAuthHeaders('application/vnd.fmsstandard.com.vehicles.v2.1+json');

    const res = await axios.get(`${baseUrl}/vehicles`, {
      headers,
      timeout: 10000,
    });

    const rawList = res.data?.Vehicle || [];
    this.cachedVehicles = rawList.map((v: any) => ({
      vin: v.VIN,
      name: v.CustomerVehicleName || v.VIN,
      brand: v.Brand || 'VOLVO TRUCKS',
      model: v.Model ? `VOLVO ${v.Model}` : 'VOLVO TRUCK',
      emissionLevel: v.EmissionLevel,
      type: v.Type,
    }));
    this.lastVehiclesFetchTime = Date.now();

    return this.cachedVehicles;
  }

  private mapRawPosition(p: any): VolvoVehiclePosition {
    // En rFMS v2.1 de Volvo Trucks, el bloque satelital viene en GNSSPosition o Position
    const pos = p.GNSSPosition || p.Position || p;
    const lat = Number(pos.Latitude !== undefined ? pos.Latitude : pos.latitude);
    const lng = Number(pos.Longitude !== undefined ? pos.Longitude : pos.longitude);
    const speed =
      p.WheelBasedSpeed !== undefined
        ? Number(p.WheelBasedSpeed)
        : Number(pos.Speed || pos.speed || 0);
    const triggerRaw =
      typeof p.TriggerType === 'string'
        ? p.TriggerType
        : p.TriggerType?.TriggerType || p.TriggerType?.Context || 'POSITION';

    return {
      vin: p.VIN,
      latitude: lat,
      longitude: lng,
      altitude: pos.Altitude !== undefined ? Number(pos.Altitude) : pos.altitude,
      heading: pos.Heading !== undefined ? Number(pos.Heading) : pos.heading,
      speedKilometersPerHour: Number.isFinite(speed) ? speed : 0,
      timestamp:
        pos.PositionDateTime ||
        p.TriggerDateTime ||
        p.CreatedDateTime ||
        new Date().toISOString(),
      odometerKilometers: p.TotalDistance ? Number(p.TotalDistance) / 1000 : undefined,
      fuelLevelPercent: p.FuelLevel1 !== undefined ? Number(p.FuelLevel1) : undefined,
      ignitionState: speed > 0 || p.EngineStatus === 'RUNNING' ? 'RUNNING' : 'OFF',
      triggerType: String(triggerRaw || 'POSITION').slice(0, 60),
    };
  }

  /**
   * Persistir un punto de telemetría en el historial PostgreSQL sin duplicar timestamps
   */
  public async savePositionToHistory(
    cisternaId: number,
    placa: string,
    pos: VolvoVehiclePosition
  ): Promise<boolean> {
    if (!pos.latitude || !pos.longitude || isNaN(pos.latitude) || isNaN(pos.longitude)) {
      return false;
    }
    const res = await query(
      `INSERT INTO cisterna_posiciones_historial (
         cisterna_id, vin, placa, latitud, longitud, velocidad_kmh, rumbo,
         altitud, odometro_km, combustible_pct, estado_motor, trigger_type, fecha_hora
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::timestamptz)
       ON CONFLICT (cisterna_id, fecha_hora) DO NOTHING
       RETURNING id`,
      [
        cisternaId,
        pos.vin || null,
        placa,
        pos.latitude,
        pos.longitude,
        pos.speedKilometersPerHour ?? 0,
        pos.heading ?? 0,
        pos.altitude ?? null,
        pos.odometerKilometers ?? null,
        pos.fuelLevelPercent ?? null,
        pos.ignitionState || 'OFF',
        pos.triggerType || 'POSITION',
        pos.timestamp,
      ]
    );
    return res.rows.length > 0;
  }

  /**
   * Consultar posiciones satelitales GPS recientes de la flota
   */
  public async fetchFleetPositions(): Promise<VolvoVehiclePosition[]> {
    const { baseUrl } = this.getCredentials();
    const headers = this.getAuthHeaders('application/vnd.fmsstandard.com.vehiclepositions.v2.1+json');

    try {
      const res = await axios.get(`${baseUrl}/vehiclepositions?latestOnly=true`, {
        headers,
        timeout: 12000,
      });

      const positions = res.data?.VehiclePosition || [];
      return positions.map((p: any) => this.mapRawPosition(p));
    } catch (err: any) {
      if (err.response?.status === 404 || err.response?.status === 204) {
        return [];
      }
      throw err;
    }
  }

  /**
   * Consultar historial de posiciones de un día completo en Volvo rFMS v2.1 (starttime..stoptime UTC)
   */
  public async fetchHistoricalPositions(
    starttimeIso: string,
    stoptimeIso: string,
    vinFilter?: string
  ): Promise<VolvoVehiclePosition[]> {
    const { baseUrl } = this.getCredentials();
    const headers = this.getAuthHeaders('application/vnd.fmsstandard.com.vehiclepositions.v2.1+json');
    const collected: VolvoVehiclePosition[] = [];

    let nextUrl: string | null = `${baseUrl}/vehiclepositions?starttime=${encodeURIComponent(
      starttimeIso
    )}&stoptime=${encodeURIComponent(stoptimeIso)}&datetype=created`;
    if (vinFilter) {
      nextUrl += `&vin=${encodeURIComponent(vinFilter)}`;
    }

    const maxPages = 5;
    for (let page = 0; page < maxPages && nextUrl; page++) {
      try {
        if (page > 0) {
          await new Promise((r) => setTimeout(r, 1200));
        }
        const res: any = await axios.get(nextUrl, { headers, timeout: 15000 });
        const rawList: any[] =
          res.data?.VehiclePositionResponse?.VehiclePositions ||
          res.data?.VehiclePosition ||
          [];
        for (const p of rawList) {
          const mapped = this.mapRawPosition(p);
          if (
            (!vinFilter || mapped.vin === vinFilter) &&
            mapped.latitude &&
            mapped.longitude &&
            !isNaN(mapped.latitude) &&
            !isNaN(mapped.longitude)
          ) {
            collected.push(mapped);
          }
        }
        const more = Boolean(res.data?.MoreDataAvailable);
        const link = res.data?.MoreDataAvailableLink;
        if (more && link) {
          nextUrl = link.startsWith('http') ? link : `${baseUrl}${link.startsWith('/') ? '' : '/'}${link}`;
        } else {
          nextUrl = null;
        }
      } catch (err: any) {
        if (err.response?.status === 404 || err.response?.status === 204) {
          break;
        }
        throw err;
      }
    }

    return collected;
  }

  /**
   * Sincronizar y guardar en PostgreSQL el historial completo de posiciones de una cisterna para una fecha (YYYY-MM-DD hora Perú)
   */
  public async syncHistoricalPositionsForDate(
    cisternaId: number,
    vin: string,
    placa: string,
    fechaIso: string,
    force = false
  ): Promise<{ fetched: number; inserted: number; cached: boolean }> {
    if (!this.isEnabled() || !vin) {
      return { fetched: 0, inserted: 0, cached: true };
    }

    const cacheKey = `${cisternaId}:${fechaIso}`;
    const lastSync = this.lastHistorySyncMap.get(cacheKey) || 0;
    const cooldownMs = 90 * 1000; // 90s para respetar rate-limiting de Volvo Connect
    if (!force && Date.now() - lastSync < cooldownMs) {
      return { fetched: 0, inserted: 0, cached: true };
    }

    // Convertir día calendario Perú (UTC-5) a ventana UTC exacta
    const startUtc = new Date(`${fechaIso}T00:00:00-05:00`).toISOString();
    const stopUtc = new Date(`${fechaIso}T23:59:59-05:00`).toISOString();

    const positions = await this.fetchHistoricalPositions(startUtc, stopUtc, vin);
    let inserted = 0;
    for (const pos of positions) {
      const ok = await this.savePositionToHistory(cisternaId, placa, pos).catch(() => false);
      if (ok) inserted++;
    }

    this.lastHistorySyncMap.set(cacheKey, Date.now());
    return { fetched: positions.length, inserted, cached: false };
  }

  /**
   * Sincronizar flota y coordenadas satelitales con PostgreSQL de AguaTrack
   */
  public async syncWithDatabase(): Promise<{
    vehiclesSynced: number;
    positionsUpdated: number;
    details: Array<{ placa: string; vin: string; lat?: number; lng?: number; estado: string }>;
  }> {
    if (!this.isEnabled()) {
      return { vehiclesSynced: 0, positionsUpdated: 0, details: [] };
    }

    try {
      // 1. Obtener lista oficial de camiones de la cuenta Volvo
      const vehicles = await this.fetchVehicles();
      const details: Array<{ placa: string; vin: string; lat?: number; lng?: number; estado: string }> = [];

      // 2. Solo actualizar metadatos en cisternas existentes (NO auto-insertar vehículos eliminados o no autorizados)
      for (const v of vehicles) {
        if (v.vin) {
          await query(
            `UPDATE cisternas 
             SET enlace_gps_tracking = COALESCE(enlace_gps_tracking, 'https://volvoconnect.com/')
             WHERE codigo_gps = $1;`,
            [v.vin]
          ).catch(() => {});
        }
      }

      // Pausa prudente para respetar el rate-limiting de Volvo (mínimo 1.5s entre llamadas)
      await new Promise(resolve => setTimeout(resolve, 1800));

      // 3. Consultar posiciones GPS en tiempo real
      let positionsUpdated = 0;
      try {
        const positions = await this.fetchFleetPositions();
        for (const pos of positions) {
          if (!pos.latitude || !pos.longitude || isNaN(pos.latitude) || isNaN(pos.longitude)) {
            continue;
          }

          const directTrackingUrl = pos.vin === '93KPYM0D2SE201041'
            ? 'https://volvoconnect.com/positioning/vehicle/63291F0ED416BF59C15D338F3B425CA4'
            : 'https://volvoconnect.com/';

          const updateRes = await query(
            `UPDATE cisternas
             SET latitud_actual = $1,
                 longitud_actual = $2,
                 ultima_actualizacion_gps = $3,
                 enlace_gps_tracking = $5
             WHERE codigo_gps = $4 OR placa = $4
             RETURNING id, placa;`,
            [pos.latitude, pos.longitude, pos.timestamp, pos.vin, directTrackingUrl]
          );

          if (updateRes.rows.length > 0) {
            const cisRow = updateRes.rows[0];
            positionsUpdated++;
            // Guardar también en el historial permanente de posiciones GPS
            await this.savePositionToHistory(cisRow.id, cisRow.placa, pos).catch(() => {});
            details.push({
              placa: cisRow.placa,
              vin: pos.vin,
              lat: pos.latitude,
              lng: pos.longitude,
              estado: 'GPS Actualizado',
            });
          }
        }
      } catch (posErr: any) {
        console.warn('⚠️ [Volvo Connect] Consulta de posiciones en espera:', posErr.message);
        this.lastError = posErr.message;
      }

      this.lastSyncTime = new Date().toISOString();
      this.lastError = null;

      console.log(`📡 [Volvo Connect] Sincronización exitosa: ${vehicles.length} vehículos validados, ${positionsUpdated} posiciones GPS actualizadas.`);

      return {
        vehiclesSynced: vehicles.length,
        positionsUpdated,
        details,
      };
    } catch (err: any) {
      this.lastError = err.message || 'Error en sincronización con Volvo Connect';
      console.warn('⚠️ [Volvo Connect] Error de sincronización:', this.lastError);
      throw err;
    }
  }

  /**
   * Iniciar temporizador de sincronización en segundo plano (cada 2 minutos)
   */
  public startBackgroundSync(intervalMs = 120000) {
    if (!this.isEnabled()) {
      console.log('ℹ️ [Volvo Connect] Integración deshabilitada en configuración (.env).');
      return;
    }

    console.log(`🛰️ [Volvo Connect] Demonio de telemetría activo (Frecuencia: ${intervalMs / 1000}s).`);

    // Primera sincronización
    this.syncWithDatabase().catch(() => {});

    // Temporizador continuo
    this.intervalTimer = setInterval(() => {
      this.syncWithDatabase().catch(() => {});
    }, intervalMs);
  }

  public stopBackgroundSync() {
    if (this.intervalTimer) {
      clearInterval(this.intervalTimer);
      this.intervalTimer = null;
    }
  }
}

export const volvoConnectService = new VolvoConnectService();
export default volvoConnectService;
