import { query, withTransaction } from '../db';
import * as xlsx from 'xlsx';

export interface MesPresupuestoRow {
  id: number;
  anio: number;
  mes: string;
  mes_numero: number;
  programado: number;
  comprometido: number;
  girado: number;
  saldo_pendiente: number;
  pct_comprometido: number;
  pct_girado: number;
  notas?: string | null;
  updated_at?: string;
  updated_by?: string;
}

export interface PartidaPresupuestoRow {
  id: number;
  anio: number;
  codigo_partida?: string | null;
  partida: string;
  unidad: string;
  cantidad: number;
  costo_unitario: number;
  programado: number;
  devengado: number;
  girado: number;
  saldo_disponible: number;
  pct_ejecutado: number;
  estado: string;
  created_at?: string;
  updated_at?: string;
}

export interface ResumenPresupuesto {
  anio: number;
  total_programado: number;
  total_comprometido: number;
  total_devengado: number;
  total_girado: number;
  saldo_por_ejecutar: number;
  pct_comprometido: number;
  pct_devengado: number;
  pct_girado: number;
  meses: MesPresupuestoRow[];
  partidas: PartidaPresupuestoRow[];
}

export const ensurePresupuestoSchema = async () => {
  try {
    // 1. Tabla de Ejecución Mensual
    await query(`
      CREATE TABLE IF NOT EXISTS presupuesto_mensual (
        id SERIAL PRIMARY KEY,
        anio INT NOT NULL DEFAULT 2026,
        mes VARCHAR(30) NOT NULL,
        mes_numero INT NOT NULL,
        programado NUMERIC(14,2) NOT NULL DEFAULT 0.00,
        comprometido NUMERIC(14,2) NOT NULL DEFAULT 0.00,
        girado NUMERIC(14,2) NOT NULL DEFAULT 0.00,
        notas TEXT,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_by VARCHAR(150) DEFAULT 'SISTEMA',
        CONSTRAINT uq_presupuesto_anio_mes UNIQUE (anio, mes_numero)
      );
    `);

    // 2. Tabla de Partidas Específicas del Convenio
    await query(`
      CREATE TABLE IF NOT EXISTS presupuesto_partidas (
        id SERIAL PRIMARY KEY,
        anio INT NOT NULL DEFAULT 2026,
        codigo_partida VARCHAR(50),
        partida VARCHAR(255) NOT NULL,
        unidad VARCHAR(30) DEFAULT 'meses',
        cantidad NUMERIC(10,2) DEFAULT 1,
        costo_unitario NUMERIC(14,2) DEFAULT 0,
        programado NUMERIC(14,2) NOT NULL DEFAULT 0.00,
        devengado NUMERIC(14,2) NOT NULL DEFAULT 0.00,
        girado NUMERIC(14,2) NOT NULL DEFAULT 0.00,
        estado VARCHAR(50) DEFAULT 'EN_EJECUCION',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_by VARCHAR(150) DEFAULT 'SISTEMA'
      );
    `);

    // Auto-seed si la tabla mensual está vacía (Montos oficiales brindados por EPS Moyobamba 2026)
    const countRes = await query('SELECT COUNT(*) as count FROM presupuesto_mensual WHERE anio = 2026');
    if (parseInt(countRes.rows[0].count, 10) === 0) {
      await query(`
        INSERT INTO presupuesto_mensual (anio, mes, mes_numero, programado, comprometido, girado, notas)
        VALUES 
          (2026, 'ENERO', 1, 0.00, 0.00, 0.00, 'Sin asignación programada'),
          (2026, 'FEBRERO', 2, 0.00, 0.00, 0.00, 'Sin asignación programada'),
          (2026, 'MARZO', 3, 62370.16, 0.00, 0.00, 'Programación oficial EPS Moyobamba'),
          (2026, 'ABRIL', 4, 53023.19, 0.00, 0.00, 'Programación oficial EPS Moyobamba'),
          (2026, 'MAYO', 5, 54489.96, 4000.00, 0.00, 'Ejecución oficial EPS Moyobamba'),
          (2026, 'JUNIO', 6, 53023.19, 4000.00, 8000.00, 'Ejecución oficial EPS Moyobamba'),
          (2026, 'JULIO', 7, 94489.96, 4000.00, 0.00, 'Ejecución oficial EPS Moyobamba'),
          (2026, 'AGOSTO', 8, 54489.96, 9005.75, 4000.00, 'Ejecución oficial EPS Moyobamba'),
          (2026, 'SETIEMBRE', 9, 53023.19, 64624.89, 8200.00, 'Ejecución oficial EPS Moyobamba'),
          (2026, 'OCTUBRE', 10, 54489.96, 61129.14, 31825.00, 'Ejecución oficial EPS Moyobamba'),
          (2026, 'NOVIEMBRE', 11, 53023.19, 52622.45, 90276.00, 'Ejecución oficial EPS Moyobamba'),
          (2026, 'DICIEMBRE', 12, 54489.96, 0.00, 0.00, 'Programación oficial EPS Moyobamba')
        ON CONFLICT DO NOTHING;
      `);
    }

    // Sincronización única e idempotente de los montos oficiales 2026 brindados por EPS Moyobamba
    // (Se ejecuta una sola vez en BD existentes sin afectar entregas_agua ni ediciones manuales posteriores)
    try {
      const syncFlag = await query(
        `SELECT valor FROM configuracion_sistema WHERE clave = 'PRESUPUESTO_2026_EPS_OFICIAL_V1' LIMIT 1`
      );
      if (syncFlag.rows.length === 0 || syncFlag.rows[0].valor !== '1') {
        await query(`
          INSERT INTO presupuesto_mensual (anio, mes, mes_numero, programado, comprometido, girado, notas, updated_by)
          VALUES
            (2026, 'ENERO', 1, 0.00, 0.00, 0.00, 'Sin asignación programada', 'EPS_OFICIAL_2026'),
            (2026, 'FEBRERO', 2, 0.00, 0.00, 0.00, 'Sin asignación programada', 'EPS_OFICIAL_2026'),
            (2026, 'MARZO', 3, 62370.16, 0.00, 0.00, 'Programación oficial EPS Moyobamba', 'EPS_OFICIAL_2026'),
            (2026, 'ABRIL', 4, 53023.19, 0.00, 0.00, 'Programación oficial EPS Moyobamba', 'EPS_OFICIAL_2026'),
            (2026, 'MAYO', 5, 54489.96, 4000.00, 0.00, 'Ejecución oficial EPS Moyobamba', 'EPS_OFICIAL_2026'),
            (2026, 'JUNIO', 6, 53023.19, 4000.00, 8000.00, 'Ejecución oficial EPS Moyobamba', 'EPS_OFICIAL_2026'),
            (2026, 'JULIO', 7, 94489.96, 4000.00, 0.00, 'Ejecución oficial EPS Moyobamba', 'EPS_OFICIAL_2026'),
            (2026, 'AGOSTO', 8, 54489.96, 9005.75, 4000.00, 'Ejecución oficial EPS Moyobamba', 'EPS_OFICIAL_2026'),
            (2026, 'SETIEMBRE', 9, 53023.19, 64624.89, 8200.00, 'Ejecución oficial EPS Moyobamba', 'EPS_OFICIAL_2026'),
            (2026, 'OCTUBRE', 10, 54489.96, 61129.14, 31825.00, 'Ejecución oficial EPS Moyobamba', 'EPS_OFICIAL_2026'),
            (2026, 'NOVIEMBRE', 11, 53023.19, 52622.45, 90276.00, 'Ejecución oficial EPS Moyobamba', 'EPS_OFICIAL_2026'),
            (2026, 'DICIEMBRE', 12, 54489.96, 0.00, 0.00, 'Programación oficial EPS Moyobamba', 'EPS_OFICIAL_2026')
          ON CONFLICT (anio, mes_numero) DO UPDATE SET
            mes = EXCLUDED.mes,
            programado = EXCLUDED.programado,
            comprometido = EXCLUDED.comprometido,
            girado = EXCLUDED.girado,
            notas = EXCLUDED.notas,
            updated_at = CURRENT_TIMESTAMP,
            updated_by = 'EPS_OFICIAL_2026';
        `);
        await query(`
          INSERT INTO configuracion_sistema (clave, valor, descripcion, unidad, categoria)
          VALUES ('PRESUPUESTO_2026_EPS_OFICIAL_V1', '1', 'Sincronización de cuadro oficial mensual EPS Moyobamba 2026', 'flag', 'PRESUPUESTO')
          ON CONFLICT (clave) DO UPDATE SET valor = '1', updated_at = CURRENT_TIMESTAMP;
        `);
      }
    } catch (syncErr) {
      console.warn('Aviso sincronizando presupuesto oficial EPS 2026:', syncErr);
    }

    // Sincronización única de partida Gastos de personal al 16/12/2026 (S/ 38,500 -> Total Devengado S/ 142,301)
    try {
      const partFlag = await query(
        `SELECT valor FROM configuracion_sistema WHERE clave = 'PRESUPUESTO_PARTIDAS_2026_16DIC_V1' LIMIT 1`
      );
      if (partFlag.rows.length === 0 || partFlag.rows[0].valor !== '1') {
        await query(`
          UPDATE presupuesto_partidas
          SET devengado = 38500.00,
              girado = 38500.00,
              updated_at = CURRENT_TIMESTAMP,
              updated_by = 'MATRIZ_16_12_2026'
          WHERE anio = 2026
            AND (LOWER(partida) LIKE '%gastos de personal%' OR codigo_partida = '2.3.2.1.2');
        `);
        await query(`
          INSERT INTO configuracion_sistema (clave, valor, descripcion, unidad, categoria)
          VALUES ('PRESUPUESTO_PARTIDAS_2026_16DIC_V1', '1', 'Sincronización Gastos de personal S/ 38,500 (Matriz 16/12/2026)', 'flag', 'PRESUPUESTO')
          ON CONFLICT (clave) DO UPDATE SET valor = '1', updated_at = CURRENT_TIMESTAMP;
        `);
      }
    } catch (partErr) {
      console.warn('Aviso sincronizando partidas 16/12/2026:', partErr);
    }

    // Auto-seed si la tabla de partidas está vacía (Datos oficiales Matriz Quincenal al 30/11/2026)
    const countPartidas = await query('SELECT COUNT(*) as count FROM presupuesto_partidas WHERE anio = 2026');
    if (parseInt(countPartidas.rows[0].count, 10) === 0) {
      await query(`
        INSERT INTO presupuesto_partidas (anio, codigo_partida, partida, unidad, cantidad, costo_unitario, programado, devengado, girado, estado)
        VALUES 
          (2026, '2.3.2.7.11', 'Alquiler de camión cisterna y equipos :', 'M3', 6777.90, 64.00, 433785.60, 0.00, 0.00, 'EN_EJECUCION'),
          (2026, '2.3.2.1.2', 'Gastos de personal:', 'glb', 10.00, 8000.00, 80000.00, 38500.00, 38500.00, 'EN_EJECUCION'),
          (2026, '2.3.1.3.1', 'Combustible y lubricante', 'mensual', 0.00, 0.00, 0.00, 0.00, 0.00, 'NO_APLICA'),
          (2026, '2.3.1.99.1', 'Mantenimiento y reparación de Maq. y Equipo', 'glb', 0.00, 0.00, 0.00, 0.00, 0.00, 'NO_APLICA'),
          (2026, '2.3.1.99.2', 'Repuestos, accesorios e insumos químicos', 'caja', 3.00, 1500.00, 4500.00, 4200.00, 4200.00, 'EN_EJECUCION'),
          (2026, '2.3.2.6.3', 'Gastos administrativos', 'glb', 1.00, 51700.00, 51700.00, 97765.00, 97765.00, 'EN_EJECUCION'),
          (2026, '2.3.2.2.4', 'Equipos de protección personal (EPP)', 'glb', 1.00, 1880.20, 1880.20, 1836.00, 1836.00, 'EN_EJECUCION'),
          (2026, '2.3.2.9.1', 'Costo de producción de agua', 'm3', 6777.90, 2.22, 15046.94, 0.00, 0.00, 'EN_EJECUCION')
        ON CONFLICT DO NOTHING;
      `);
    }
  } catch (err) {
    console.error('Error en ensurePresupuestoSchema:', err);
  }
};

