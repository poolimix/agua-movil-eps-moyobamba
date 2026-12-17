import * as xlsx from 'xlsx';

export interface EntregaBeneficiarioParsed {
  fecha: string; // YYYY-MM-DD
  sector: string;
  nombre: string;
  dni: string;
  habitantes: number;
  mz: string;
  lt: string;
  direccion: string;
  litros: number;
}

export interface ParseFormatoResult {
  formatoDetectado: 'ANEXO_2' | 'VOL_QUINCENAL' | 'VOL_RANGO_DIAS';
  anioDetectado: number;
  mesDetectado: number; // 1..12
  diaUnicoDetectado?: number;
  rangoDiasDetectado?: [number, number];
  sectoresDetectados: string[];
  entregas: EntregaBeneficiarioParsed[];
}

export const normalizarSectorFormato = (s: string): string => {
  const t = String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();
  if (t.includes('BRISA')) return 'BRISAS DEL MAYO';
  if (t.includes('EUCALIPT')) return 'LOS EUCALIPTOS';
  if (t.includes('INDANE') || t.includes('SOL')) return 'SOL DE INDAÑE';
  if (t.includes('SANTIAGO') || t.includes('SANTIGO') || t.includes('8 VALLE')) return 'SANTIAGO 8 VALLES';
  if (t.includes('BORJA')) return 'SAN BORJA';
  if (t.includes('LORENZO')) return 'SAN LORENZO';
  return String(s || '').trim().toUpperCase();
};

export const normalizarNombreClave = (s: string): string =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export const normalizarDniClave = (raw: any): string =>
  String(raw ?? '')
    .replace(/\.0+$/, '')
    .replace(/\D/g, '')
    .trim();

const parseNumeric = (v: any): number => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  const s = String(v ?? '').trim().replace(/,/g, '.');
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : 0;
};

const getDaysInMonth = (year: number, month: number): number =>
  new Date(year, month, 0).getDate();

