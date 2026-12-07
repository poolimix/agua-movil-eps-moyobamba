import { query } from '../db';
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

    // Auto-seed si la tabla mensual está vacía (Datos oficiales Matriz Quincenal al 30/11/2026)
    const countRes = await query('SELECT COUNT(*) as count FROM presupuesto_mensual WHERE anio = 2026');
    if (parseInt(countRes.rows[0].count, 10) === 0) {
      await query(`
        INSERT INTO presupuesto_mensual (anio, mes, mes_numero, programado, comprometido, girado, notas)
        VALUES 
          (2026, 'ENERO', 1, 0.00, 0.00, 0.00, 'Sin asignación programada'),
          (2026, 'FEBRERO', 2, 0.00, 0.00, 0.00, 'Sin asignación programada'),
          (2026, 'MARZO', 3, 0.00, 0.00, 0.00, 'Inicio preparativo de convenio PNSU'),
          (2026, 'ABRIL', 4, 0.00, 0.00, 0.00, 'Fase administrativa y logística'),
          (2026, 'MAYO', 5, 4000.00, 4000.00, 0.00, 'Gastos iniciales de inspección de cisternas'),
          (2026, 'JUNIO', 6, 4000.00, 4000.00, 4000.00, 'Personal de campo (Matriz 30/11/2026)'),
          (2026, 'JULIO', 7, 4000.00, 4000.00, 4000.00, 'Personal de campo (Matriz 30/11/2026)'),
          (2026, 'AGOSTO', 8, 14051.78, 9005.75, 4000.00, 'Arranque oficial de rutas de distribución (31/08)'),
          (2026, 'SETIEMBRE', 9, 102791.68, 66460.89, 8200.00, 'Personal S/. 4,000 + Pastillas DPD S/. 4,200'),
          (2026, 'OCTUBRE', 10, 65645.84, 31825.00, 31825.00, 'Personal S/. 15,000 + Gastos Adm. S/. 16,825 (Matriz 30/11/2026)'),
          (2026, 'NOVIEMBRE', 11, 63791.68, 82776.00, 82776.00, 'Gastos Adm. S/. 80,940 + EPP S/. 1,836 (Matriz 30/11/2026)'),
          (2026, 'DICIEMBRE', 12, 65645.84, 0.00, 0.00, 'Cierre de ciclo anual convenio PNSU')
        ON CONFLICT DO NOTHING;
      `);
    }

    // Auto-seed si la tabla de partidas está vacía (Datos oficiales Matriz Quincenal al 30/11/2026)
    const countPartidas = await query('SELECT COUNT(*) as count FROM presupuesto_partidas WHERE anio = 2026');
    if (parseInt(countPartidas.rows[0].count, 10) === 0) {
      await query(`
        INSERT INTO presupuesto_partidas (anio, codigo_partida, partida, unidad, cantidad, costo_unitario, programado, devengado, girado, estado)
        VALUES 
          (2026, '2.3.2.7.11', 'Alquiler de camión cisterna y equipos :', 'M3', 6777.90, 64.00, 433785.60, 0.00, 0.00, 'EN_EJECUCION'),
          (2026, '2.3.2.1.2', 'Gastos de personal:', 'glb', 10.00, 8000.00, 80000.00, 31000.00, 31000.00, 'EN_EJECUCION'),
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
  const totalDevengado = Number(partidas.reduce((acc, p) => acc + p.devengado, 0).toFixed(2));
  const totalProgFinal = Math.max(totalProgramado, Number(totalPartidasProg.toFixed(2)));
  totalProgramado = totalProgFinal;
  totalComprometido = Number(totalComprometido.toFixed(2));
  totalGirado = Number(totalGirado.toFixed(2));
  const saldoPorEjecutar = Math.max(0, Number((totalProgramado - totalGirado).toFixed(2)));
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

  // Reemplazar partidas del año con las de la Matriz Quincenal
  await query('DELETE FROM presupuesto_partidas WHERE anio = $1', [anio]);
  for (const p of partidasLeidas) {
    await query(
      `INSERT INTO presupuesto_partidas
        (anio, codigo_partida, partida, unidad, cantidad, costo_unitario, programado, devengado, girado, estado, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [anio, p.codigo_partida, p.partida, p.unidad, p.cantidad, p.costo_unitario, p.programado, p.devengado, p.girado, p.estado, userEmail]
    );
  }

  // Actualizar presupuesto_mensual (12 meses) con los totales mensuales de la matriz
  const MESES_NOMBRES = [
    'ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO',
    'JULIO', 'AGOSTO', 'SETIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'
  ];

  let mesesActualizados = 0;
  if (totalRow) {
    for (let mIdx = 0; mIdx < 12; mIdx++) {
      const mesNum = mIdx + 1;
      const mesNombre = MESES_NOMBRES[mIdx];
      const progMes = Number(toNum(totalRow[progEneCol + mIdx]).toFixed(2));
      const devMes = Number(toNum(totalRow[devEneCol + mIdx]).toFixed(2));

      const existing = await query(
        'SELECT id, comprometido FROM presupuesto_mensual WHERE anio = $1 AND mes_numero = $2',
        [anio, mesNum]
      );

      if (existing.rows.length > 0) {
        const compActual = parseFloat(existing.rows[0].comprometido) || 0;
        const compFinal = Math.max(compActual, devMes);
        await query(
          `UPDATE presupuesto_mensual
           SET programado = $1, comprometido = $2, girado = $3, notas = $4, updated_at = CURRENT_TIMESTAMP, updated_by = $5
           WHERE id = $6`,
          [progMes, compFinal, devMes, 'Actualizado desde Matriz Quincenal (.xlsx)', userEmail, existing.rows[0].id]
        );
      } else {
        await query(
          `INSERT INTO presupuesto_mensual (anio, mes, mes_numero, programado, comprometido, girado, notas, updated_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [anio, mesNombre, mesNum, progMes, devMes, devMes, 'Importado desde Matriz Quincenal (.xlsx)', userEmail]
        );
      }
      mesesActualizados++;
    }
  }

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