/**
 * Obtener consolidado completo de Ejecución Presupuestal
 */
export const getEjecucionPresupuestal = async (anio: number = 2026): Promise<ResumenPresupuesto> => {
  await ensurePresupuestoSchema();

  // 1. Obtener meses
  const mesesRes = await query(
    `SELECT id, anio, mes, mes_numero, programado, comprometido, girado, notas, updated_at, updated_by
     FROM presupuesto_mensual
     WHERE anio = $1
     ORDER BY mes_numero ASC`,
    [anio]
  );

  let totalProgramado = 0;
  let totalComprometido = 0;
  let totalGirado = 0;

  const meses: MesPresupuestoRow[] = mesesRes.rows.map((r: any) => {
    const prog = parseFloat(r.programado) || 0;
    const comp = parseFloat(r.comprometido) || 0;
    const gir = parseFloat(r.girado) || 0;
    const saldo = Math.max(0, prog - comp);
    const pctComp = prog > 0 ? Number(((comp / prog) * 100).toFixed(1)) : 0;
    const pctGir = prog > 0 ? Number(((gir / prog) * 100).toFixed(1)) : 0;

    totalProgramado += prog;
    totalComprometido += comp;
    totalGirado += gir;

    return {
      id: r.id,
      anio: r.anio,
      mes: r.mes,
      mes_numero: r.mes_numero,
      programado: prog,
      comprometido: comp,
      girado: gir,
      saldo_pendiente: Number(saldo.toFixed(2)),
      pct_comprometido: pctComp,
      pct_girado: pctGir,
      notas: r.notas,
      updated_at: r.updated_at,
      updated_by: r.updated_by,
    };
  });

  // 2. Obtener partidas
  const partidasRes = await query(
    `SELECT id, anio, codigo_partida, partida, unidad, cantidad, costo_unitario, programado, devengado, girado, estado, created_at, updated_at
     FROM presupuesto_partidas
     WHERE anio = $1
     ORDER BY id ASC`,
    [anio]
  );

  const partidas: PartidaPresupuestoRow[] = partidasRes.rows.map((r: any) => {
    const prog = parseFloat(r.programado) || 0;
    const dev = parseFloat(r.devengado) || 0;
    const gir = parseFloat(r.girado) || 0;
    const saldo = Math.max(0, prog - dev);
    const pct = prog > 0 ? Number(((dev / prog) * 100).toFixed(1)) : 0;

    return {
      id: r.id,
      anio: r.anio,
      codigo_partida: r.codigo_partida,
      partida: r.partida,
      unidad: r.unidad || 'meses',
      cantidad: parseFloat(r.cantidad) || 1,
      costo_unitario: parseFloat(r.costo_unitario) || 0,
      programado: prog,
      devengado: dev,
      girado: gir,
      saldo_disponible: Number(saldo.toFixed(2)),
      pct_ejecutado: pct,
      estado: r.estado || 'EN_EJECUCION',
      created_at: r.created_at,
      updated_at: r.updated_at,
    };
  });

  const totalPartidasProg = partidas.reduce((acc, p) => acc + p.programado, 0);
  const totalPartidasDev = Number(partidas.reduce((acc, p) => acc + p.devengado, 0).toFixed(2));
  totalProgramado = totalProgramado > 0 ? Number(totalProgramado.toFixed(2)) : Number(totalPartidasProg.toFixed(2));
  totalComprometido = Number(totalComprometido.toFixed(2));
  totalGirado = Number(totalGirado.toFixed(2));
  const totalDevengado = totalGirado > 0 ? totalGirado : totalPartidasDev;
  const saldoPorEjecutar = Math.max(0, Number((totalProgramado - totalDevengado).toFixed(2)));
  const pctComprometido = totalProgramado > 0 ? Number(((totalComprometido / totalProgramado) * 100).toFixed(1)) : 0;
  const pctDevengado = totalProgramado > 0 ? Number(((totalDevengado / totalProgramado) * 100).toFixed(1)) : 0;
  const pctGirado = totalProgramado > 0 ? Number(((totalGirado / totalProgramado) * 100).toFixed(1)) : 0;

  return {
    anio,
    total_programado: totalProgramado,
    total_comprometido: totalComprometido,
    total_devengado: totalDevengado,
    total_girado: totalGirado,
    saldo_por_ejecutar: saldoPorEjecutar,
    pct_comprometido: pctComprometido,
    pct_devengado: pctDevengado,
    pct_girado: pctGirado,
    meses,
    partidas,
  };
};