const detectarPeriodo = (
  originalName: string,
  sheetName: string,
  rows: any[][]
): { anio: number; mes: number; diaUnico?: number; rangoDias?: [number, number] } => {
  const fname = String(originalName || '').toUpperCase();
  const sname = String(sheetName || '').toUpperCase();

  let anio = 2026;
  const yearMatch = fname.match(/(202\d)/);
  if (yearMatch) anio = parseInt(yearMatch[1], 10);

  // 1. Rango de fechas en nombre de archivo: 01-09_-_14-09_-_2026 o 01-09 al 14-09
  const rangeMatch = fname.match(/(\d{1,2})[-/](\d{1,2})\D+(\d{1,2})[-/](\d{1,2})/);
  if (rangeMatch) {
    const d1 = parseInt(rangeMatch[1], 10);
    const m1 = parseInt(rangeMatch[2], 10);
    const d2 = parseInt(rangeMatch[3], 10);
    if (m1 >= 1 && m1 <= 12 && d1 >= 1 && d1 <= 31 && d2 >= d1 && d2 <= 31) {
      if (entregas.length === 0) {
    throw new Error(
      `No se encontraron entregas con volumen > 0 en "${originalName}" (hoja: "${sheetName}", bloques detectados: ${blocks.length}, sectores: ${sectoresSet.size}). Si es el Padrón de Beneficiarios (ANEXO 1), súbelo en el módulo "Beneficiarios ➔ Importar Excel".`
    );
  }

  return { anio, mes: m1, rangoDias: [d1, d2] };
    }
  }

  // 2. Fecha única en nombre de archivo: 31-08-2026
  const singleDateMatch = fname.match(/(\d{1,2})[-/](\d{1,2})[-/](202\d)/);
  if (singleDateMatch) {
    const d = parseInt(singleDateMatch[1], 10);
    const m = parseInt(singleDateMatch[2], 10);
    const y = parseInt(singleDateMatch[3], 10);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      if (entregas.length === 0) {
    throw new Error(
      `No se encontraron entregas con volumen > 0 en "${originalName}" (hoja: "${sheetName}", bloques detectados: ${blocks.length}, sectores: ${sectoresSet.size}). Si es el Padrón de Beneficiarios (ANEXO 1), súbelo en el módulo "Beneficiarios ➔ Importar Excel".`
    );
  }

  return { anio: y, mes: m, diaUnico: d };
    }
  }

  // 3. Mes por texto en nombre de archivo (Sep, Oct, Nov, Ago, Dic...)
  const monthTokens: Array<[RegExp, number]> = [
    [/\bENE(RO)?\b/, 1],
    [/\bFEB(RERO)?\b/, 2],
    [/\bMAR(ZO)?\b/, 3],
    [/\bABR(IL)?\b/, 4],
    [/\bMAY(O)?\b/, 5],
    [/\bJUN(IO)?\b/, 6],
    [/\bJUL(IO)?\b/, 7],
    [/\bAGO(STO)?\b/, 8],
    [/\bSE[PT](IEMBRE|TIEMBRE)?\b/, 9],
    [/\bOCT(UBRE)?\b/, 10],
    [/\bNOV(IEMBRE)?\b/, 11],
    [/\bDIC(IEMBRE)?\b/, 12],
  ];
  const fnameClean = fname.replace(/[_\-.]+/g, ' ');
  for (const [rx, m] of monthTokens) {
    if (rx.test(fnameClean)) {
      if (entregas.length === 0) {
    throw new Error(
      `No se encontraron entregas con volumen > 0 en "${originalName}" (hoja: "${sheetName}", bloques detectados: ${blocks.length}, sectores: ${sectoresSet.size}). Si es el Padrón de Beneficiarios (ANEXO 1), súbelo en el módulo "Beneficiarios ➔ Importar Excel".`
    );
  }

  return { anio, mes: m };
    }
  }

  // 4. Fallback por nombre de hoja
  if (sname.includes('ANEXO 2')) {
    if (entregas.length === 0) {
    throw new Error(
      `No se encontraron entregas con volumen > 0 en "${originalName}" (hoja: "${sheetName}", bloques detectados: ${blocks.length}, sectores: ${sectoresSet.size}). Si es el Padrón de Beneficiarios (ANEXO 1), súbelo en el módulo "Beneficiarios ➔ Importar Excel".`
    );
  }

  return { anio, mes: 8, diaUnico: 31 };
  }

  // 5. Fallback por filas resumen al pie de la hoja
  const summaryMonthMap: Array<[string, number]> = [
    ['NOVIEMBRE', 11],
    ['OCTUBRE', 10],
    ['SETIEMBRE', 9],
    ['SEPTIEMBRE', 9],
    ['AGOSTO', 8],
    ['DICIEMBRE', 12],
  ];
  for (let r = Math.min(rows.length - 1, 140); r >= 55; r--) {
    const row = rows[r] || [];
    for (let c = 0; c < Math.min(row.length, 30); c++) {
      const txt = String(row[c] || '').toUpperCase();
      if (!txt) continue;
      for (const [label, m] of summaryMonthMap) {
        if (txt === label || txt.includes(`DE ${label.slice(0, 3)}`)) {
          if (entregas.length === 0) {
    throw new Error(
      `No se encontraron entregas con volumen > 0 en "${originalName}" (hoja: "${sheetName}", bloques detectados: ${blocks.length}, sectores: ${sectoresSet.size}). Si es el Padrón de Beneficiarios (ANEXO 1), súbelo en el módulo "Beneficiarios ➔ Importar Excel".`
    );
  }

  return { anio, mes: m };
        }
      }
    }
  }

  if (entregas.length === 0) {
    throw new Error(
      `No se encontraron entregas con volumen > 0 en "${originalName}" (hoja: "${sheetName}", bloques detectados: ${blocks.length}, sectores: ${sectoresSet.size}). Si es el Padrón de Beneficiarios (ANEXO 1), súbelo en el módulo "Beneficiarios ➔ Importar Excel".`
    );
  }

  return { anio, mes: new Date().getMonth() + 1 };
};