/**
 * CRUD MES: Crear nuevo mes
 */
export const createMesPresupuesto = async (
  data: {
    anio: number;
    mes: string;
    mes_numero: number;
    programado: number;
    comprometido?: number;
    girado?: number;
    notas?: string;
  },
  userEmail: string = 'ADMIN'
) => {
  await ensurePresupuestoSchema();

  const res = await query(
    `INSERT INTO presupuesto_mensual (anio, mes, mes_numero, programado, comprometido, girado, notas, updated_at, updated_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, CURRENT_TIMESTAMP, $8)
     RETURNING *`,
    [
      data.anio || 2026,
      String(data.mes).trim().toUpperCase(),
      Number(data.mes_numero),
      Math.max(0, Number(data.programado) || 0),
      Math.max(0, Number(data.comprometido) || 0),
      Math.max(0, Number(data.girado) || 0),
      data.notas || null,
      userEmail,
    ]
  );

  return res.rows[0];
};

/**
 * CRUD MES: Actualizar mes existente
 */
export const updateMesPresupuesto = async (
  id: number,
  data: {
    programado?: number;
    comprometido?: number;
    girado?: number;
    notas?: string;
    mes?: string;
  },
  userEmail: string = 'ADMIN'
) => {
  await ensurePresupuestoSchema();

  const updates: string[] = ['updated_at = CURRENT_TIMESTAMP', `updated_by = '${userEmail}'`];
  const values: any[] = [];

  if (data.programado !== undefined) {
    values.push(Math.max(0, Number(data.programado) || 0));
    updates.push(`programado = $${values.length}`);
  }
  if (data.comprometido !== undefined) {
    values.push(Math.max(0, Number(data.comprometido) || 0));
    updates.push(`comprometido = $${values.length}`);
  }
  if (data.girado !== undefined) {
    values.push(Math.max(0, Number(data.girado) || 0));
    updates.push(`girado = $${values.length}`);
  }
  if (data.notas !== undefined) {
    values.push(data.notas);
    updates.push(`notas = $${values.length}`);
  }
  if (data.mes !== undefined) {
    values.push(String(data.mes).trim().toUpperCase());
    updates.push(`mes = $${values.length}`);
  }

  values.push(id);
  const sql = `
    UPDATE presupuesto_mensual
    SET ${updates.join(', ')}
    WHERE id = $${values.length}
    RETURNING *;
  `;

  const res = await query(sql, values);
  return res.rows[0];
};

/**
 * CRUD MES: Eliminar mes
 */
export const deleteMesPresupuesto = async (id: number) => {
  await ensurePresupuestoSchema();
  const res = await query('DELETE FROM presupuesto_mensual WHERE id = $1 RETURNING id, mes, anio', [id]);
  return res.rows[0];
};

/**
 * CRUD PARTIDA: Crear partida de gasto
 */
export const createPartidaPresupuesto = async (
  data: {
    anio?: number;
    codigo_partida?: string;
    partida: string;
    unidad?: string;
    cantidad?: number;
    costo_unitario?: number;
    programado: number;
    devengado?: number;
    girado?: number;
    estado?: string;
  },
  userEmail: string = 'ADMIN'
) => {
  await ensurePresupuestoSchema();

  const res = await query(
    `INSERT INTO presupuesto_partidas 
     (anio, codigo_partida, partida, unidad, cantidad, costo_unitario, programado, devengado, girado, estado, updated_at, updated_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, CURRENT_TIMESTAMP, $11)
     RETURNING *`,
    [
      data.anio || 2026,
      data.codigo_partida || null,
      String(data.partida).trim(),
      data.unidad || 'meses',
      Math.max(0, Number(data.cantidad) || 1),
      Math.max(0, Number(data.costo_unitario) || 0),
      Math.max(0, Number(data.programado) || 0),
      Math.max(0, Number(data.devengado) || 0),
      Math.max(0, Number(data.girado) || 0),
      data.estado || 'EN_EJECUCION',
      userEmail,
    ]
  );

  return res.rows[0];
};

/**
 * CRUD PARTIDA: Actualizar partida de gasto
 */
export const updatePartidaPresupuesto = async (
  id: number,
  data: Partial<PartidaPresupuestoRow>,
  userEmail: string = 'ADMIN'
) => {
  await ensurePresupuestoSchema();

  const updates: string[] = ['updated_at = CURRENT_TIMESTAMP', `updated_by = '${userEmail}'`];
  const values: any[] = [];

  if (data.partida !== undefined) {
    values.push(String(data.partida).trim());
    updates.push(`partida = $${values.length}`);
  }
  if (data.codigo_partida !== undefined) {
    values.push(data.codigo_partida ? String(data.codigo_partida).trim() : null);
    updates.push(`codigo_partida = $${values.length}`);
  }
  if (data.unidad !== undefined) {
    values.push(String(data.unidad).trim());
    updates.push(`unidad = $${values.length}`);
  }
  if (data.cantidad !== undefined) {
    values.push(Math.max(0, Number(data.cantidad) || 0));
    updates.push(`cantidad = $${values.length}`);
  }
  if (data.costo_unitario !== undefined) {
    values.push(Math.max(0, Number(data.costo_unitario) || 0));
    updates.push(`costo_unitario = $${values.length}`);
  }
  if (data.programado !== undefined) {
    values.push(Math.max(0, Number(data.programado) || 0));
    updates.push(`programado = $${values.length}`);
  }
  if (data.devengado !== undefined) {
    values.push(Math.max(0, Number(data.devengado) || 0));
    updates.push(`devengado = $${values.length}`);
  }
  if (data.girado !== undefined) {
    values.push(Math.max(0, Number(data.girado) || 0));
    updates.push(`girado = $${values.length}`);
  }
  if (data.estado !== undefined) {
    values.push(String(data.estado).trim().toUpperCase());
    updates.push(`estado = $${values.length}`);
  }

  values.push(id);
  const sql = `
    UPDATE presupuesto_partidas
    SET ${updates.join(', ')}
    WHERE id = $${values.length}
    RETURNING *;
  `;

  const res = await query(sql, values);
  return res.rows[0];
};

/**
 * CRUD PARTIDA: Eliminar partida
 */
export const deletePartidaPresupuesto = async (id: number) => {
  await ensurePresupuestoSchema();
  const res = await query('DELETE FROM presupuesto_partidas WHERE id = $1 RETURNING id, partida', [id]);
  return res.rows[0];
};

/**
 * Restablecer valores predeterminados del Convenio PNSU
 */
export const restablecerDefaultsPresupuesto = async (anio: number = 2026, userEmail: string = 'ADMIN') => {
  await ensurePresupuestoSchema();
  await query('DELETE FROM presupuesto_mensual WHERE anio = $1', [anio]);
  await query('DELETE FROM presupuesto_partidas WHERE anio = $1', [anio]);
  await ensurePresupuestoSchema();
  return await getEjecucionPresupuestal(anio);
};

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
  updated_at?: string;
}

export interface MatrizConvenioConfig {
  id?: number;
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
  updated_at?: string;
}