export const parsearFormatoBeneficiariosExcel = (
  buffer: Buffer,
  originalName: string,
  opts?: {
    anio?: number;
    mes?: number;
    diaUnico?: number;
    diaInicio?: number;
    diaFin?: number;
  }
): ParseFormatoResult => {
  const wb = xlsx.read(buffer, { type: 'buffer' });
  if (!wb.SheetNames || wb.SheetNames.length === 0) {
    throw new Error('El archivo Excel no contiene hojas válidas.');
  }

  // Detectar primero si es la Matriz del Convenio PNSU o Facturación por Sector (no formato de beneficiarios)
  const firstSheetGrid: any[][] = xlsx.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' }) as any[][];
  const firstSheetSample = firstSheetGrid
    .slice(0, 18)
    .flat()
    .map((x) =>
      String(x || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase()
    )
    .join(' ');
  if (firstSheetSample.includes('INDICADOR: VOLUMEN DE AGUA') || firstSheetSample.includes('EJECUCION PRESUPUESTAL')) {
    throw new Error(
      `El archivo "${originalName}" es la Matriz del Convenio PNSU. Súbelo en el módulo "Presupuesto ➔ Importar Matriz Quincenal" (no en Entregas por Beneficiario).`
    );
  }
  if (
    !firstSheetSample.includes('FORMATO DE ENTREGA') &&
    firstSheetSample.includes('DISTRIBUCI') &&
    firstSheetSample.includes('SECTORES')
  ) {
    throw new Error(
      `El archivo "${originalName}" es el resumen por sector (Facturación). Súbelo en la pestaña "📊 Por Sector (Facturación)".`
    );
  }

  // Buscar en TODAS las hojas del libro aquella que contenga "FORMATO DE ENTREGA DE AGUA" (o "JEFE DE FAMILIA")
  let sheetName = wb.SheetNames[0];
  let rows: any[][] = [];
  let hits: Array<{ r: number; c: number }> = [];

  const findHitsInRows = (grid: any[][], mode: 'FORMATO' | 'ZONA' | 'JEFE') => {
    const found: Array<{ r: number; c: number }> = [];
    for (let r = 0; r < grid.length; r++) {
      const row = grid[r] || [];
      for (let c = 0; c < row.length; c++) {
        const txt = String(row[c] || '')
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toUpperCase()
          .replace(/\s+/g, ' ')
          .trim();
        if (!txt) continue;
        if (mode === 'FORMATO' && txt.includes('FORMATO DE ENTREGA')) {
          found.push({ r, c });
        } else if (mode === 'ZONA' && txt.includes('ZONA DE DISTRIBUCI')) {
          found.push({ r: Math.max(0, r - 3), c: Math.max(0, c - 6) });
        } else if (mode === 'JEFE' && txt.includes('JEFE DE FAMILIA')) {
          found.push({ r: Math.max(0, r - 7), c: Math.max(0, c - 7) });
        }
      }
    }
    return found;
  };

  for (const mode of ['FORMATO', 'ZONA', 'JEFE'] as const) {
    for (const sName of wb.SheetNames) {
      const wsCandidate = wb.Sheets[sName];
      const grid: any[][] = xlsx.utils.sheet_to_json(wsCandidate, { header: 1, defval: '' }) as any[][];
      const candidateHits = findHitsInRows(grid, mode);
      if (candidateHits.length > 0) {
        sheetName = sName;
        rows = grid;
        hits = candidateHits;
        break;
      }
    }
    if (hits.length > 0) break;
  }

  if (hits.length === 0) {
    throw new Error(
      `No se encontró el formato de entrega por beneficiario en ninguna hoja del archivo "${originalName}" (hojas: ${wb.SheetNames.join(', ')}).`
    );
  }

  const detected = detectarPeriodo(originalName, sheetName, rows);
  const anio = opts?.anio && opts.anio >= 2020 && opts.anio <= 2035 ? opts.anio : detected.anio;
  const mes = opts?.mes && opts.mes >= 1 && opts.mes <= 12 ? opts.mes : detected.mes;
  const maxDiaMes = getDaysInMonth(anio, mes);

  // Determinar si los bloques son horizontales (lado a lado) o verticales (uno debajo del otro)
  const uniqueRows = new Set(hits.map((h) => h.r));
  const uniqueCols = new Set(hits.map((h) => h.c));
  const isHorizontal = uniqueCols.size > 1 && uniqueRows.size <= 2;

  interface BlockBounds {
    r: number;
    c: number;
    endRow: number;
    endCol: number;
  }

  const blocks: BlockBounds[] = [];
  if (isHorizontal) {
    const sorted = [...hits].sort((a, b) => a.c - b.c);
    for (let i = 0; i < sorted.length; i++) {
      const cur = sorted[i];
      const next = sorted[i + 1];
      blocks.push({
        r: cur.r,
        c: cur.c,
        endRow: rows.length,
        endCol: next ? next.c : (rows[cur.r]?.length || cur.c + 35) + 10,
      });
    }
  } else {
    const sorted = [...hits].sort((a, b) => a.r - b.r);
    for (let i = 0; i < sorted.length; i++) {
      const cur = sorted[i];
      const next = sorted[i + 1];
      blocks.push({
        r: cur.r,
        c: cur.c,
        endRow: next ? next.r : rows.length,
        endCol: 40,
      });
    }
  }

  let hasDayPairColumns = false;
  let hasTwoDayHeaderMarker = false;
  const sectoresSet = new Set<string>();
  const entregas: EntregaBeneficiarioParsed[] = [];

  for (const blk of blocks) {
    // 1. Buscar "Zona de distribución:" y marcador "DIAS" en cabecera del bloque
    let sectorRaw = '';
    for (let r = blk.r; r < Math.min(blk.r + 8, blk.endRow); r++) {
      const row = rows[r] || [];
      for (let c = blk.c; c < Math.min(blk.endCol, row.length); c++) {
        const val = String(row[c] || '').trim();
        const up = val.toUpperCase();
        if (up.includes('ZONA DE DISTRIBUCI')) {
          for (let k = c + 1; k < Math.min(blk.endCol, row.length); k++) {
            const nextVal = String(row[k] || '').trim();
            if (nextVal) {
              sectorRaw = nextVal;
              break;
            }
          }
        }
        if (up === 'DIAS' || up === 'DÍAS') {
          const prevNum = parseNumeric(row[c - 1]);
          if (prevNum === 2) hasTwoDayHeaderMarker = true;
        }
      }
    }
    const sector = normalizarSectorFormato(sectorRaw);
    if (!sector) continue;
    sectoresSet.add(sector);

    // 2. Buscar fila de encabezados de tabla (contiene "Jefe de familia" y "Agua otorgada")
    let headerRowIdx = -1;
    let colNombre = -1;
    let colDni = -1;
    let colMz = -1;
    let colLt = -1;
    let colDir = -1;
    const aguaCols: Array<{ colHab: number; colAgua: number }> = [];

    for (let r = blk.r + 3; r < Math.min(blk.r + 12, blk.endRow); r++) {
      const row = rows[r] || [];
      let foundJefe = -1;
      let foundDni = -1;
      const foundAgua: Array<{ colHab: number; colAgua: number }> = [];

      for (let c = blk.c; c < Math.min(blk.endCol, row.length); c++) {
        const up = String(row[c] || '').toUpperCase().trim();
        if (!up) continue;
        if (up.includes('JEFE DE FAMILIA')) foundJefe = c;
        if (up === 'DNI' || up.startsWith('DNI')) foundDni = c;
        if (up.includes('AGUA OTORGADA')) {
          const prevUp = String(row[c - 1] || '').toUpperCase();
          // En algunos bloques (ej. Los Eucaliptos), la cabecera "N° de habitantes" quedó vacía en las columnas 03-04..15-16,
          // pero la columna izquierda (c - 1) sigue siendo la de habitantes y lleva el encabezado de días ("03-04", etc.)
          const hasHabLeft =
            prevUp.includes('HABITANTE') ||
            (c - 1 > foundJefe && (prevUp === '' || !prevUp.includes('AGUA')));
          foundAgua.push({
            colHab: hasHabLeft ? c - 1 : -1,
            colAgua: c,
          });
        }
      }

      if (foundJefe !== -1 && foundAgua.length > 0) {
        headerRowIdx = r;
        colNombre = foundJefe;
        colDni = foundDni;
        aguaCols.push(...foundAgua);
        break;
      }
    }

    if (headerRowIdx === -1 || aguaCols.length === 0) continue;

    // Buscar sub-encabezados Mz / Lt / calle en headerRowIdx + 1
    const subRow = rows[headerRowIdx + 1] || [];
    for (let c = blk.c; c < Math.min(colNombre, subRow.length); c++) {
      const up = String(subRow[c] || '').toUpperCase().trim();
      if (up === 'MZ' || up.startsWith('MZ')) colMz = c;
      else if (up.includes('LT')) colLt = c;
      else if (up.includes('CALLE') || up.includes('DIRECCI')) colDir = c;
    }

    // 3. Detectar fila de rangos de días (ej. "01-02", "03-04", ..., "29-30", "31") en headerRowIdx + 2
    // Solo aplica cuando hay múltiples columnas de agua Y la celda de Jefe de familia en esa fila está vacía
    const dayLabelRowIdx = headerRowIdx + 2;
    const dayLabelRow = rows[dayLabelRowIdx] || [];
    const colDaySpecs: Array<{ colHab: number; colAgua: number; days: number[] }> = [];

    const isDayLabelRow =
      aguaCols.length > 1 && String(dayLabelRow[colNombre] || '').trim() === '';

    if (isDayLabelRow) {
      for (const ac of aguaCols) {
        const rawA = String(dayLabelRow[ac.colHab >= 0 ? ac.colHab : ac.colAgua] || '').trim();
        const rawB = String(dayLabelRow[ac.colAgua] || '').trim();
        const rawLabel = rawA || rawB;

        const pairMatch = rawLabel.match(/^(\d{1,2})\s*[-–]\s*(\d{1,2})$/);
        const singleMatch = rawLabel.match(/^(\d{1,2})$/);

        if (pairMatch) {
          const d1 = parseInt(pairMatch[1], 10);
          const d2 = parseInt(pairMatch[2], 10);
          if (d1 >= 1 && d1 <= 31 && d2 >= d1 && d2 <= 31) {
            const days: number[] = [];
            for (let d = d1; d <= d2; d++) {
              if (d <= maxDiaMes) days.push(d);
            }
            if (days.length > 0) {
              colDaySpecs.push({ colHab: ac.colHab, colAgua: ac.colAgua, days });
              hasDayPairColumns = true;
            }
          }
        } else if (singleMatch) {
          const d1 = parseInt(singleMatch[1], 10);
          if (d1 >= 1 && d1 <= maxDiaMes) {
            colDaySpecs.push({ colHab: ac.colHab, colAgua: ac.colAgua, days: [d1] });
            hasDayPairColumns = true;
          }
        }
      }
    }

    const dataStartRow = colDaySpecs.length > 0 ? dayLabelRowIdx + 1 : headerRowIdx + 2;

    // 4. Recorrer filas de beneficiarios del bloque
    let emptyStreak = 0;
    for (let r = dataStartRow; r < blk.endRow; r++) {
      const row = rows[r] || [];
      const firstCell = String(row[blk.c] || '').trim().toUpperCase();
      if (firstCell.startsWith('TOTAL') || firstCell.includes('RESUMEN')) break;

      const nombreRaw = String(row[colNombre] || '').trim();
      if (!nombreRaw) {
        emptyStreak++;
        if (emptyStreak >= 4) break;
        continue;
      }
      const nombreUp = nombreRaw.toUpperCase();
      if (
        nombreUp.startsWith('TOTAL') ||
        nombreUp.includes('JEFE DE FAMILIA') ||
        nombreUp.includes('FORMATO DE ENTREGA')
      ) {
        break;
      }
      emptyStreak = 0;

      const dni = colDni >= 0 ? normalizarDniClave(row[colDni]) : '';
      const mz = colMz >= 0 ? String(row[colMz] || '').trim() : '';
      const lt = colLt >= 0 ? String(row[colLt] || '').trim() : '';
      const dirRaw = colDir >= 0 ? String(row[colDir] || '').trim() : '';
      const direccion = dirRaw && dirRaw !== '-' ? dirRaw : sector;

      if (colDaySpecs.length > 0) {
        // Caso Quincenal (múltiples columnas de días 01-02, 03-04, ..., 31)
        for (const spec of colDaySpecs) {
          const litrosTotal = parseNumeric(row[spec.colAgua]);
          if (litrosTotal <= 0) continue;

          const habVal = spec.colHab >= 0 ? Math.round(parseNumeric(row[spec.colHab])) : 0;
          const habitantes = habVal > 0 ? habVal : Math.max(1, Math.round(litrosTotal / (50 * spec.days.length)));
          const litrosPorDia = Number((litrosTotal / spec.days.length).toFixed(2));

          for (const d of spec.days) {
            const fecha = `${anio}-${String(mes).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
            entregas.push({
              fecha,
              sector,
              nombre: nombreRaw,
              dni,
              habitantes,
              mz: mz === '-' ? '' : mz,
              lt: lt === '-' ? '' : lt,
              direccion,
              litros: litrosPorDia,
            });
          }
        }
      } else {
        // Caso 1 sola columna de Agua otorgada (ANEXO 2 día único O rango 01-14 Sep)
        const ac = aguaCols[0];
        const litrosCol = parseNumeric(row[ac.colAgua]);
        if (litrosCol <= 0) continue;

        const habVal = ac.colHab >= 0 ? Math.round(parseNumeric(row[ac.colHab])) : 0;

        const rangoInicio = opts?.diaInicio ?? detected.rangoDias?.[0];
        const rangoFin = opts?.diaFin ?? detected.rangoDias?.[1];

        if (rangoInicio && rangoFin && rangoFin > rangoInicio) {
          // Formato rango (ej. 01-14 Setiembre): la columna representa 2 días (hab * 50 * 2) si hay marcador "2 DIAS"
          const divisor = hasTwoDayHeaderMarker ? 2 : 1;
          const litrosPorDia = Number((litrosCol / divisor).toFixed(2));
          const habitantes = habVal > 0 ? habVal : Math.max(1, Math.round(litrosPorDia / 50));

          const dEnd = Math.min(rangoFin, maxDiaMes);
          for (let d = Math.max(1, rangoInicio); d <= dEnd; d++) {
            const fecha = `${anio}-${String(mes).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
            entregas.push({
              fecha,
              sector,
              nombre: nombreRaw,
              dni,
              habitantes,
              mz: mz === '-' ? '' : mz,
              lt: lt === '-' ? '' : lt,
              direccion,
              litros: litrosPorDia,
            });
          }
        } else {
          // Día único (ej. ANEXO 2 — 31 de Agosto)
          const dia = Math.min(opts?.diaUnico ?? detected.diaUnico ?? maxDiaMes, maxDiaMes);
          const habitantes = habVal > 0 ? habVal : Math.max(1, Math.round(litrosCol / 50));
          const fecha = `${anio}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
          entregas.push({
            fecha,
            sector,
            nombre: nombreRaw,
            dni,
            habitantes,
            mz: mz === '-' ? '' : mz,
            lt: lt === '-' ? '' : lt,
            direccion,
            litros: Number(litrosCol.toFixed(2)),
          });
        }
      }
    }
  }

  let formatoDetectado: 'ANEXO_2' | 'VOL_QUINCENAL' | 'VOL_RANGO_DIAS' = 'ANEXO_2';
  if (hasDayPairColumns) formatoDetectado = 'VOL_QUINCENAL';
  else if (detected.rangoDias || (opts?.diaInicio && opts?.diaFin && opts.diaFin > opts.diaInicio)) {
    formatoDetectado = 'VOL_RANGO_DIAS';
  }

  if (entregas.length === 0) {
    throw new Error(
      `No se encontraron entregas con volumen > 0 en "${originalName}" (hoja: "${sheetName}", bloques detectados: ${blocks.length}, sectores: ${sectoresSet.size}). Si es el Padrón de Beneficiarios (ANEXO 1), súbelo en el módulo "Beneficiarios ➔ Importar Excel".`
    );
  }

  return {
    formatoDetectado,
    anioDetectado: anio,
    mesDetectado: mes,
    diaUnicoDetectado:
      formatoDetectado === 'ANEXO_2' ? (opts?.diaUnico ?? detected.diaUnico ?? maxDiaMes) : undefined,
    rangoDiasDetectado:
      formatoDetectado === 'VOL_RANGO_DIAS'
        ? [opts?.diaInicio ?? detected.rangoDias?.[0] ?? 1, opts?.diaFin ?? detected.rangoDias?.[1] ?? 14]
        : undefined,
    sectoresDetectados: Array.from(sectoresSet),
    entregas,
  };
};