export const ensureMatrizPnsuSchema = async () => {
  await query(`
    CREATE TABLE IF NOT EXISTS matriz_convenio_config (
      id SERIAL PRIMARY KEY,
      anio INT NOT NULL UNIQUE DEFAULT 2026,
      meta_convenio_m3 NUMERIC(12,2) NOT NULL DEFAULT 6777.90,
      plazo_ejecucion VARCHAR(80) DEFAULT '8 meses (MAY-JUL; AGO-DIC)',
      num_camiones INT DEFAULT 1,
      num_zonas INT DEFAULT 6,
      modalidad VARCHAR(60) DEFAULT 'TERCERIZADA',
      fecha_inicio VARCHAR(20) DEFAULT '2026-08-31',
      fecha_corte VARCHAR(20) DEFAULT '2026-11-30',
      surtidor_nombre VARCHAR(150) DEFAULT 'PTAP San Mateo',
      surtidor_ubicacion VARCHAR(200) DEFAULT 'Sector Operacional 2 – San Mateo',
      surtidor_coord_x VARCHAR(40) DEFAULT '-76.972879',
      surtidor_coord_y VARCHAR(40) DEFAULT '-6.071229',
      actividad_operativa TEXT DEFAULT 'Meta 228. Actividad Operativa: AOI00108502201 TRANSFERENCIA PARA FINANCIAR LA DISTRIBUCIÓN DE AGUA POTABLE MEDIANTE CAMIONES CISTERNA EN ZONAS DEL ÁMBITO URBANO (EPS MOYOBAMBA S.A.) - Recursos Ordinarios.',
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_by VARCHAR(150) DEFAULT 'SISTEMA'
    );
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS matriz_volumen_poblacion (
      id SERIAL PRIMARY KEY,
      anio INT NOT NULL DEFAULT 2026,
      mes_numero INT NOT NULL,
      mes VARCHAR(30) NOT NULL,
      sector VARCHAR(180) NOT NULL,
      coord_x VARCHAR(40),
      coord_y VARCHAR(40),
      meta_m3 NUMERIC(12,2) NOT NULL DEFAULT 0.00,
      ejecutado_m3 NUMERIC(12,2) NOT NULL DEFAULT 0.00,
      hab_programados INT NOT NULL DEFAULT 0,
      hab_atendidos INT NOT NULL DEFAULT 0,
      notas TEXT,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_by VARCHAR(150) DEFAULT 'SISTEMA',
      CONSTRAINT uq_matriz_vol_anio_mes_sector UNIQUE (anio, mes_numero, sector)
    );
  `);

  const cfgCount = await query('SELECT COUNT(*) as count FROM matriz_convenio_config WHERE anio = 2026');
  if (parseInt(cfgCount.rows[0].count, 10) === 0) {
    await query(`INSERT INTO matriz_convenio_config (anio) VALUES (2026) ON CONFLICT DO NOTHING;`);
  }

  const volCount = await query('SELECT COUNT(*) as count FROM matriz_volumen_poblacion WHERE anio = 2026');
  if (parseInt(volCount.rows[0].count, 10) === 0) {
    await query(`
      INSERT INTO matriz_volumen_poblacion (anio, mes_numero, mes, sector, coord_x, coord_y, meta_m3, ejecutado_m3, hab_programados, hab_atendidos, notas)
      VALUES
        (2026, 8, 'AGOSTO', 'Zona 18M AA.HH Sol de Indañe', '-76.999416', '-6.017905', 223.20, 2.80, 144, 56, 'Matriz 30/11/2026'),
        (2026, 8, 'AGOSTO', 'Zona 18M Sector Santiago de los 8 Valles', '-76.999771', '-6.014156', 136.40, 2.75, 88, 55, 'Matriz 30/11/2026'),
        (2026, 8, 'AGOSTO', 'AA.HH San Borja', '-76.994000', '-6.006800', 29.45, 0.55, 19, 11, 'Matriz 30/11/2026'),
        (2026, 8, 'AGOSTO', 'AA.HH San Lorenzo', '-76.936500', '-6.052200', 37.20, 0.25, 24, 5, 'Matriz 30/11/2026'),
        (2026, 8, 'AGOSTO', 'URB Los Eucaliptos', '-76.990462', '-6.039319', 108.50, 1.60, 70, 32, 'Matriz 30/11/2026'),
        (2026, 8, 'AGOSTO', 'URB. Las Brisas del Mayo', '-76.973760', '-6.074017', 151.90, 5.00, 98, 100, 'Matriz 30/11/2026'),

        (2026, 9, 'SETIEMBRE', 'Zona 18M AA.HH Sol de Indañe', '-76.999416', '-6.017905', 216.00, 170.10, 144, 116, 'Matriz 30/11/2026'),
        (2026, 9, 'SETIEMBRE', 'Zona 18M Sector Santiago de los 8 Valles', '-76.999771', '-6.014156', 132.00, 161.60, 88, 116, 'Matriz 30/11/2026'),
        (2026, 9, 'SETIEMBRE', 'AA.HH San Borja', '-76.994000', '-6.006800', 28.50, 24.00, 19, 16, 'Matriz 30/11/2026'),
        (2026, 9, 'SETIEMBRE', 'AA.HH San Lorenzo', '-76.936500', '-6.052200', 36.00, 0.00, 24, 0, 'Matriz 30/11/2026'),
        (2026, 9, 'SETIEMBRE', 'URB Los Eucaliptos', '-76.990462', '-6.039319', 105.00, 95.50, 70, 67, 'Matriz 30/11/2026'),
        (2026, 9, 'SETIEMBRE', 'URB. Las Brisas del Mayo', '-76.973760', '-6.074017', 147.00, 196.50, 98, 131, 'Matriz 30/11/2026'),

        (2026, 10, 'OCTUBRE', 'Zona 18M AA.HH Sol de Indañe', '-76.999416', '-6.017905', 223.20, 177.70, 144, 119, 'Matriz 30/11/2026'),
        (2026, 10, 'OCTUBRE', 'Zona 18M Sector Santiago de los 8 Valles', '-76.999771', '-6.014156', 136.40, 175.85, 88, 115, 'Matriz 30/11/2026'),
        (2026, 10, 'OCTUBRE', 'AA.HH San Borja', '-76.994000', '-6.006800', 29.45, 24.80, 19, 16, 'Matriz 30/11/2026'),
        (2026, 10, 'OCTUBRE', 'AA.HH San Lorenzo', '-76.936500', '-6.052200', 37.20, 0.00, 24, 0, 'Matriz 30/11/2026'),
        (2026, 10, 'OCTUBRE', 'URB Los Eucaliptos', '-76.990462', '-6.039319', 108.50, 106.95, 70, 74, 'Matriz 30/11/2026'),
        (2026, 10, 'OCTUBRE', 'URB. Las Brisas del Mayo', '-76.973760', '-6.074017', 151.90, 203.05, 98, 131, 'Matriz 30/11/2026'),

        (2026, 11, 'NOVIEMBRE', 'Zona 18M AA.HH Sol de Indañe', '-76.999416', '-6.017905', 216.00, 190.40, 144, 134, 'Matriz 30/11/2026'),
        (2026, 11, 'NOVIEMBRE', 'Zona 18M Sector Santiago de los 8 Valles', '-76.999771', '-6.014156', 132.00, 164.10, 88, 110, 'Matriz 30/11/2026'),
        (2026, 11, 'NOVIEMBRE', 'AA.HH San Borja', '-76.994000', '-6.006800', 28.50, 33.00, 19, 22, 'Matriz 30/11/2026'),
        (2026, 11, 'NOVIEMBRE', 'AA.HH San Lorenzo', '-76.936500', '-6.052200', 36.00, 0.00, 24, 0, 'Matriz 30/11/2026'),
        (2026, 11, 'NOVIEMBRE', 'URB Los Eucaliptos', '-76.990462', '-6.039319', 105.00, 111.70, 70, 77, 'Matriz 30/11/2026'),
        (2026, 11, 'NOVIEMBRE', 'URB. Las Brisas del Mayo', '-76.973760', '-6.074017', 147.00, 196.50, 98, 131, 'Matriz 30/11/2026')
      ON CONFLICT DO NOTHING;
    `);
  }
};

export const getMatrizConvenioConfig = async (anio: number = 2026): Promise<MatrizConvenioConfig> => {
  await ensureMatrizPnsuSchema();
  const res = await query('SELECT * FROM matriz_convenio_config WHERE anio = $1 LIMIT 1', [anio]);
  const r = res.rows[0];
  return {
    id: r?.id,
    anio: r?.anio ?? anio,
    meta_convenio_m3: parseFloat(r?.meta_convenio_m3) || 6777.9,
    plazo_ejecucion: r?.plazo_ejecucion || (anio === 2026 ? '8 meses (MAY-JUL; AGO-DIC)' : '12 meses (ENE-DIC)'),
    num_camiones: Number(r?.num_camiones) || 1,
    num_zonas: Number(r?.num_zonas) || 6,
    modalidad: r?.modalidad || 'TERCERIZADA',
    fecha_inicio: r?.fecha_inicio || (anio === 2026 ? '2026-08-31' : `${anio}-01-01`),
    fecha_corte: r?.fecha_corte || (anio === 2026 ? '2026-11-30' : `${anio}-01-01`),
    surtidor_nombre: r?.surtidor_nombre || 'PTAP San Mateo',
    surtidor_ubicacion: r?.surtidor_ubicacion || 'Sector Operacional 2 – San Mateo',
    surtidor_coord_x: r?.surtidor_coord_x || '-76.972879',
    surtidor_coord_y: r?.surtidor_coord_y || '-6.071229',
    actividad_operativa:
      r?.actividad_operativa ||
      `Meta 228 (${anio}). TRANSFERENCIA PARA FINANCIAR LA DISTRIBUCIÓN DE AGUA POTABLE MEDIANTE CAMIONES CISTERNA EN ZONAS DEL ÁMBITO URBANO (EPS MOYOBAMBA S.A.) - Recursos Ordinarios.`,
    updated_at: r?.updated_at,
  };
};

export const updateMatrizConvenioConfig = async (
  anio: number,
  data: Partial<MatrizConvenioConfig>,
  userEmail: string = 'ADMIN'
): Promise<MatrizConvenioConfig> => {
  await ensureMatrizPnsuSchema();
  const current = await getMatrizConvenioConfig(anio);
  const res = await query(
    `INSERT INTO matriz_convenio_config (
      anio, meta_convenio_m3, plazo_ejecucion, num_camiones, num_zonas, modalidad,
      fecha_inicio, fecha_corte, surtidor_nombre, surtidor_ubicacion, surtidor_coord_x, surtidor_coord_y,
      actividad_operativa, updated_at, updated_by
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,CURRENT_TIMESTAMP,$14)
    ON CONFLICT (anio) DO UPDATE SET
      meta_convenio_m3 = EXCLUDED.meta_convenio_m3,
      plazo_ejecucion = EXCLUDED.plazo_ejecucion,
      num_camiones = EXCLUDED.num_camiones,
      num_zonas = EXCLUDED.num_zonas,
      modalidad = EXCLUDED.modalidad,
      fecha_inicio = EXCLUDED.fecha_inicio,
      fecha_corte = EXCLUDED.fecha_corte,
      surtidor_nombre = EXCLUDED.surtidor_nombre,
      surtidor_ubicacion = EXCLUDED.surtidor_ubicacion,
      surtidor_coord_x = EXCLUDED.surtidor_coord_x,
      surtidor_coord_y = EXCLUDED.surtidor_coord_y,
      actividad_operativa = EXCLUDED.actividad_operativa,
      updated_at = CURRENT_TIMESTAMP,
      updated_by = EXCLUDED.updated_by
    RETURNING *;`,
    [
      anio,
      data.meta_convenio_m3 !== undefined ? Number(data.meta_convenio_m3) : current.meta_convenio_m3,
      data.plazo_ejecucion ?? current.plazo_ejecucion,
      data.num_camiones !== undefined ? Number(data.num_camiones) : current.num_camiones,
      data.num_zonas !== undefined ? Number(data.num_zonas) : current.num_zonas,
      data.modalidad ?? current.modalidad,
      data.fecha_inicio ?? current.fecha_inicio,
      data.fecha_corte ?? current.fecha_corte,
      data.surtidor_nombre ?? current.surtidor_nombre,
      data.surtidor_ubicacion ?? current.surtidor_ubicacion,
      data.surtidor_coord_x ?? current.surtidor_coord_x,
      data.surtidor_coord_y ?? current.surtidor_coord_y,
      data.actividad_operativa ?? current.actividad_operativa,
      userEmail,
    ]
  );
  return { ...res.rows[0], meta_convenio_m3: parseFloat(res.rows[0].meta_convenio_m3) || 6777.9 };
};

export const getMatrizVolumenes = async (anio: number = 2026): Promise<MatrizVolumenRow[]> => {
  await ensureMatrizPnsuSchema();
  const res = await query(
    `SELECT * FROM matriz_volumen_poblacion WHERE anio = $1 ORDER BY mes_numero DESC, sector ASC`,
    [anio]
  );
  return res.rows.map((r: any) => ({
    id: r.id,
    anio: r.anio,
    mes_numero: Number(r.mes_numero),
    mes: r.mes,
    sector: r.sector,
    coord_x: r.coord_x,
    coord_y: r.coord_y,
    meta_m3: parseFloat(r.meta_m3) || 0,
    ejecutado_m3: parseFloat(r.ejecutado_m3) || 0,
    hab_programados: Number(r.hab_programados) || 0,
    hab_atendidos: Number(r.hab_atendidos) || 0,
    notas: r.notas,
    updated_at: r.updated_at,
  }));
};

export const upsertMatrizVolumen = async (
  data: {
    id?: number;
    anio?: number;
    mes_numero: number;
    mes: string;
    sector: string;
    coord_x?: string;
    coord_y?: string;
    meta_m3: number;
    ejecutado_m3: number;
    hab_programados: number;
    hab_atendidos: number;
    notas?: string;
  },
  userEmail: string = 'ADMIN'
): Promise<MatrizVolumenRow> => {
  await ensureMatrizPnsuSchema();
  const anio = data.anio || 2026;
  if (data.id) {
    const res = await query(
      `UPDATE matriz_volumen_poblacion
       SET mes_numero = $1, mes = $2, sector = $3, coord_x = $4, coord_y = $5,
           meta_m3 = $6, ejecutado_m3 = $7, hab_programados = $8, hab_atendidos = $9,
           notas = $10, updated_at = CURRENT_TIMESTAMP, updated_by = $11
       WHERE id = $12
       RETURNING *;`,
      [
        Number(data.mes_numero),
        String(data.mes).toUpperCase().trim(),
        String(data.sector).trim(),
        data.coord_x || null,
        data.coord_y || null,
        Math.max(0, Number(data.meta_m3) || 0),
        Math.max(0, Number(data.ejecutado_m3) || 0),
        Math.max(0, Math.round(Number(data.hab_programados) || 0)),
        Math.max(0, Math.round(Number(data.hab_atendidos) || 0)),
        data.notas || null,
        userEmail,
        data.id,
      ]
    );
    const r = res.rows[0];
    return { ...r, meta_m3: parseFloat(r.meta_m3) || 0, ejecutado_m3: parseFloat(r.ejecutado_m3) || 0 };
  }

  const res = await query(
    `INSERT INTO matriz_volumen_poblacion
      (anio, mes_numero, mes, sector, coord_x, coord_y, meta_m3, ejecutado_m3, hab_programados, hab_atendidos, notas, updated_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
     ON CONFLICT (anio, mes_numero, sector) DO UPDATE SET
       coord_x = EXCLUDED.coord_x,
       coord_y = EXCLUDED.coord_y,
       meta_m3 = EXCLUDED.meta_m3,
       ejecutado_m3 = EXCLUDED.ejecutado_m3,
       hab_programados = EXCLUDED.hab_programados,
       hab_atendidos = EXCLUDED.hab_atendidos,
       notas = EXCLUDED.notas,
       updated_at = CURRENT_TIMESTAMP,
       updated_by = EXCLUDED.updated_by
     RETURNING *;`,
    [
      anio,
      Number(data.mes_numero),
      String(data.mes).toUpperCase().trim(),
      String(data.sector).trim(),
      data.coord_x || null,
      data.coord_y || null,
      Math.max(0, Number(data.meta_m3) || 0),
      Math.max(0, Number(data.ejecutado_m3) || 0),
      Math.max(0, Math.round(Number(data.hab_programados) || 0)),
      Math.max(0, Math.round(Number(data.hab_atendidos) || 0)),
      data.notas || null,
      userEmail,
    ]
  );
  const r = res.rows[0];
  return { ...r, meta_m3: parseFloat(r.meta_m3) || 0, ejecutado_m3: parseFloat(r.ejecutado_m3) || 0 };
};

export const deleteMatrizVolumen = async (id: number) => {
  await ensureMatrizPnsuSchema();
  const res = await query('DELETE FROM matriz_volumen_poblacion WHERE id = $1 RETURNING id, sector, mes', [id]);
  return res.rows[0];
};

/**
 * Importar Matriz Quincenal PNSU (.xlsx):
 * Extrae automáticamente la sección INDICADOR: EJECUCIÓN PRESUPUESTAL (SOLES)
 * para actualizar presupuesto_partidas y presupuesto_mensual (ENE-DIC),
 * y retorna además el resumen de volumen y población leído de la matriz.
 */
export const importarMatrizQuincenalExcel = async (
  fileBuffer: Buffer,
  anio: number = 2026,
  userEmail: string = 'ADMIN'
) => {
  await ensurePresupuestoSchema();

  const wb = xlsx.read(fileBuffer, { type: 'buffer' });
  const sheetName = wb.SheetNames[0];
  if (!sheetName) {
    throw new Error('El archivo Excel no contiene hojas válidas.');
  }

  const rows: any[][] = xlsx.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, defval: '' });

  const toNum = (val: any): number => {
    if (typeof val === 'number' && !isNaN(val)) return val;
    const cleaned = String(val ?? '').replace(/[^0-9.-]/g, '');
    const parsed = parseFloat(cleaned);
    return isNaN(parsed) ? 0 : parsed;
  };

  // 1. Buscar inicio de sección de Ejecución Presupuestal
  let presHeaderRowIdx = -1;
  let volTotalM3 = 0;
  let volMetaM3 = 0;
  let poblacionAtendida = 0;

  for (let i = 0; i < rows.length; i++) {
    const c0 = String(rows[i]?.[0] || '').toUpperCase().trim();
    if (c0.includes('INDICADOR: VOLUMEN DE AGUA')) {
      // Buscar fila TOTAL siguiente de volumen
      for (let j = i + 1; j < Math.min(rows.length, i + 15); j++) {
        if (String(rows[j]?.[0] || '').toUpperCase().trim() === 'TOTAL') {
          volMetaM3 = Number(toNum(rows[j][18]).toFixed(2));
          volTotalM3 = Number(toNum(rows[j][31]).toFixed(2));
          break;
        }
      }
    }
    if (c0.includes('INDICADOR: POBLACIÓN ATENDIDA') || c0.includes('INDICADOR: POBLACION ATENDIDA')) {
      for (let j = i + 1; j < Math.min(rows.length, i + 15); j++) {
        if (String(rows[j]?.[0] || '').toUpperCase().trim() === 'TOTAL') {
          poblacionAtendida = Math.round(toNum(rows[j][29]));
          break;
        }
      }
    }
    if (c0.includes('EJECUCIÓN PRESUPUESTAL') || c0.includes('EJECUCION PRESUPUESTAL')) {
      presHeaderRowIdx = i;
      break;
    }
  }

  if (presHeaderRowIdx === -1) {
    throw new Error('No se encontró la sección "INDICADOR: EJECUCIÓN PRESUPUESTAL (SOLES)" en el archivo Excel.');
  }

  // Encontrar la fila donde empiezan las columnas ENE..DIC (sub-header de presupuesto)
  let monthsSubHeaderIdx = -1;
  let progEneCol = 4;
  let devEneCol = 17;

  for (let i = presHeaderRowIdx + 1; i < Math.min(rows.length, presHeaderRowIdx + 6); i++) {
    const row = rows[i] || [];
    const eneIndices: number[] = [];
    for (let col = 0; col < row.length; col++) {
      if (String(row[col] || '').toUpperCase().trim() === 'ENE') {
        eneIndices.push(col);
      }
    }
    if (eneIndices.length >= 2) {
      monthsSubHeaderIdx = i;
      progEneCol = eneIndices[0];
      devEneCol = eneIndices[1];
      break;
    }
  }

  if (monthsSubHeaderIdx === -1) {
    throw new Error('No se detectó el encabezado mensual (ENE - DIC) de Ejecución Presupuestal en la matriz.');
  }

  const progTotalCol = progEneCol + 12;
  const devTotalCol = devEneCol + 12;

  const CODIGO_POR_PARTIDA: Array<{ match: string; codigo: string }> = [
    { match: 'alquiler', codigo: '2.3.2.7.11' },
    { match: 'personal', codigo: '2.3.2.1.2' },
    { match: 'combustible', codigo: '2.3.1.3.1' },
    { match: 'mantenimiento', codigo: '2.3.1.99.1' },
    { match: 'repuestos', codigo: '2.3.1.99.2' },
    { match: 'administrativo', codigo: '2.3.2.6.3' },
    { match: 'protecci', codigo: '2.3.2.2.4' },
    { match: 'producci', codigo: '2.3.2.9.1' },
  ];

  const partidasLeidas: Array<{
    codigo_partida: string | null;
    partida: string;
    unidad: string;
    costo_unitario: number;
    cantidad: number;
    programado: number;
    devengado: number;
    girado: number;
    estado: string;
  }> = [];

  let totalRow: any[] | null = null;

  for (let i = monthsSubHeaderIdx + 1; i < rows.length; i++) {
    const row = rows[i] || [];
    const nombre = String(row[0] || '').trim();
    if (!nombre) continue;

    const upper = nombre.toUpperCase();
    if (upper === 'TOTAL') {
      totalRow = row;
      break;
    }
    if (upper.startsWith('CATEGORÍAS DE GASTO') || upper.startsWith('CATEGORIAS DE GASTO')) {
      break;
    }

    const unidad = String(row[1] || 'glb').trim() || 'glb';
    const costoUnit = toNum(row[2]);
    const cantidad = toNum(row[3]);
    const programado = Number(toNum(row[progTotalCol]).toFixed(2));
    const devengado = Number(toNum(row[devTotalCol]).toFixed(2));

    const matchCod = CODIGO_POR_PARTIDA.find((c) => nombre.toLowerCase().includes(c.match));
    const estado =
      programado <= 0
        ? 'NO_APLICA'
        : devengado >= programado
        ? 'COMPLETADO'
        : devengado > 0
        ? 'EN_EJECUCION'
        : 'PROGRAMADO';

    partidasLeidas.push({
      codigo_partida: matchCod ? matchCod.codigo : null,
      partida: nombre,
      unidad,
      costo_unitario: Number(costoUnit.toFixed(2)),
      cantidad: Number(cantidad.toFixed(2)),
      programado,
      devengado,
      girado: devengado,
      estado,
    });
  }

  if (partidasLeidas.length === 0) {
    throw new Error('No se encontraron partidas presupuestales válidas en el archivo Excel.');
  }

  // Reemplazar partidas y actualizar meses de forma atómica (transacción SQL)
  const MESES_NOMBRES = [
    'ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO',
    'JULIO', 'AGOSTO', 'SETIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'
  ];

  let mesesActualizados = 0;
  await withTransaction(async (client) => {
    await client.query('DELETE FROM presupuesto_partidas WHERE anio = $1', [anio]);
    for (const p of partidasLeidas) {
      await client.query(
        `INSERT INTO presupuesto_partidas
          (anio, codigo_partida, partida, unidad, cantidad, costo_unitario, programado, devengado, girado, estado, updated_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [anio, p.codigo_partida, p.partida, p.unidad, p.cantidad, p.costo_unitario, p.programado, p.devengado, p.girado, p.estado, userEmail]
      );
    }

    if (totalRow) {
      for (let mIdx = 0; mIdx < 12; mIdx++) {
        const mesNum = mIdx + 1;
        const mesNombre = MESES_NOMBRES[mIdx];
        const progMes = Number(toNum(totalRow[progEneCol + mIdx]).toFixed(2));
        const devMes = Number(toNum(totalRow[devEneCol + mIdx]).toFixed(2));

        const existing = await client.query(
          'SELECT id, comprometido FROM presupuesto_mensual WHERE anio = $1 AND mes_numero = $2',
          [anio, mesNum]
        );

        if (existing.rows.length > 0) {
          const compActual = parseFloat(existing.rows[0].comprometido) || 0;
          const compFinal = Math.max(compActual, devMes);
          await client.query(
            `UPDATE presupuesto_mensual
             SET programado = $1, comprometido = $2, girado = $3, notas = $4, updated_at = CURRENT_TIMESTAMP, updated_by = $5
             WHERE id = $6`,
            [progMes, compFinal, devMes, 'Actualizado desde Matriz Quincenal (.xlsx)', userEmail, existing.rows[0].id]
          );
        } else {
          await client.query(
            `INSERT INTO presupuesto_mensual (anio, mes, mes_numero, programado, comprometido, girado, notas, updated_by)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
            [anio, mesNombre, mesNum, progMes, devMes, devMes, 'Importado desde Matriz Quincenal (.xlsx)', userEmail]
          );
        }
        mesesActualizados++;
      }
    }
  });

  const resumen = await getEjecucionPresupuestal(anio);

  return {
    resumen,
    importMeta: {
      partidasImportadas: partidasLeidas.length,
      mesesActualizados,
      volMetaM3,
      volTotalM3,
      poblacionAtendida,
      totalProgramado: resumen.total_programado,
      totalDevengado: resumen.total_devengado,
    },
  };
};
