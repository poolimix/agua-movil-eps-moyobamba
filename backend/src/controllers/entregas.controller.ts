import { Request, Response } from 'express';
import { query, withTransaction } from '../db';
import PDFDocument from 'pdfkit';
import * as xlsx from 'xlsx';
import fs from 'fs';
import path from 'path';
import { stampWatermarkOnImage, convertToWebp } from '../utils/watermark';
import {
  parsearFormatoBeneficiariosExcel,
  normalizarSectorFormato,
  normalizarNombreClave,
  normalizarDniClave,
} from '../services/formatoBeneficiariosParser.service';

export const getAllEntregas = async (req: Request, res: Response) => {
  try {
    const { page, limit, search, programacion_id, fecha } = req.query;

    let whereClauses: string[] = [];
    let params: any[] = [];

    if (search) {
      params.push(`%${String(search).trim()}%`);
      whereClauses.push(`(b.dni ILIKE $${params.length} OR b.nombres_apellidos ILIKE $${params.length} OR b.sector_aahh ILIKE $${params.length} OR e.local_id ILIKE $${params.length})`);
    }

    if (programacion_id) {
      params.push(programacion_id);
      whereClauses.push(`e.programacion_id = $${params.length}`);
    }

    if (fecha) {
      params.push(String(fecha).trim());
      whereClauses.push(`(COALESCE(e.fecha_asignada::text, '') LIKE $${params.length} || '%' OR TO_CHAR(e.fecha_hora, 'YYYY-MM-DD') = $${params.length} OR SUBSTRING(COALESCE(e.fecha_captura::text, '') FROM 1 FOR 10) = $${params.length})`);
    }

    const whereStr = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

    // Obtener placa por defecto una sola vez (evita subconsulta repetida por cada fila)
    const defaultCisternaRes = await query(
      `SELECT placa FROM cisternas WHERE estado = 'Activa' OR placa = 'CAT-849' ORDER BY id ASC LIMIT 1`
    ).catch(() => ({ rows: [] as any[] }));
    const defaultPlaca = String(defaultCisternaRes.rows[0]?.placa || 'CAT-849');

    // Proyección optimizada SIN firma_base64 (imágenes PNG en base64 pesaban varios MB en el listado)
    const selectFields = `
      e.id,
      e.local_id,
      e.lote_deposito_id,
      e.beneficiario_id,
      e.programacion_id,
      e.cisterna_id,
      e.conductor_id,
      e.cuota_programada,
      e.litros_entregados,
      e.saldo_pendiente,
      e.estado_entrega,
      e.observaciones_entrega,
      e.foto_url,
      e.latitud,
      e.longitud,
      e.precision_gps,
      e.fecha_hora,
      e.fecha_captura,
      e.dia_entrega,
      e.fecha_asignada,
      e.sincronizado,
      (e.firma_base64 IS NOT NULL AND e.firma_base64 LIKE 'data:image%') as tiene_firma,
      b.nombres_apellidos,
      b.dni,
      COALESCE(b.calle_direccion, b.direccion, '') as direccion,
      COALESCE(b.sector_aahh, b.sector, '') as sector,
      b.num_miembros,
      b.telefono,
      COALESCE(c.placa, pc.placa, $${params.length + 1}) as cisterna_placa,
      p.zona,
      p.fecha as fecha_programacion
    `;

    if (page || limit) {
      const pageNum = Math.max(1, parseInt(String(page), 10) || 1);
      const limitNum = Math.max(1, parseInt(String(limit), 10) || 20);
      const offset = (pageNum - 1) * limitNum;

      const countRes = await query(`
        SELECT COUNT(*) as total 
        FROM entregas_agua e
        LEFT JOIN beneficiarios b ON e.beneficiario_id = b.id
        ${whereStr}
      `, params);
      const total = parseInt(countRes.rows[0]?.total || '0', 10);

      const dataQuery = `
        SELECT ${selectFields}
        FROM entregas_agua e
        LEFT JOIN beneficiarios b ON e.beneficiario_id = b.id
        LEFT JOIN programaciones p ON e.programacion_id = p.id
        LEFT JOIN cisternas c ON e.cisterna_id = c.id
        LEFT JOIN cisternas pc ON p.cisterna_id = pc.id
        ${whereStr}
        ORDER BY e.fecha_hora DESC
        LIMIT $${params.length + 2} OFFSET $${params.length + 3}
      `;

      const result = await query(dataQuery, [...params, defaultPlaca, limitNum, offset]);

      return res.json({
        data: result.rows,
        pagination: {
          total,
          page: pageNum,
          limit: limitNum,
          totalPages: Math.ceil(total / limitNum),
        }
      });
    }

    const result = await query(`
      SELECT ${selectFields}
      FROM entregas_agua e
      LEFT JOIN beneficiarios b ON e.beneficiario_id = b.id
      LEFT JOIN programaciones p ON e.programacion_id = p.id
      LEFT JOIN cisternas c ON e.cisterna_id = c.id
      LEFT JOIN cisternas pc ON p.cisterna_id = pc.id
      ${whereStr}
      ORDER BY e.fecha_hora DESC
    `, [...params, defaultPlaca]);
    res.json(result.rows);
  } catch (error: any) {
    console.error('Error fetching entregas:', error);
    res.status(500).json({ message: 'Error fetching entregas', error: error.message });
  }
};

export const getFirmaEntrega = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const result = await query('SELECT id, firma_base64 FROM entregas_agua WHERE id = $1 LIMIT 1', [id]);
    if (result.rows.length === 0) {
      return res.status(404).json({ message: 'Entrega no encontrada.' });
    }
    res.json({ id: result.rows[0].id, firma_base64: result.rows[0].firma_base64 || null });
  } catch (error: any) {
    console.error('Error fetching firma entrega:', error);
    res.status(500).json({ message: 'Error al consultar firma', error: error.message });
  }
};

export const deleteEntrega = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    await query('DELETE FROM entregas_agua WHERE id = $1', [id]);
    res.json({ message: 'Entrega eliminada correctamente.' });
  } catch (error: any) {
    console.error('Error deleting entrega:', error);
    res.status(500).json({ message: 'Error al eliminar entrega', error: error.message });
  }
};

export const syncEntregas = async (req: Request, res: Response) => {
  try {
    const { entregas } = req.body;

    if (!Array.isArray(entregas) || entregas.length === 0) {
      return res.status(400).json({ message: 'No entregas to sync provided.' });
    }

    let syncedCount = 0;

    for (const entrega of entregas) {
      const {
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
        foto_evidencia,
        latitud,
        longitud,
        fecha_hora
      } = entrega;

      const finalLitros = parseFloat(litros_entregados || '50');
      const finalCuota = parseFloat(cuota_programada || finalLitros);
      const finalSaldo = parseFloat(saldo_pendiente !== undefined && saldo_pendiente !== null ? saldo_pendiente : Math.max(0, finalCuota - finalLitros));
      const finalEstado = estado_entrega || (finalSaldo > 0 ? 'PARCIAL' : 'COMPLETA');

      let resolvedCisternaId = cisterna_id || null;
      if (!resolvedCisternaId && programacion_id) {
        const pRes = await query('SELECT cisterna_id FROM programaciones WHERE id = $1', [programacion_id]);
        if (pRes.rows.length > 0 && pRes.rows[0].cisterna_id) {
          resolvedCisternaId = pRes.rows[0].cisterna_id;
        }
      }
      if (!resolvedCisternaId) {
        const cDef = await query(`SELECT id FROM cisternas WHERE estado = 'Activa' OR placa = 'CAT-849' ORDER BY id ASC LIMIT 1`);
        if (cDef.rows.length > 0) {
          resolvedCisternaId = cDef.rows[0].id;
        }
      }

      const insertQuery = `
        INSERT INTO entregas_agua (
          beneficiario_id, programacion_id, cisterna_id, conductor_id,
          cuota_programada, litros_entregados, saldo_pendiente, estado_entrega, observaciones_entrega,
          firma_base64, foto_evidencia, latitud, longitud, fecha_hora, sincronizado
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, 1)
      `;

      await query(insertQuery, [
        beneficiario_id,
        programacion_id,
        resolvedCisternaId,
        conductor_id || null,
        finalCuota,
        finalLitros,
        finalSaldo,
        finalEstado,
        observaciones_entrega || null,
        firma_base64 || null,
        foto_evidencia || null,
        latitud || null,
        longitud || null,
        fecha_hora || new Date()
      ]);
      
      syncedCount++;
    }

    res.status(200).json({ message: `Successfully synced ${syncedCount} entregas.`, syncedCount });
  } catch (error: any) {
    console.error('Error syncing entregas:', error);
    res.status(500).json({ message: 'Internal server error', error: error.message });
  }
};

export const generarActaPdf = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;

    const result = await query(`
      SELECT 
        e.*, 
        b.nombres_apellidos, 
        b.dni, 
        COALESCE(b.mz, '-') as mz,
        COALESCE(b.lt, '-') as lote,
        COALESCE(b.calle_direccion, b.direccion, 'No especificada') as direccion, 
        COALESCE(b.sector_aahh, b.sector, 'Moyobamba') as sector, 
        COALESCE(b.num_miembros, 1) as num_miembros, 
        b.telefono,
        p.zona, 
        p.fecha as fecha_programacion,
        c.placa as cisterna_placa,
        COALESCE(c.capacidad_m3, 15) as cisterna_capacidad_m3,
        CONCAT(cond.nombres, ' ', cond.apellidos) as conductor_nombre,
        CONCAT(ayud.nombres, ' ', ayud.apellidos) as supervisor_nombre
      FROM entregas_agua e
      LEFT JOIN beneficiarios b ON e.beneficiario_id = b.id
      LEFT JOIN programaciones p ON e.programacion_id = p.id
      LEFT JOIN cisternas c ON p.cisterna_id = c.id
      LEFT JOIN personal_operativo cond ON p.conductor_id = cond.id
      LEFT JOIN personal_operativo ayud ON p.ayudante_id = ayud.id
      WHERE e.id = $1
    `, [id]);

    if (result.rows.length === 0) {
      return res.status(404).json({ message: 'Entrega no encontrada' });
    }

    const entrega = result.rows[0];
    const doc = new PDFDocument({ margin: 36, size: 'A4' });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="Acta_Entrega_${entrega.dni || entrega.id}.pdf"`);

    doc.pipe(res);

    // Header Institucional PNSU / VIVIENDA / EPS MOYOBAMBA
    doc.fontSize(7.5).fillColor('#475569').text('PERÚ • Ministerio de Vivienda, Construcción y Saneamiento • Viceministerio de Construcción y Saneamiento • Programa Nacional de Saneamiento Urbano (PNSU)', { align: 'center' });
    doc.fontSize(8.5).font('Helvetica-Bold').fillColor('#0284c7').text('EMPRESA PRESTADORA DE SERVICIOS DE SANEAMIENTO — EPS MOYOBAMBA S.A.', { align: 'center' });
    doc.fontSize(7.5).font('Helvetica').fillColor('#334155').text('CONVENIO N° 023-2026/VIVIENDA/VMCS/PNSU/DE — R.M. N° 357-2025-VIVIENDA', { align: 'center' });
    doc.moveDown(0.4);

    // Titulo Oficial Anexo Página 16
    doc.rect(36, doc.y, 523, 20).fill('#0f172a');
    doc.fillColor('#FFFFFF').fontSize(10.5).font('Helvetica-Bold').text(
      'FORMATO DE ENTREGA DE AGUA A POBLACIÓN',
      36, doc.y - 15, { align: 'center' }
    );
    doc.fillColor('#000000');
    doc.moveDown(0.8);

    // Cuadro de Metadatos de la Unidad y Operación (Pág. 16)
    const metaY = doc.y;
    doc.rect(36, metaY, 523, 62).stroke('#94a3b8');
    doc.fontSize(8).font('Helvetica');

    // Fila 1
    doc.font('Helvetica-Bold').text('Cap. de camión cisterna (m³):', 42, metaY + 6)
       .font('Helvetica').text(`${entrega.cisterna_capacidad_m3} m³`, 170, metaY + 6);
    doc.font('Helvetica-Bold').text('Placa:', 310, metaY + 6)
       .font('Helvetica').text(`${entrega.cisterna_placa || 'EGM-845'}`, 350, metaY + 6);

    // Fila 2
    doc.font('Helvetica-Bold').text('Región:', 42, metaY + 20)
       .font('Helvetica').text('San Martín', 170, metaY + 20);
    doc.font('Helvetica-Bold').text('Distrito / Provincia:', 310, metaY + 20)
       .font('Helvetica').text('Moyobamba / Moyobamba', 400, metaY + 20);

    // Fila 3
    doc.font('Helvetica-Bold').text('Zona de distribución:', 42, metaY + 34)
       .font('Helvetica').text(`${entrega.sector || 'Sol de Indañe'}`, 170, metaY + 34);
    doc.font('Helvetica-Bold').text('Fecha de Entrega:', 310, metaY + 34)
       .font('Helvetica').text(new Date(entrega.fecha_hora).toLocaleDateString('es-PE'), 400, metaY + 34);

    // Fila 4
    doc.font('Helvetica-Bold').text('N.A. Conductor:', 42, metaY + 48)
       .font('Helvetica').text(`${entrega.conductor_nombre || 'Conductor Asignado'}`, 170, metaY + 48);
    doc.font('Helvetica-Bold').text('N.A. Supervisor:', 310, metaY + 48)
       .font('Helvetica').text(`${entrega.supervisor_nombre || 'Ing. Supervisor de Campo'}`, 400, metaY + 48);

    doc.y = metaY + 70;

    // Tabla Oficial de Entrega a Beneficiario (Pág. 16)
    const tableY = doc.y;
    doc.rect(36, tableY, 523, 18).fill('#f1f5f9').stroke('#94a3b8');
    doc.fontSize(7).font('Helvetica-Bold').fillColor('#1e293b');

    doc.text('N°', 40, tableY + 5, { width: 18, align: 'center' });
    doc.text('Mz', 60, tableY + 5, { width: 22, align: 'center' });
    doc.text('Lote', 84, tableY + 5, { width: 24, align: 'center' });
    doc.text('Calle / Dirección / Predio', 110, tableY + 5, { width: 140 });
    doc.text('Jefe de Familia', 252, tableY + 5, { width: 110 });
    doc.text('Hab.', 364, tableY + 5, { width: 22, align: 'center' });
    doc.text('Agua (L)', 388, tableY + 5, { width: 42, align: 'center' });
    doc.text('DNI', 432, tableY + 5, { width: 44, align: 'center' });
    doc.text('Estado', 478, tableY + 5, { width: 78, align: 'center' });

    // Fila de datos
    const rowY = tableY + 18;
    const cuotaTotal = Number(entrega.cuota_programada || entrega.litros_entregados);
    const entregados = Number(entrega.litros_entregados);
    const saldo = Number(entrega.saldo_pendiente || 0);
    const esParcial = entrega.estado_entrega === 'PARCIAL' || saldo > 0;

    doc.rect(36, rowY, 523, 24).stroke('#cbd5e1');
    doc.fontSize(7.5).font('Helvetica').fillColor('#0f172a');

    doc.text(`1`, 40, rowY + 7, { width: 18, align: 'center' });
    doc.text(`${entrega.mz || '-'}`, 60, rowY + 7, { width: 22, align: 'center' });
    doc.text(`${entrega.lote || '-'}`, 84, rowY + 7, { width: 24, align: 'center' });
    doc.text(`${entrega.direccion}`, 110, rowY + 7, { width: 140 });
    doc.font('Helvetica-Bold').text(`${entrega.nombres_apellidos}`, 252, rowY + 7, { width: 110 }).font('Helvetica');
    doc.text(`${entrega.num_miembros}`, 364, rowY + 7, { width: 22, align: 'center' });
    doc.font('Helvetica-Bold').text(`${entregados} L`, 388, rowY + 7, { width: 42, align: 'center' }).font('Helvetica');
    doc.text(`${entrega.dni}`, 432, rowY + 7, { width: 44, align: 'center' });
    doc.font('Helvetica-Bold').fillColor(esParcial ? '#b45309' : '#15803d')
       .text(esParcial ? `PARCIAL (-${saldo}L)` : 'COMPLETO', 478, rowY + 7, { width: 78, align: 'center' })
       .fillColor('#000000').font('Helvetica');

    doc.y = rowY + 34;

    // Sección de Evidencia Fotográfica y Telemetría GPS
    const evY = doc.y;
    doc.rect(36, evY, 523, 115).stroke('#cbd5e1');
    doc.fontSize(8.5).font('Helvetica-Bold').fillColor('#0284c7').text('VERIFICACIÓN TÉCNICA Y GEOLOCALIZACIÓN SATELITAL (GPS)', 42, evY + 8);
    doc.fontSize(7.5).font('Helvetica').fillColor('#334155');

    doc.text(`• Coordenadas GPS del punto de entrega: Latitud ${entrega.latitud || '-6.03417'}, Longitud ${entrega.longitud || '-76.97139'}`, 42, evY + 24);
    doc.text(`• Precisión GPS del dispositivo móvil: ${entrega.precision_gps ? `${entrega.precision_gps} metros` : 'Alta (Satelital)'} • Altitud: ${entrega.altitud ? `${entrega.altitud} msnm` : '860 msnm'}`, 42, evY + 36);
    doc.text(`• Dotación reglamentaria: 50 L/hab/día • Modalidad: Abastecimiento Gratuito mediante Camión Cisterna (PNSU)`, 42, evY + 48);
    doc.text(`• Estado de Acreditación: VERIFICADO CON FEHACIENCIA TÉCNICA EN CAMPO`, 42, evY + 60);

    // Intentar insertar la fotografía de evidencia si existe en el disco
    if (entrega.foto_url) {
      try {
        const photoPath = path.join(process.cwd(), entrega.foto_url);
        if (fs.existsSync(photoPath)) {
          doc.image(photoPath, 420, evY + 12, { width: 130, height: 90, fit: [130, 90] });
          doc.rect(420, evY + 12, 130, 90).stroke('#94a3b8');
        }
      } catch (imgErr) {
        console.warn('No se pudo incrustar foto en PDF:', imgErr);
      }
    }

    doc.y = evY + 125;

    // Sección Oficial de Firmas (Página 16 del Convenio)
    const signY = doc.y;
    doc.fontSize(8.5).font('Helvetica-Bold').fillColor('#0f172a').text('CONFORMIDAD Y SUSCRIPCIÓN INSTITUCIONAL', 36, signY);

    const signBoxesY = signY + 16;

    // Firma Beneficiario
    doc.rect(36, signBoxesY, 165, 75).stroke('#cbd5e1');
    if (entrega.firma_base64 && entrega.firma_base64.startsWith('data:image')) {
      try {
        const base64Data = entrega.firma_base64.replace(/^data:image\/\w+;base64,/, '');
        const imgBuffer = Buffer.from(base64Data, 'base64');
        doc.image(imgBuffer, 46, signBoxesY + 6, { width: 145, height: 45, fit: [145, 45] });
      } catch (err) {}
    } else {
      doc.fontSize(7).font('Helvetica-Oblique').fillColor('#64748b')
         .text('(Acreditación fotográfica y GPS)', 46, signBoxesY + 25, { width: 145, align: 'center' })
         .fillColor('#000000');
    }
    doc.lineCap('butt').moveTo(46, signBoxesY + 54).lineTo(191, signBoxesY + 54).stroke('#94a3b8');
    doc.fontSize(7).font('Helvetica-Bold').text('FIRMA / HUELLA DEL BENEFICIARIO', 46, signBoxesY + 57, { width: 145, align: 'center' });
    doc.font('Helvetica').fontSize(6.5).text(`DNI: ${entrega.dni}`, 46, signBoxesY + 66, { width: 145, align: 'center' });

    // Firma Coordinador de la EPS (Exigido en Pág. 16)
    doc.rect(215, signBoxesY, 165, 75).stroke('#cbd5e1');
    doc.lineCap('butt').moveTo(225, signBoxesY + 54).lineTo(370, signBoxesY + 54).stroke('#94a3b8');
    doc.fontSize(7).font('Helvetica-Bold').text('FIRMA DEL COORDINADOR DE LA EPS', 225, signBoxesY + 57, { width: 145, align: 'center' });
    doc.font('Helvetica').fontSize(6.5).text('EPS Moyobamba S.A. - Convenio PNSU', 225, signBoxesY + 66, { width: 145, align: 'center' });

    // Firma Supervisor y/o Responsable del Seguimiento (Exigido en Pág. 16)
    doc.rect(394, signBoxesY, 165, 75).stroke('#cbd5e1');
    doc.lineCap('butt').moveTo(404, signBoxesY + 54).lineTo(549, signBoxesY + 54).stroke('#94a3b8');
    doc.fontSize(7).font('Helvetica-Bold').text('FIRMA DEL SUPERVISOR Y/O', 404, signBoxesY + 55, { width: 145, align: 'center' });
    doc.text('RESPONSABLE DEL SEGUIMIENTO', 404, signBoxesY + 63, { width: 145, align: 'center' });

    // Nota Oficial Reglamentaria al pie (Texto idéntico al Anexo Página 16)
    doc.fontSize(6.5).font('Helvetica-Oblique').fillColor('#475569').text(
      'Nota: Este formato será utilizado hasta la implementación del sistema de vales en conformidad con la Segunda Disposición Complementaria Final de la RM N° 357-2025-VIVIENDA, los cuales deberán estar visados por el coordinador designado por la EPS en marco del convenio suscrito.',
      36, signBoxesY + 84, { width: 523, align: 'justify' }
    );

    doc.end();
  } catch (error: any) {
    console.error('Error generando acta PDF:', error);
    res.status(500).json({ message: 'Error al generar acta en PDF', error: error.message });
  }
};

/**
 * Exportar Formato Oficial de Entrega de Agua en PDF (Ficha Paisaje A4 con cuadrícula, firmas y metadatos)
 */
export const exportarFormatoPdf = async (req: Request, res: Response) => {
  try {
    const { search, programacion_id, cisterna_id, fecha } = req.query;

    let whereClauses: string[] = [];
    let params: any[] = [];

    if (search) {
      params.push(`%${String(search).trim()}%`);
      whereClauses.push(`(b.dni ILIKE $${params.length} OR b.nombres_apellidos ILIKE $${params.length} OR b.sector_aahh ILIKE $${params.length} OR b.sector ILIKE $${params.length} OR e.local_id ILIKE $${params.length})`);
    }

    if (programacion_id) {
      params.push(programacion_id);
      whereClauses.push(`e.programacion_id = $${params.length}`);
    }

    if (cisterna_id) {
      params.push(cisterna_id);
      whereClauses.push(`COALESCE(e.cisterna_id, p.cisterna_id) = $${params.length}`);
    }

    if (fecha) {
      params.push(fecha);
      whereClauses.push(`(DATE(e.fecha_captura) = $${params.length} OR DATE(e.fecha_hora) = $${params.length})`);
    }

    const whereStr = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

    const sql = `
      SELECT 
        e.*, 
        b.nombres_apellidos, 
        b.dni, 
        COALESCE(b.mz, '-') as mz,
        COALESCE(b.lt, '-') as lt,
        COALESCE(b.calle_direccion, b.direccion, 'ALTO BELEN') as direccion, 
        COALESCE(b.sector_aahh, b.sector, 'LOS EUCALIPTOS') as sector, 
        COALESCE(b.num_miembros, 1) as num_miembros, 
        b.telefono,
        COALESCE(c.placa, 'CAT - 849') as cisterna_placa,
        COALESCE(c.capacidad_m3, 19) as cisterna_capacidad_m3,
        COALESCE(p.zona, b.sector_aahh, b.sector, 'LOS EUCALIPTOS') as zona, 
        p.fecha as fecha_programacion,
        COALESCE(CONCAT(cond.nombres, ' ', cond.apellidos), 'Carlos Iván Ruiz Chupillón') as conductor_nombre,
        COALESCE(CONCAT(ayud.nombres, ' ', ayud.apellidos), 'Ing. SANDRO SORIA CHUQUIZUTA') as supervisor_nombre
      FROM entregas_agua e
      LEFT JOIN beneficiarios b ON e.beneficiario_id = b.id
      LEFT JOIN programaciones p ON e.programacion_id = p.id
      LEFT JOIN cisternas c ON COALESCE(e.cisterna_id, p.cisterna_id) = c.id
      LEFT JOIN personal_operativo cond ON COALESCE(e.conductor_id, p.conductor_id) = cond.id
      LEFT JOIN personal_operativo ayud ON p.ayudante_id = ayud.id
      ${whereStr}
      ORDER BY e.fecha_hora ASC, e.id ASC
    `;

    const result = await query(sql, params);
    const entregas = result.rows;

    const first = entregas[0] || {};
    const capCisterna = first.cisterna_capacidad_m3 ? `${Math.round(Number(first.cisterna_capacidad_m3))} m3` : '19 m3';
    const placaCisterna = first.cisterna_placa || 'CAT - 849';
    const conductorNombre = (first.conductor_nombre && first.conductor_nombre.trim()) || 'Carlos Iván Ruiz Chupillón';
    const supervisorNombre = (first.supervisor_nombre && first.supervisor_nombre.trim()) || 'Ing. SANDRO SORIA CHUQUIZUTA';
    const zonaDistribucion = first.zona || first.sector || 'LOS EUCALIPTOS';
    
    let fechaStr = '31-08-2026';
    if (first.fecha_captura || first.fecha_hora) {
      const d = new Date(first.fecha_captura || first.fecha_hora);
      const day = String(d.getDate()).padStart(2, '0');
      const month = String(d.getMonth() + 1).padStart(2, '0');
      const year = d.getFullYear();
      fechaStr = `${day}-${month}-${year}`;
    }

    const doc = new PDFDocument({
      size: 'A4',
      layout: 'landscape',
      margin: 28,
      bufferPages: true
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="Formato_Entrega_Agua_${fechaStr.replace(/-/g, '')}.pdf"`);
    doc.pipe(res);

    const startX = 28;
    const totalWidth = 785;
    const halfWidth = totalWidth / 2; // 392.5

    // Ancho de columnas de la tabla (Suma exacta = 785)
    // N°: 25, Mz: 28, Lt: 32, DIRECCIÓN: 155, Jefe de familia: 175, Hab: 55, Litros: 70, DNI: 75, FIRMA: 170
    const colWidths = [25, 28, 32, 155, 175, 55, 70, 75, 170];

    const drawHeader = (pageNumber: number) => {
      // 1. Título Centrado
      doc.font('Helvetica-Bold').fontSize(12.5).fillColor('#000000')
         .text('FORMATO DE ENTREGA DE AGUA', startX, 24, { width: totalWidth, align: 'center' });

      // 2. Cuadro de Metadatos
      const boxY = 42;
      const boxH = 68;
      const rowH = boxH / 5; // 13.6

      doc.rect(startX, boxY, totalWidth, boxH).stroke('#000000');
      doc.moveTo(startX + halfWidth, boxY).lineTo(startX + halfWidth, boxY + boxH).stroke('#000000');

      // Líneas horizontales interiores
      for (let i = 1; i < 5; i++) {
        const yLine = boxY + i * rowH;
        doc.moveTo(startX, yLine).lineTo(startX + halfWidth, yLine).stroke('#000000');
        doc.moveTo(startX + halfWidth, yLine).lineTo(startX + totalWidth, yLine).stroke('#000000');
      }

      // Contenido Columna Izquierda
      const drawMetaLeft = (rowIdx: number, label: string, value: string) => {
        const y = boxY + rowIdx * rowH + 3.5;
        doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#000000').text(label, startX + 5, y, { width: 115 });
        doc.font('Helvetica').fontSize(7.5).fillColor('#000000').text(value, startX + 120, y, { width: halfWidth - 125 });
      };

      // Contenido Columna Derecha
      const drawMetaRight = (rowIdx: number, label: string, value: string) => {
        const y = boxY + rowIdx * rowH + 3.5;
        doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#000000').text(label, startX + halfWidth + 5, y, { width: 105 });
        doc.font('Helvetica').fontSize(7.5).fillColor('#000000').text(value, startX + halfWidth + 110, y, { width: halfWidth - 115 });
      };

      drawMetaLeft(0, 'Cap. de camión cisterna:', capCisterna);
      drawMetaLeft(1, 'Región:', 'SAN MARTIN');
      drawMetaLeft(2, 'Provincia:', 'MOYOBAMBA');
      drawMetaLeft(3, 'N.A. Conductor:', conductorNombre);
      drawMetaLeft(4, 'Fecha:', fechaStr);

      drawMetaRight(0, 'Placa:', placaCisterna);
      drawMetaRight(1, 'Distrito:', 'MOYOBAMBA');
      drawMetaRight(2, 'Zona de distribución:', zonaDistribucion);
      drawMetaRight(3, 'N.A. Supervisor:', supervisorNombre);
      drawMetaRight(4, '', '');

      // 3. Cabecera de la Tabla
      const tableHeadY = 114;
      const headH = 24;

      doc.rect(startX, tableHeadY, totalWidth, headH).fillAndStroke('#f8fafc', '#000000');

      let curX = startX;
      for (let i = 0; i < colWidths.length - 1; i++) {
        curX += colWidths[i];
        doc.moveTo(curX, tableHeadY).lineTo(curX, tableHeadY + headH).stroke('#000000');
      }

      // Textos de cabecera
      curX = startX;
      doc.fillColor('#000000').font('Helvetica-Bold').fontSize(7.5);

      doc.text('N°', curX, tableHeadY + 8, { width: colWidths[0], align: 'center' });
      curX += colWidths[0];

      doc.text('Mz', curX, tableHeadY + 8, { width: colWidths[1], align: 'center' });
      curX += colWidths[1];

      doc.text('N° de Lt', curX, tableHeadY + 8, { width: colWidths[2], align: 'center' });
      curX += colWidths[2];

      // DIRECCIÓN con subtítulo calle/dirección/cuadra/N°
      doc.text('DIRECCIÓN', curX, tableHeadY + 3, { width: colWidths[3], align: 'center' });
      doc.font('Helvetica').fontSize(6).text('calle/dirección/cuadra/N°', curX, tableHeadY + 13, { width: colWidths[3], align: 'center' });
      doc.font('Helvetica-Bold').fontSize(7.5);
      curX += colWidths[3];

      doc.text('Jefe de familia', curX + 4, tableHeadY + 8, { width: colWidths[4] - 8, align: 'center' });
      curX += colWidths[4];

      doc.text('N° de\nhabitantes', curX, tableHeadY + 4, { width: colWidths[5], align: 'center' });
      curX += colWidths[5];

      doc.text('Agua\notorgada (lts)', curX, tableHeadY + 4, { width: colWidths[6], align: 'center' });
      curX += colWidths[6];

      doc.text('DNI', curX, tableHeadY + 8, { width: colWidths[7], align: 'center' });
      curX += colWidths[7];

      doc.text('FIRMA', curX, tableHeadY + 8, { width: colWidths[8], align: 'center' });
    };

    const rowsPerPage = 17;
    const totalItems = entregas.length > 0 ? entregas.length : 17; // Al menos 17 filas vacías si no hay datos
    let currentPage = 1;
    let currentY = 138;
    const rowHeight = 22.5;

    drawHeader(currentPage);

    let totalHabitantes = 0;
    let totalLitros = 0;

    for (let idx = 0; idx < totalItems; idx++) {
      const e = entregas[idx];

      // Salto de página si se supera el límite por hoja
      if (idx > 0 && idx % rowsPerPage === 0) {
        doc.addPage();
        currentPage++;
        drawHeader(currentPage);
        currentY = 138;
      }

      // Dibujar contorno de la fila
      doc.rect(startX, currentY, totalWidth, rowHeight).stroke('#000000');

      // Líneas verticales de columnas
      let curColX = startX;
      for (let c = 0; c < colWidths.length - 1; c++) {
        curColX += colWidths[c];
        doc.moveTo(curColX, currentY).lineTo(curColX, currentY + rowHeight).stroke('#000000');
      }

      if (e) {
        const hab = Number(e.num_miembros) || 1;
        const litros = Number(e.litros_entregados) || 0;
        totalHabitantes += hab;
        totalLitros += litros;

        let curX = startX;
        doc.fillColor('#000000').font('Helvetica').fontSize(7.5);

        // N°
        doc.text(String(idx + 1), curX, currentY + 7, { width: colWidths[0], align: 'center' });
        curX += colWidths[0];

        // Mz
        doc.text(String(e.mz || '-'), curX, currentY + 7, { width: colWidths[1], align: 'center' });
        curX += colWidths[1];

        // Lt
        doc.text(String(e.lt || '-'), curX, currentY + 7, { width: colWidths[2], align: 'center' });
        curX += colWidths[2];

        // DIRECCIÓN
        doc.text(String(e.direccion || 'ALTO BELEN').slice(0, 34), curX + 4, currentY + 7, { width: colWidths[3] - 8, align: 'left' });
        curX += colWidths[3];

        // Jefe de familia
        doc.font('Helvetica-Bold').text(String(e.nombres_apellidos || '').toUpperCase().slice(0, 38), curX + 4, currentY + 7, { width: colWidths[4] - 8, align: 'left' });
        doc.font('Helvetica');
        curX += colWidths[4];

        // Habitantes
        doc.text(String(hab), curX, currentY + 7, { width: colWidths[5], align: 'center' });
        curX += colWidths[5];

        // Agua otorgada (lts)
        doc.font('Helvetica-Bold').text(String(litros), curX, currentY + 7, { width: colWidths[6], align: 'center' });
        doc.font('Helvetica');
        curX += colWidths[6];

        // DNI
        doc.text(String(e.dni || ''), curX, currentY + 7, { width: colWidths[7], align: 'center' });
        curX += colWidths[7];

        // FIRMA (Incrustación de firma digital si existe)
        if (e.firma_base64 && typeof e.firma_base64 === 'string' && e.firma_base64.startsWith('data:image')) {
          try {
            const base64Data = e.firma_base64.replace(/^data:image\/\w+;base64,/, '');
            const imgBuffer = Buffer.from(base64Data, 'base64');
            doc.image(imgBuffer, curX + 15, currentY + 2, { fit: [colWidths[8] - 30, rowHeight - 4], align: 'center', valign: 'center' });
          } catch (err) {
            doc.fontSize(6.5).font('Helvetica-Oblique').fillColor('#64748b')
               .text('[Firma Digital]', curX, currentY + 7, { width: colWidths[8], align: 'center' });
          }
        }
      }

      currentY += rowHeight;
    }

    // Pie de página institucional (Firma y sello EPS MOYOBAMBA S.A.)
    const footerY = Math.max(currentY + 12, 530);

    doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#000000')
       .text('EPS MOYOBAMBA S.A.', startX, footerY);
    
    // Línea de firma
    doc.moveTo(startX, footerY + 26).lineTo(startX + 180, footerY + 26).stroke('#000000');
    doc.font('Helvetica').fontSize(7.5).fillColor('#000000')
       .text('ING. JOSÉ ELOY MAGUIÑA ALZAMORA', startX, footerY + 30);
    doc.fontSize(6.5).fillColor('#475569')
       .text('Supervisor de Operaciones y Distribución', startX, footerY + 40);

    // Resumen de Totales a la derecha
    const totalBoxX = startX + totalWidth - 260;
    doc.rect(totalBoxX, footerY, 260, 36).stroke('#000000');
    doc.font('Helvetica-Bold').fontSize(8).fillColor('#000000')
       .text('TOTAL DE AGUA OTORGADA:', totalBoxX + 8, footerY + 6)
       .text(`${totalLitros.toLocaleString('es-PE')} Litros`, totalBoxX + 160, footerY + 6);
    doc.font('Helvetica').fontSize(7.5).fillColor('#334155')
       .text('Beneficiarios atendidos:', totalBoxX + 8, footerY + 20)
       .text(`${entregas.length} familias (${totalHabitantes} hab.)`, totalBoxX + 160, footerY + 20);

    doc.end();
  } catch (error: any) {
    console.error('Error generando Formato de Entrega PDF:', error);
    res.status(500).json({ message: 'Error generando Formato de Entrega PDF', error: error.message });
  }
};

/**
 * Exportar Formato Oficial de Entrega de Agua en Excel (.xlsx) con idéntica estructura al documento impreso
 */
export const exportarEntregasExcel = async (req: Request, res: Response) => {
  try {
    const { search, programacion_id, cisterna_id, fecha } = req.query;

    let whereClauses: string[] = [];
    let params: any[] = [];

    if (search) {
      params.push(`%${String(search).trim()}%`);
      whereClauses.push(`(b.dni ILIKE $${params.length} OR b.nombres_apellidos ILIKE $${params.length} OR b.sector_aahh ILIKE $${params.length} OR b.sector ILIKE $${params.length} OR e.local_id ILIKE $${params.length})`);
    }

    if (programacion_id) {
      params.push(programacion_id);
      whereClauses.push(`e.programacion_id = $${params.length}`);
    }

    if (cisterna_id) {
      params.push(cisterna_id);
      whereClauses.push(`COALESCE(e.cisterna_id, p.cisterna_id) = $${params.length}`);
    }

    if (fecha) {
      params.push(fecha);
      whereClauses.push(`(DATE(e.fecha_captura) = $${params.length} OR DATE(e.fecha_hora) = $${params.length})`);
    }

    const whereStr = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

    const sql = `
      SELECT 
        e.*, 
        b.nombres_apellidos, 
        b.dni, 
        COALESCE(b.mz, '-') as mz,
        COALESCE(b.lt, '-') as lt,
        COALESCE(b.calle_direccion, b.direccion, 'ALTO BELEN') as direccion, 
        COALESCE(b.sector_aahh, b.sector, 'LOS EUCALIPTOS') as sector, 
        COALESCE(b.num_miembros, 1) as num_miembros, 
        b.telefono,
        COALESCE(c.placa, 'CAT - 849') as cisterna_placa,
        COALESCE(c.capacidad_m3, 19) as cisterna_capacidad_m3,
        COALESCE(p.zona, b.sector_aahh, b.sector, 'LOS EUCALIPTOS') as zona, 
        p.fecha as fecha_programacion,
        COALESCE(CONCAT(cond.nombres, ' ', cond.apellidos), 'Carlos Iván Ruiz Chupillón') as conductor_nombre,
        COALESCE(CONCAT(ayud.nombres, ' ', ayud.apellidos), 'Ing. SANDRO SORIA CHUQUIZUTA') as supervisor_nombre
      FROM entregas_agua e
      LEFT JOIN beneficiarios b ON e.beneficiario_id = b.id
      LEFT JOIN programaciones p ON e.programacion_id = p.id
      LEFT JOIN cisternas c ON COALESCE(e.cisterna_id, p.cisterna_id) = c.id
      LEFT JOIN personal_operativo cond ON COALESCE(e.conductor_id, p.conductor_id) = cond.id
      LEFT JOIN personal_operativo ayud ON p.ayudante_id = ayud.id
      ${whereStr}
      ORDER BY e.fecha_hora ASC, e.id ASC
    `;

    const result = await query(sql, params);
    const entregas = result.rows;

    const first = entregas[0] || {};
    const capCisterna = first.cisterna_capacidad_m3 ? `${Math.round(Number(first.cisterna_capacidad_m3))} m3` : '19 m3';
    const placaCisterna = first.cisterna_placa || 'CAT - 849';
    const conductorNombre = (first.conductor_nombre && first.conductor_nombre.trim()) || 'Carlos Iván Ruiz Chupillón';
    const supervisorNombre = (first.supervisor_nombre && first.supervisor_nombre.trim()) || 'Ing. SANDRO SORIA CHUQUIZUTA';
    const zonaDistribucion = first.zona || first.sector || 'LOS EUCALIPTOS';
    
    let fechaStr = '31-08-2026';
    if (first.fecha_captura || first.fecha_hora) {
      const d = new Date(first.fecha_captura || first.fecha_hora);
      const day = String(d.getDate()).padStart(2, '0');
      const month = String(d.getMonth() + 1).padStart(2, '0');
      const year = d.getFullYear();
      fechaStr = `${day}-${month}-${year}`;
    }

    const wb = xlsx.utils.book_new();

    // Filas estructuradas idénticas a la ficha oficial
    const rows: any[][] = [
      ['FORMATO DE ENTREGA DE AGUA'], // Fila 1 (A1:I1)
      [], // Fila 2
      ['Cap. de camión cisterna:', capCisterna, '', '', 'Placa:', placaCisterna, '', '', ''], // Fila 3
      ['Región:', 'SAN MARTIN', '', '', 'Distrito:', 'MOYOBAMBA', '', '', ''], // Fila 4
      ['Provincia:', 'MOYOBAMBA', '', '', 'Zona de distribución:', zonaDistribucion, '', '', ''], // Fila 5
      ['N.A. Conductor:', conductorNombre, '', '', 'N.A. Supervisor:', supervisorNombre, '', '', ''], // Fila 6
      ['Fecha:', fechaStr, '', '', '', '', '', '', ''], // Fila 7
      [], // Fila 8
      ['N°', 'Mz', 'N° de Lt', 'DIRECCIÓN', 'Jefe de familia', 'N° de habitantes', 'Agua otorgada (lts)', 'DNI', 'FIRMA'], // Fila 9
      ['', '', '', 'calle/dirección/cuadra/N°', '', '', '', '', ''] // Fila 10
    ];

    let totalHabitantes = 0;
    let totalLitros = 0;

    entregas.forEach((e: any, idx: number) => {
      const hab = Number(e.num_miembros) || 1;
      const litros = Number(e.litros_entregados) || 0;
      totalHabitantes += hab;
      totalLitros += litros;

      rows.push([
        idx + 1,
        e.mz || '-',
        e.lt || '-',
        e.direccion || 'ALTO BELEN',
        (e.nombres_apellidos || '').toUpperCase(),
        hab,
        litros,
        e.dni || '',
        e.firma_base64 ? 'FIRMADO DIGITALMENTE' : ''
      ]);
    });

    // Filas vacías si hay pocas entregas para simular la ficha de 17 reglones
    if (entregas.length < 17) {
      for (let f = entregas.length + 1; f <= 17; f++) {
        rows.push([f, '-', '-', '', '', '', '', '', '']);
      }
    }

    rows.push([]);
    rows.push(['TOTALES', '', '', '', `${entregas.length} Familias`, totalHabitantes, totalLitros, '', '']);
    rows.push([]);
    rows.push(['EPS MOYOBAMBA S.A.']);
    rows.push(['______________________________________']);
    rows.push(['ING. JOSÉ ELOY MAGUIÑA ALZAMORA']);
    rows.push(['Supervisor de Operaciones y Distribución']);

    const ws = xlsx.utils.aoa_to_sheet(rows);

    // Configuración de rangos combinados (merges)
    ws['!merges'] = [
      // Título
      { s: { r: 0, c: 0 }, e: { r: 0, c: 8 } },
      // Metadatos
      { s: { r: 2, c: 1 }, e: { r: 2, c: 3 } }, // Valor Cap
      { s: { r: 2, c: 5 }, e: { r: 2, c: 8 } }, // Valor Placa
      { s: { r: 3, c: 1 }, e: { r: 3, c: 3 } }, // Valor Región
      { s: { r: 3, c: 5 }, e: { r: 3, c: 8 } }, // Valor Distrito
      { s: { r: 4, c: 1 }, e: { r: 4, c: 3 } }, // Valor Provincia
      { s: { r: 4, c: 5 }, e: { r: 4, c: 8 } }, // Valor Zona
      { s: { r: 5, c: 1 }, e: { r: 5, c: 3 } }, // Valor Conductor
      { s: { r: 5, c: 5 }, e: { r: 5, c: 8 } }, // Valor Supervisor
      { s: { r: 6, c: 1 }, e: { r: 6, c: 3 } }  // Valor Fecha
    ];

    // Ancho de columnas óptimo
    ws['!cols'] = [
      { wch: 6 },  // N°
      { wch: 8 },  // Mz
      { wch: 10 }, // Lt
      { wch: 28 }, // Dirección
      { wch: 34 }, // Jefe de familia
      { wch: 16 }, // Habitantes
      { wch: 18 }, // Agua otorgada
      { wch: 14 }, // DNI
      { wch: 22 }  // Firma
    ];

    xlsx.utils.book_append_sheet(wb, ws, 'Formato_Entrega');

    const buffer = xlsx.write(wb, { type: 'buffer', bookType: 'xlsx' });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="Formato_Entrega_Agua_${fechaStr.replace(/-/g, '')}.xlsx"`);
    res.send(buffer);
  } catch (error: any) {
    console.error('Error exportando Formato de Entrega a Excel:', error);
    res.status(500).json({ message: 'Error exportando Formato de Entrega a Excel', error: error.message });
  }
};

/**
 * Actualizar o agregar fotografía de evidencia de una entrega desde la web
 */
export const actualizarFotoEntrega = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const estamparMembrete = req.body.estampar_membrete !== 'false' && req.body.estampar_membrete !== false;

    const existingRes = await query(`
      SELECT 
        e.*,
        b.nombres_apellidos,
        b.dni,
        COALESCE(b.sector_aahh, b.sector, 'Moyobamba') as sector,
        COALESCE(b.calle_direccion, b.direccion, '-') as direccion,
        COALESCE(c.placa, pc.placa, 'CAT-849') as cisterna_placa
      FROM entregas_agua e
      LEFT JOIN beneficiarios b ON e.beneficiario_id = b.id
      LEFT JOIN programaciones p ON e.programacion_id = p.id
      LEFT JOIN cisternas c ON e.cisterna_id = c.id
      LEFT JOIN cisternas pc ON p.cisterna_id = pc.id
      WHERE e.id = $1
    `, [id]);

    if (existingRes.rows.length === 0) {
      return res.status(404).json({ message: 'Entrega no encontrada.' });
    }

    const entrega = existingRes.rows[0];
    const uploadDir = path.join(process.cwd(), 'uploads', 'registros');
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }

    let fotoUrl: string | null = null;
    let localSavedFilePath: string | null = null;

    if (req.file) {
      fotoUrl = `/uploads/registros/${req.file.filename}`;
      localSavedFilePath = req.file.path;
    } else if (req.body.fotoBase64 || req.body.foto_base64) {
      const rawBase64 = String(req.body.fotoBase64 || req.body.foto_base64);
      const b64Clean = rawBase64.replace(/^data:image\/\w+;base64,/, '');
      const safeName = `entrega-web-${id}-${Date.now()}.webp`;
      const filePath = path.join(uploadDir, safeName);
      fs.writeFileSync(filePath, Buffer.from(b64Clean, 'base64'));
      fotoUrl = `/uploads/registros/${safeName}`;
      localSavedFilePath = filePath;
    } else {
      return res.status(400).json({ message: 'Debe seleccionar una imagen válida (JPG, PNG o WEBP).' });
    }

    if (localSavedFilePath && fs.existsSync(localSavedFilePath)) {
      if (estamparMembrete) {
        try {
          const fechaRef = entrega.fecha_captura || entrega.fecha_hora;
          const dateStr = fechaRef
            ? new Date(fechaRef).toLocaleString('es-PE')
            : new Date().toLocaleString('es-PE');

          const stampedWebp = await stampWatermarkOnImage(localSavedFilePath, {
            beneficiario: entrega.nombres_apellidos || 'Beneficiario Acreditado',
            dni: entrega.dni || '-',
            sector: entrega.sector || 'Moyobamba',
            direccion: entrega.direccion || '-',
            latitud: entrega.latitud ? Number(entrega.latitud).toFixed(6) : '-6.034172',
            longitud: entrega.longitud ? Number(entrega.longitud).toFixed(6) : '-76.971391',
            precision: entrega.precision_gps ? Math.round(Number(entrega.precision_gps)) : 10,
            fechaHora: dateStr,
            cisterna: entrega.cisterna_placa || 'CAT-849',
          });

          if (stampedWebp) {
            fotoUrl = `/uploads/registros/${path.basename(stampedWebp)}`;
          }
        } catch (wmErr) {
          console.warn('Error estampando membrete en foto actualizada:', wmErr);
        }
      } else {
        try {
          const webpPath = await convertToWebp(localSavedFilePath);
          fotoUrl = `/uploads/registros/${path.basename(webpPath)}`;
        } catch (_) {}
      }
    }

    if (fotoUrl) {
      fotoUrl = fotoUrl.replace(/\.(jpe?g|png)$/i, '.webp');
    }

    const updRes = await query(
      `UPDATE entregas_agua SET foto_url = $1 WHERE id = $2 RETURNING *`,
      [fotoUrl, id]
    );

    res.json({
      message: 'Fotografía de evidencia actualizada correctamente.',
      foto_url: fotoUrl,
      entrega: {
        ...entrega,
        ...updRes.rows[0],
        foto_url: fotoUrl,
      },
    });
  } catch (error: any) {
    console.error('Error actualizando foto de entrega:', error);
    res.status(500).json({ message: 'Error al actualizar la fotografía de la entrega', error: error.message });
  }
};

/**
 * Aplicar una sola fotografía de evidencia a TODAS las entregas de un sector en una fecha específica (YYYY-MM-DD).
 * Genera una sola imagen WebP (con o sin membrete GPS) y la asigna a todas las familias de ese sector ese día.
 */
export const actualizarFotoSectorDia = async (req: Request, res: Response) => {
  try {
    const file = (req as any).file;
    if (!file) {
      return res.status(400).json({ message: 'Debe adjuntar o pegar una imagen válida.' });
    }

    const sectorRaw = String(req.body?.sector || '').trim();
    const fechaIso = String(req.body?.fecha || '').trim().slice(0, 10);
    const estamparMembrete = String(req.body?.estampar_membrete ?? 'true') !== 'false';
    const soloSinFoto = String(req.body?.solo_sin_foto ?? 'false') === 'true';

    if (!sectorRaw) {
      return res.status(400).json({ message: 'Debe seleccionar un sector.' });
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fechaIso)) {
      return res.status(400).json({ message: 'Debe seleccionar una fecha válida (YYYY-MM-DD).' });
    }

    const sectorClave = normalizarSectorFormato(sectorRaw);
    const deliveryDateExprE = `COALESCE(NULLIF(SUBSTRING(COALESCE(e.fecha_asignada::text, '') FROM 1 FOR 10), ''), TO_CHAR(e.fecha_hora, 'YYYY-MM-DD'))`;

    const rowsRes = await query(
      `SELECT
         e.id,
         e.litros_entregados,
         e.foto_url,
         e.latitud,
         e.longitud,
         e.fecha_hora,
         COALESCE(b.sector_aahh, b.sector, '') as sector_raw,
         COALESCE(c.placa, 'CAT-849') as cisterna_placa
       FROM entregas_agua e
       INNER JOIN beneficiarios b ON e.beneficiario_id = b.id
       LEFT JOIN cisternas c ON e.cisterna_id = c.id
       WHERE ${deliveryDateExprE} = $1`,
      [fechaIso]
    );

    const matchingRows = rowsRes.rows.filter((r: any) => {
      if (normalizarSectorFormato(r.sector_raw) !== sectorClave) return false;
      if (soloSinFoto && r.foto_url && String(r.foto_url).trim() !== '') return false;
      return true;
    });

    if (matchingRows.length === 0) {
      // Limpiar archivo temporal subido si no hubo entregas coincidentes
      if (file.path && fs.existsSync(file.path)) {
        fs.unlink(file.path, () => {});
      }
      return res.status(404).json({
        message: soloSinFoto
          ? `No hay entregas pendientes sin foto para ${sectorClave} el ${fechaIso}.`
          : `No se encontraron entregas registradas para el sector ${sectorClave} en la fecha ${fechaIso}.`,
      });
    }

    let fotoUrl = `/uploads/registros/${file.filename}`;
    const localSavedFilePath = file.path;
    const totalLitros = matchingRows.reduce((s: number, r: any) => s + (parseFloat(r.litros_entregados) || 0), 0);
    const sample = matchingRows[0];

    if (localSavedFilePath && fs.existsSync(localSavedFilePath)) {
      if (estamparMembrete) {
        try {
          const [yyyy, mm, dd] = fechaIso.split('-');
          const horaStr = sample.fecha_hora
            ? new Date(sample.fecha_hora).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' })
            : '10:30';
          const stampedWebp = await stampWatermarkOnImage(localSavedFilePath, {
            beneficiario: `${sectorClave} (${matchingRows.length} FAMILIAS)`,
            dni: `${Math.round(totalLitros).toLocaleString('es-PE')} L TOTAL`,
            sector: sectorClave,
            direccion: `Distribución Diaria • ${(totalLitros / 1000).toFixed(2)} m³`,
            latitud: sample.latitud ? Number(sample.latitud).toFixed(6) : '-6.034172',
            longitud: sample.longitud ? Number(sample.longitud).toFixed(6) : '-76.971391',
            precision: 8,
            fechaHora: `${dd}/${mm}/${yyyy} ${horaStr}`,
            cisterna: sample.cisterna_placa || 'CAT-849',
          });
          if (stampedWebp) {
            fotoUrl = `/uploads/registros/${path.basename(stampedWebp)}`;
          }
        } catch (wmErr) {
          console.warn('Error estampando membrete en foto por sector:', wmErr);
        }
      } else {
        try {
          const webpPath = await convertToWebp(localSavedFilePath);
          fotoUrl = `/uploads/registros/${path.basename(webpPath)}`;
        } catch (_) {}
      }
    }

    if (fotoUrl) {
      fotoUrl = fotoUrl.replace(/\.(jpe?g|png)$/i, '.webp');
    }

    const idsToUpdate = matchingRows.map((r: any) => r.id);
    await query(
      `UPDATE entregas_agua SET foto_url = $1 WHERE id = ANY($2::int[])`,
      [fotoUrl, idsToUpdate]
    );

    res.json({
      success: true,
      foto_url: fotoUrl,
      sector: sectorClave,
      fecha: fechaIso,
      updatedCount: idsToUpdate.length,
      totalM3: Number((totalLitros / 1000).toFixed(2)),
      message: `📸 Fotografía aplicada a todo el sector ${sectorClave} del ${fechaIso}: ${idsToUpdate.length} entrega(s) actualizadas (${(totalLitros / 1000).toFixed(2)} m³).`,
    });
  } catch (error: any) {
    console.error('Error actualizando foto por sector y día:', error);
    res.status(500).json({ message: 'Error al aplicar la fotografía al sector.', error: error.message });
  }
};

/**
 * Registrar Entrega Grupal / Completa en un solo depósito diario por sector
 * Divide el volumen total entregado entre los beneficiarios marcados del sector (excluyendo los desmarcados)
 */
export const registrarEntregaGrupalSector = async (req: Request, res: Response) => {
  try {
    const {
      sector,
      programacion_id,
      cisterna_id,
      conductor_id,
      litros_totales_deposito,
      beneficiario_ids,
      fecha_entrega,
      dia_entrega,
      observaciones,
      latitud,
      longitud,
      precision_gps,
      firma_base64,
      forzar_segundo_viaje,
      lote_deposito_id,
      local_ids,
    } = req.body;

    // IDs locales enviados por el celular (mismo orden que beneficiario_ids) para idempotencia
    let localIdsArray: string[] = [];
    try {
      const parsedLocal = typeof local_ids === 'string' ? JSON.parse(local_ids) : local_ids;
      if (Array.isArray(parsedLocal)) {
        localIdsArray = parsedLocal.map((s: any) => String(s || '').trim());
      }
    } catch {
      localIdsArray = [];
    }

    await query(`
      ALTER TABLE entregas_agua ADD COLUMN IF NOT EXISTS lote_deposito_id VARCHAR(120);
    `).catch(() => {});

    const litrosTotales = parseFloat(String(litros_totales_deposito || '0'));
    if (isNaN(litrosTotales) || litrosTotales <= 0) {
      return res.status(400).json({ message: 'Debe ingresar una cantidad total de agua entregada mayor a 0 litros.' });
    }

    let idsArray: number[] = [];
    if (Array.isArray(beneficiario_ids)) {
      idsArray = beneficiario_ids.map((id) => parseInt(String(id), 10)).filter((n) => !isNaN(n) && n > 0);
    } else if (typeof beneficiario_ids === 'string') {
      try {
        const parsed = JSON.parse(beneficiario_ids);
        if (Array.isArray(parsed)) {
          idsArray = parsed.map((id) => parseInt(String(id), 10)).filter((n) => !isNaN(n) && n > 0);
        }
      } catch {
        idsArray = beneficiario_ids
          .split(',')
          .map((s) => parseInt(s.trim(), 10))
          .filter((n) => !isNaN(n) && n > 0);
      }
    }

    if (idsArray.length === 0) {
      return res.status(400).json({ message: 'Debe mantener marcado al menos un beneficiario del sector para dividir la entrega.' });
    }

    const fechaCheckStr = fecha_entrega
      ? String(fecha_entrega).slice(0, 10)
      : new Date().toISOString().slice(0, 10);

    // Validación anti-duplicado: verificar si ya existe una entrega de depósito único para este sector en la misma fecha
    const isForzado = String(forzar_segundo_viaje).toLowerCase() === 'true' || forzar_segundo_viaje === true;
    if (!isForzado && sector) {
      const dupCheck = await query(
        `SELECT 
           COALESCE(e.lote_deposito_id, 'LOTE-PREVIO') as lote_id,
           COUNT(e.id)::int as total_registros,
           COALESCE(SUM(e.litros_entregados), 0)::numeric as total_litros
         FROM entregas_agua e
         LEFT JOIN beneficiarios b ON e.beneficiario_id = b.id
         WHERE (e.fecha_asignada::text = $1 OR TO_CHAR(e.fecha_hora, 'YYYY-MM-DD') = $1)
           AND UPPER(TRIM(COALESCE(b.sector_aahh, b.sector, ''))) = UPPER(TRIM($2))
           AND COALESCE(e.lote_deposito_id, '') NOT LIKE 'IMP-HIST-%'
           AND (e.lote_deposito_id IS NOT NULL OR e.local_id LIKE 'dep-%' OR e.observaciones_entrega ILIKE '%Depósito Único%')
         GROUP BY COALESCE(e.lote_deposito_id, 'LOTE-PREVIO')
         LIMIT 1`,
        [fechaCheckStr, String(sector)]
      );

      if (dupCheck.rows.length > 0 && Number(dupCheck.rows[0].total_registros) > 0) {
        return res.status(409).json({
          code: 'DUPLICATE_SECTOR_DAY',
          existingLoteId: dupCheck.rows[0].lote_id,
          existingCount: Number(dupCheck.rows[0].total_registros),
          existingLitros: Number(dupCheck.rows[0].total_litros),
          message: `Ya existe una entrega en depósito único registrada para el sector "${sector}" en la fecha ${fechaCheckStr} (${Number(dupCheck.rows[0].total_litros).toLocaleString('es-PE')} Lts entre ${dupCheck.rows[0].total_registros} beneficiarios). ¿Desea registrar un segundo viaje de cisterna o cancelar para evitar duplicados?`,
        });
      }
    }

    // Resolver programación, cisterna y conductor
    let finalProgId = programacion_id && !isNaN(parseInt(String(programacion_id), 10))
      ? parseInt(String(programacion_id), 10)
      : null;

    if (!finalProgId) {
      const pRes = await query(`SELECT id, cisterna_id, conductor_id FROM programaciones ORDER BY id DESC LIMIT 1`);
      if (pRes.rows.length > 0) {
        finalProgId = pRes.rows[0].id;
      }
    }

    let finalCisternaId = cisterna_id && !isNaN(parseInt(String(cisterna_id), 10))
      ? parseInt(String(cisterna_id), 10)
      : null;
    let finalConductorId = conductor_id && !isNaN(parseInt(String(conductor_id), 10))
      ? parseInt(String(conductor_id), 10)
      : null;

    if (finalProgId && (!finalCisternaId || !finalConductorId)) {
      const pRes = await query(`SELECT cisterna_id, conductor_id FROM programaciones WHERE id = $1`, [finalProgId]);
      if (pRes.rows.length > 0) {
        if (!finalCisternaId) finalCisternaId = pRes.rows[0].cisterna_id;
        if (!finalConductorId) finalConductorId = pRes.rows[0].conductor_id;
      }
    }

    // Validar que cisterna y conductor existan (evita error de llave foránea a mitad del lote)
    if (finalCisternaId) {
      const cChk = await query('SELECT id FROM cisternas WHERE id = $1', [finalCisternaId]).catch(() => ({ rows: [] as any[] }));
      if (cChk.rows.length === 0) finalCisternaId = null;
    }
    if (finalConductorId) {
      const pChk = await query('SELECT id FROM personal_operativo WHERE id = $1', [finalConductorId]).catch(() => ({ rows: [] as any[] }));
      if (pChk.rows.length === 0) finalConductorId = null;
    }
    if (finalProgId) {
      const prChk = await query('SELECT id FROM programaciones WHERE id = $1', [finalProgId]).catch(() => ({ rows: [] as any[] }));
      if (prChk.rows.length === 0) finalProgId = null;
    }

    let cisternaPlaca = 'CAT-849';
    if (finalCisternaId) {
      const cRes = await query(`SELECT placa FROM cisternas WHERE id = $1`, [finalCisternaId]);
      if (cRes.rows.length > 0) cisternaPlaca = cRes.rows[0].placa;
    }

    // Procesar foto si se adjuntó (multipart o base64)
    const uploadDir = path.join(process.cwd(), 'uploads', 'registros');
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }

    let fotoUrl: string | null = null;
    let localSavedFilePath: string | null = null;

    if (req.file) {
      fotoUrl = `/uploads/registros/${req.file.filename}`;
      localSavedFilePath = req.file.path;
    } else if (req.body.fotoBase64 || req.body.foto_base64) {
      try {
        const rawBase64 = String(req.body.fotoBase64 || req.body.foto_base64);
        const b64Clean = rawBase64.replace(/^data:image\/\w+;base64,/, '');
        const safeName = `entrega-deposito-sector-${Date.now()}.webp`;
        const filePath = path.join(uploadDir, safeName);
        fs.writeFileSync(filePath, Buffer.from(b64Clean, 'base64'));
        fotoUrl = `/uploads/registros/${safeName}`;
        localSavedFilePath = filePath;
      } catch (err) {
        console.warn('Error guardando foto grupal base64:', err);
      }
    }

    const fechaHoraRegistro = fecha_entrega
      ? new Date(`${String(fecha_entrega).slice(0, 10)}T${new Date().toTimeString().slice(0, 8)}`)
      : new Date();
    const fechaAsignadaStr = fecha_entrega ? String(fecha_entrega).slice(0, 10) : fechaHoraRegistro.toISOString().slice(0, 10);

    // Estampar membrete oficial en la foto del depósito único y comprimir a WebP
    if (localSavedFilePath && fs.existsSync(localSavedFilePath)) {
      try {
        const stampedWebp = await stampWatermarkOnImage(localSavedFilePath, {
          beneficiario: `DEPÓSITO ÚNICO (${idsArray.length} BENEFICIARIOS)`,
          dni: `${Math.round(litrosTotales)} L TOTAL`,
          sector: String(sector || 'Sector Moyobamba'),
          direccion: `Promedio: ${(litrosTotales / idsArray.length).toFixed(1)} L/fam.`,
          latitud: latitud ? Number(latitud).toFixed(6) : '-6.034172',
          longitud: longitud ? Number(longitud).toFixed(6) : '-76.971391',
          precision: precision_gps ? Math.round(Number(precision_gps)) : 8,
          fechaHora: fechaHoraRegistro.toLocaleString('es-PE'),
          cisterna: cisternaPlaca,
        });

        if (stampedWebp) {
          fotoUrl = `/uploads/registros/${path.basename(stampedWebp)}`;
        }
      } catch (wmErr) {
        console.warn('Error estampando membrete en depósito grupal:', wmErr);
      }
    }

    if (fotoUrl) {
      fotoUrl = fotoUrl.replace(/\.(jpe?g|png)$/i, '.webp');
    }

    // Calcular el inicio (Lunes) y fin (Domingo) de la semana correspondiente a fechaAsignadaStr
    const refDate = new Date(`${fechaAsignadaStr}T12:00:00`);
    const dayOfWeek = refDate.getDay(); // 0 = Dom, 1 = Lun ... 6 = Sab
    const diffToMonday = (dayOfWeek + 6) % 7;
    const mondayDate = new Date(refDate);
    mondayDate.setDate(refDate.getDate() - diffToMonday);
    const sundayDate = new Date(mondayDate);
    sundayDate.setDate(mondayDate.getDate() + 6);
    const lunesStr = mondayDate.toISOString().slice(0, 10);
    const domingoStr = sundayDate.toISOString().slice(0, 10);

    // Consultar miembros, cuota del vale y lo ya entregado en esa semana (mismo criterio que celular y web)
    const benefInfoRes = await query(
      `SELECT 
         b.id,
         COALESCE(b.num_miembros, 1)::int as num_miembros,
         (
           SELECT v.litros_sugeridos FROM vales_consumo v
           WHERE v.beneficiario_id = b.id AND v.litros_sugeridos IS NOT NULL
           ORDER BY v.id DESC LIMIT 1
         ) as cuota_vale,
         COALESCE((
           SELECT SUM(e.litros_entregados)
           FROM entregas_agua e
           WHERE e.beneficiario_id = b.id
             AND COALESCE(e.lote_deposito_id, '') NOT LIKE 'IMP-HIST-%'
             AND COALESCE(NULLIF(SUBSTRING(COALESCE(e.fecha_asignada::text, '') FROM 1 FOR 10), ''), TO_CHAR(e.fecha_hora, 'YYYY-MM-DD')) >= $2
             AND COALESCE(NULLIF(SUBSTRING(COALESCE(e.fecha_asignada::text, '') FROM 1 FOR 10), ''), TO_CHAR(e.fecha_hora, 'YYYY-MM-DD')) <= $3
         ), 0)::numeric as entregado_semana
       FROM beneficiarios b
       WHERE b.id = ANY($1::int[])`,
      [idsArray, lunesStr, domingoStr]
    ).catch(async () =>
      // Fallback si vales_consumo no tiene litros_sugeridos en este entorno
      query(
        `SELECT 
           b.id,
           COALESCE(b.num_miembros, 1)::int as num_miembros,
           NULL as cuota_vale,
           COALESCE((
             SELECT SUM(e.litros_entregados)
             FROM entregas_agua e
             WHERE e.beneficiario_id = b.id
               AND COALESCE(e.lote_deposito_id, '') NOT LIKE 'IMP-HIST-%'
               AND COALESCE(NULLIF(SUBSTRING(COALESCE(e.fecha_asignada::text, '') FROM 1 FOR 10), ''), TO_CHAR(e.fecha_hora, 'YYYY-MM-DD')) >= $2
               AND COALESCE(NULLIF(SUBSTRING(COALESCE(e.fecha_asignada::text, '') FROM 1 FOR 10), ''), TO_CHAR(e.fecha_hora, 'YYYY-MM-DD')) <= $3
           ), 0)::numeric as entregado_semana
         FROM beneficiarios b
         WHERE b.id = ANY($1::int[])`,
        [idsArray, lunesStr, domingoStr]
      )
    );
    const benefWeeklyMap = new Map<number, { miembros: number; entregadoSemana: number; cuotaVale: number }>();
    for (const row of benefInfoRes.rows) {
      benefWeeklyMap.set(Number(row.id), {
        miembros: Number(row.num_miembros) || 1,
        entregadoSemana: parseFloat(row.entregado_semana || '0') || 0,
        cuotaVale: parseFloat(row.cuota_vale || '0') || 0,
      });
    }

    // Calcular total de habitantes seleccionados para distribuir proporcionalmente (50 L/hab/día exactos)
    const totalBeneficiarios = idsArray.length;
    const totalHabitantesSeleccionados = idsArray.reduce((acc: number, benId: number) => {
      const bInfo = benefWeeklyMap.get(benId);
      return acc + Math.max(1, bInfo?.miembros || 1);
    }, 0);
    const litrosPorHabitante =
      totalHabitantesSeleccionados > 0
        ? litrosTotales / totalHabitantesSeleccionados
        : litrosTotales / Math.max(1, totalBeneficiarios);
    const litrosBase = Number((litrosTotales / Math.max(1, totalBeneficiarios)).toFixed(2));
    let acumulado = 0;

    const entregasCreadas: any[] = [];
    const batchStamp = Date.now();
    const sectorSlug = String(sector || 'SEC')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 8) || 'SEC';
    const finalLoteId =
      lote_deposito_id && String(lote_deposito_id).trim()
        ? String(lote_deposito_id).trim()
        : `LOTE-${sectorSlug}-${fechaAsignadaStr.replace(/-/g, '')}-${batchStamp}`;

    let cuotaSemanalSectorTotal = 0;
    let saldoRestanteSectorTotal = 0;

    for (let i = 0; i < totalBeneficiarios; i++) {
      const benId = idsArray[i];
      const bInfo = benefWeeklyMap.get(benId) || { miembros: 1, entregadoSemana: 0, cuotaVale: 0 };
      const miembrosBen = Math.max(1, bInfo.miembros || 1);
      // Distribución proporcional exacta según N° de habitantes (50 L/hab cuando el depósito cubre el día)
      const litrosIndividual =
        i === totalBeneficiarios - 1
          ? Number((litrosTotales - acumulado).toFixed(2))
          : Number((litrosPorHabitante * miembrosBen).toFixed(2));
      acumulado = Math.round((acumulado + litrosIndividual) * 100) / 100;

      const cuotaSemanalBenef = bInfo.cuotaVale > 0 ? bInfo.cuotaVale : miembrosBen * 350;
      const nuevoAcumuladoSemanal = Math.round((bInfo.entregadoSemana + litrosIndividual) * 100) / 100;
      const saldoSemanalRestante = Number(Math.max(0, cuotaSemanalBenef - nuevoAcumuladoSemanal).toFixed(2));
      const estadoSemanal = saldoSemanalRestante > 0 ? 'PARCIAL' : 'COMPLETA';

      cuotaSemanalSectorTotal += cuotaSemanalBenef;
      saldoRestanteSectorTotal += saldoSemanalRestante;

      const localId = localIdsArray[i] || `dep-sec-${benId}-${batchStamp}-${i}`;

      // Idempotencia: si el celular reintenta (corte de red), no duplicar la entrega
      const yaExiste = await query('SELECT * FROM entregas_agua WHERE local_id = $1 LIMIT 1', [localId]);
      if (yaExiste.rows.length > 0) {
        entregasCreadas.push(yaExiste.rows[0]);
        continue;
      }
      const obsTexto = observaciones
        ? String(observaciones).trim()
        : `Depósito Único (${sector || 'Sector'}): +${litrosIndividual} L hoy (${miembrosBen} hab. × ${litrosPorHabitante.toFixed(1)} L/hab) • Meta Sem: ${cuotaSemanalBenef} L • Restante Sem: ${saldoSemanalRestante} L`;

      const ins = await query(`
        INSERT INTO entregas_agua (
          local_id,
          lote_deposito_id,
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
          foto_url,
          latitud,
          longitud,
          precision_gps,
          fecha_captura,
          fecha_hora,
          dia_entrega,
          fecha_asignada,
          sincronizado
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $17, $18, $19, 1)
        RETURNING *
      `, [
        localId,
        finalLoteId,
        benId,
        finalProgId,
        finalCisternaId,
        finalConductorId,
        cuotaSemanalBenef,
        litrosIndividual,
        saldoSemanalRestante,
        estadoSemanal,
        obsTexto,
        firma_base64 || null,
        fotoUrl,
        latitud ? parseFloat(String(latitud)) : null,
        longitud ? parseFloat(String(longitud)) : null,
        precision_gps ? parseFloat(String(precision_gps)) : null,
        fechaHoraRegistro,
        dia_entrega || null,
        fechaAsignadaStr,
      ]);

      entregasCreadas.push(ins.rows[0]);

      // Marcar vale como CANJEADO
      await query(`
        UPDATE vales_entrega
        SET estado = 'CANJEADO', fecha_canje = CURRENT_TIMESTAMP
        WHERE beneficiario_id = $1 AND (programacion_id = $2 OR programacion_id IS NULL)
      `, [benId, finalProgId]).catch(() => {});

      await query(`
        UPDATE vales_consumo
        SET estado = 'CANJEADO'
        WHERE beneficiario_id = $1 AND (programacion_id = $2 OR programacion_id IS NULL)
      `, [benId, finalProgId]).catch(() => {});
    }

    if (finalCisternaId && latitud && longitud) {
      await query(`
        UPDATE cisternas
        SET latitud_actual = $1, longitud_actual = $2, ultima_actualizacion_gps = CURRENT_TIMESTAMP
        WHERE id = $3
      `, [parseFloat(String(latitud)), parseFloat(String(longitud)), finalCisternaId]).catch(() => {});
    }

    res.status(201).json({
      message: `Se registró la entrega en depósito único para ${totalBeneficiarios} beneficiarios del sector ${sector || ''}: ${litrosTotales.toLocaleString('es-PE')} L hoy (${litrosBase.toLocaleString('es-PE')} L c/u). Meta semanal del sector: ${cuotaSemanalSectorTotal.toLocaleString('es-PE')} L • Restante por entregar en la semana: ${Math.round(saldoRestanteSectorTotal).toLocaleString('es-PE')} L.`,
      lote_deposito_id: finalLoteId,
      sector: sector || 'General',
      totalBeneficiarios,
      litrosTotales,
      litrosPorBeneficiario: litrosBase,
      cuotaSemanalSector: cuotaSemanalSectorTotal,
      saldoRestanteSemanaSector: Math.round(saldoRestanteSectorTotal * 100) / 100,
      foto_url: fotoUrl,
      entregasRegistradas: entregasCreadas.length,
    });
  } catch (error: any) {
    console.error('Error en registrarEntregaGrupalSector:', error);
    res.status(500).json({
      message: 'Error al registrar la entrega grupal del sector',
      error: error.message,
    });
  }
};

export const eliminarLoteDepositoSector = async (req: Request, res: Response) => {
  try {
    const { loteId } = req.params;
    if (!loteId) {
      return res.status(400).json({ message: 'Identificador de lote requerido.' });
    }
    const delRes = await query(
      `DELETE FROM entregas_agua WHERE lote_deposito_id = $1 RETURNING id`,
      [loteId]
    );
    res.json({
      message: `Se eliminó el lote completo de entrega en depósito único (${delRes.rowCount || 0} registros eliminados).`,
      deletedCount: delRes.rowCount || 0,
    });
  } catch (error: any) {
    console.error('Error eliminando lote de depósito:', error);
    res.status(500).json({ message: 'Error al eliminar el lote de entrega', error: error.message });
  }
};

export const actualizarLoteDepositoSector = async (req: Request, res: Response) => {
  try {
    const { loteId } = req.params;
    const { litros_totales_deposito } = req.body;
    const nuevoTotal = parseFloat(String(litros_totales_deposito || '0'));

    if (!loteId || isNaN(nuevoTotal) || nuevoTotal <= 0) {
      return res.status(400).json({ message: 'Ingrese una cantidad total de litros válida (> 0).' });
    }

    const rowsRes = await query(
      `SELECT e.id, COALESCE(b.num_miembros, 1)::int as num_miembros
       FROM entregas_agua e
       LEFT JOIN beneficiarios b ON e.beneficiario_id = b.id
       WHERE e.lote_deposito_id = $1
       ORDER BY e.id ASC`,
      [loteId]
    );
    const rows = rowsRes.rows;
    if (rows.length === 0) {
      return res.status(404).json({ message: 'No se encontraron entregas asociadas a ese lote.' });
    }

    const totalBenef = rows.length;
    const totalHab = rows.reduce((acc: number, r: any) => acc + Math.max(1, Number(r.num_miembros) || 1), 0);
    const ltsPorHab = totalHab > 0 ? nuevoTotal / totalHab : nuevoTotal / totalBenef;
    const litrosBase = Number((nuevoTotal / totalBenef).toFixed(2));
    let acum = 0;

    for (let i = 0; i < totalBenef; i++) {
      const rowId = rows[i].id;
      const hab = Math.max(1, Number(rows[i].num_miembros) || 1);
      const litrosInd =
        i === totalBenef - 1
          ? Number((nuevoTotal - acum).toFixed(2))
          : Number((ltsPorHab * hab).toFixed(2));
      acum = Math.round((acum + litrosInd) * 100) / 100;
      const nuevaObs = `Entrega en Depósito Único Diario (Actualizado): ${litrosInd} L (${hab} hab. × ${ltsPorHab.toFixed(1)} L/hab)`;

      await query(
        `UPDATE entregas_agua
         SET cuota_programada = $1,
             litros_entregados = $1,
             observaciones_entrega = $2
         WHERE id = $3`,
        [litrosInd, nuevaObs, rowId]
      );
    }

    res.json({
      message: `Lote actualizado exitosamente: ${nuevoTotal.toLocaleString('es-PE')} L divididos entre ${totalBenef} beneficiarios (${litrosBase} L c/u).`,
      totalBeneficiarios: totalBenef,
      litrosTotales: nuevoTotal,
      litrosPorBeneficiario: litrosBase,
    });
  } catch (error: any) {
    console.error('Error actualizando lote de depósito:', error);
    res.status(500).json({ message: 'Error al actualizar el lote de entrega', error: error.message });
  }
};

// =========================================================================
// REGULARIZACIÓN HISTÓRICA DE ENTREGAS DESDE EXCEL (FACTURACIÓN DE AGUA)
// CON VISTA PREVIA POR DÍA Y REVERSIÓN SEGURA (SIN TOCAR ENTREGAS REALES)
// =========================================================================

const normalizarSectorClave = (s: string): string => {
  const t = String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
  if (t.includes('brisa')) return 'BRISAS DEL MAYO';
  if (t.includes('eucalipt')) return 'LOS EUCALIPTOS';
  if (t.includes('indane') || t.includes('sol')) return 'SOL DE INDAÑE';
  if (t.includes('santiago') || t.includes('santigo') || t.includes('8 valle')) return 'SANTIAGO 8 VALLES';
  if (t.includes('borja')) return 'SAN BORJA';
  if (t.includes('lorenzo')) return 'SAN LORENZO';
  return String(s || '').trim().toUpperCase();
};

export const previewRegularizacionExcel = async (req: Request, res: Response) => {
  try {
    const file = (req as any).file;
    if (!file || !file.buffer) {
      return res.status(400).json({ message: 'Debe adjuntar el archivo Excel (ej. FACTURACION DE AGUA.xlsx).' });
    }

    const wb = xlsx.read(file.buffer, { type: 'buffer' });
    const sheetName = wb.SheetNames[0];
    if (!sheetName) {
      return res.status(400).json({ message: 'El archivo Excel no contiene hojas válidas.' });
    }

    const rows: any[][] = (xlsx.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, defval: '' }) as any[][])
      .filter((r) => Array.isArray(r) && r.some((c: any) => String(c).trim() !== ''));

    // Consultar volúmenes ya existentes en PostgreSQL por fecha (YYYY-MM-DD)
    const existingRes = await query(`
      SELECT
        COALESCE(
          NULLIF(SUBSTRING(COALESCE(fecha_asignada::text, '') FROM 1 FOR 10), ''),
          TO_CHAR(fecha_hora, 'YYYY-MM-DD')
        ) as fecha_iso,
        COALESCE(SUM(litros_entregados), 0) as total_litros,
        COUNT(*) as total_registros,
        COUNT(CASE WHEN lote_deposito_id LIKE 'IMP-HIST-%' THEN 1 END) as reg_importados
      FROM entregas_agua
      GROUP BY 1
    `);

    const prodByDate = new Map<string, { m3: number; count: number; importados: number }>();
    const prodByMonth = new Map<string, number>();
    let totalSistemaM3 = 0;

    for (const r of existingRes.rows) {
      const f = String(r.fecha_iso || '').slice(0, 10);
      if (!f) continue;
      const m3 = Number(((parseFloat(r.total_litros) || 0) / 1000).toFixed(2));
      totalSistemaM3 += m3;
      prodByDate.set(f, {
        m3,
        count: parseInt(r.total_registros, 10) || 0,
        importados: parseInt(r.reg_importados, 10) || 0,
      });
      const ym = f.slice(0, 7);
      prodByMonth.set(ym, Number(((prodByMonth.get(ym) || 0) + m3).toFixed(2)));
    }

    const monthNameToNum: Record<string, string> = {
      ENERO: '01',
      FEBRERO: '02',
      MARZO: '03',
      ABRIL: '04',
      MAYO: '05',
      JUNIO: '06',
      JULIO: '07',
      AGOSTO: '08',
      SETIEMBRE: '09',
      SEPTIEMBRE: '09',
      OCTUBRE: '10',
      NOVIEMBRE: '11',
      DICIEMBRE: '12',
    };

    let currentYm: string | null = null;
    let currentMonthLabel = '';
    let dayCols: Array<{ col: number; day: number }> = [];
    const daysMap = new Map<
      string,
      {
        fecha: string;
        mes: string;
        mesLabel: string;
        totalExcelM3: number;
        sectores: Array<{ sector: string; m3: number }>;
      }
    >();

    for (const row of rows) {
      const firstNonEmptyIdx = row.findIndex((c) => String(c).trim() !== '');
      if (firstNonEmptyIdx === -1) continue;
      const textCell = String(row[firstNonEmptyIdx] || '').trim();
      const upper = textCell.toUpperCase();

      // Detectar cabecera de mes (ej. "SETIEMBRE - 2026 (Distribución Volumétrica en m3)")
      const foundMonth = Object.keys(monthNameToNum).find((m) => upper.startsWith(m));
      if (foundMonth && (upper.includes('202') || upper.includes('DISTRIBUCI'))) {
        const yearMatch = upper.match(/(202\d)/);
        const yearStr = yearMatch ? yearMatch[1] : '2026';
        currentYm = `${yearStr}-${monthNameToNum[foundMonth]}`;
        currentMonthLabel = `${foundMonth} ${yearStr}`;
        dayCols = [];
        continue;
      }

      // Detectar cabecera de días ("Sectores", 1, 2, 3...)
      if (upper === 'SECTORES' || upper === 'SECTOR') {
        dayCols = [];
        for (let c = firstNonEmptyIdx + 1; c < row.length; c++) {
          const dNum = parseInt(String(row[c]), 10);
          if (!isNaN(dNum) && dNum >= 1 && dNum <= 31) {
            dayCols.push({ col: c, day: dNum });
          }
        }
        continue;
      }

      if (!currentYm || dayCols.length === 0 || upper.startsWith('TOTAL')) continue;

      const secNorm = normalizarSectorClave(textCell);
      for (const dc of dayCols) {
        const val = parseFloat(String(row[dc.col]).replace(',', '.'));
        if (isNaN(val) || val <= 0) continue;

        const fechaIso = `${currentYm}-${String(dc.day).padStart(2, '0')}`;
        if (!daysMap.has(fechaIso)) {
          daysMap.set(fechaIso, {
            fecha: fechaIso,
            mes: currentYm,
            mesLabel: currentMonthLabel,
            totalExcelM3: 0,
            sectores: [],
          });
        }
        const entry = daysMap.get(fechaIso)!;
        entry.totalExcelM3 = Number((entry.totalExcelM3 + val).toFixed(2));
        entry.sectores.push({ sector: secNorm, m3: Number(val.toFixed(2)) });
      }
    }

    const dias = Array.from(daysMap.values())
      .sort((a, b) => a.fecha.localeCompare(b.fecha))
      .map((d) => {
        const prod = prodByDate.get(d.fecha);
        return {
          ...d,
          yaRegistradoM3: prod ? prod.m3 : 0,
          yaRegistradoCount: prod ? prod.count : 0,
          tieneImportados: prod ? prod.importados > 0 : false,
          yaTieneEntregas: Boolean(prod && prod.m3 > 0.01),
        };
      });

    // Resumen agrupado por mes
    const mesesMap = new Map<string, { mes: string; mesLabel: string; excelM3: number; sistemaM3: number; diasExcel: number; diasSinRegistro: number }>();
    for (const d of dias) {
      if (!mesesMap.has(d.mes)) {
        mesesMap.set(d.mes, {
          mes: d.mes,
          mesLabel: d.mesLabel,
          excelM3: 0,
          sistemaM3: prodByMonth.get(d.mes) || 0,
          diasExcel: 0,
          diasSinRegistro: 0,
        });
      }
      const m = mesesMap.get(d.mes)!;
      m.excelM3 = Number((m.excelM3 + d.totalExcelM3).toFixed(2));
      m.diasExcel++;
      if (!d.yaTieneEntregas) m.diasSinRegistro++;
    }

    res.json({
      success: true,
      totalSistemaActualM3: Number(totalSistemaM3.toFixed(2)),
      resumenMeses: Array.from(mesesMap.values()).sort((a, b) => a.mes.localeCompare(b.mes)),
      dias,
    });
  } catch (error: any) {
    console.error('Error en previewRegularizacionExcel:', error);
    res.status(500).json({ message: 'No se pudo leer el archivo Excel.', error: error.message });
  }
};

const hashStringDeterministic = (seed: string): number => {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
};

/**
 * Genera una hora realista y distinta por sector dentro del rango 09:00 a 17:00 (9am - 5pm).
 */
const generarHoraSectorRegularizado = (
  fechaIso: string,
  sectorKey: string,
  idx: number,
  totalSectores: number
): string => {
  const startMin = 9 * 60; // 09:00
  const endMin = 16 * 60 + 55; // 16:55 (estrictamente dentro de 9am - 5pm)
  const span = endMin - startMin; // 475 minutos
  const n = Math.max(1, totalSectores);
  const h = hashStringDeterministic(`${fechaIso}|${sectorKey}|${idx}`);

  let targetMin: number;
  if (n === 1) {
    targetMin = startMin + 15 + (h % 390); // 09:15 - 15:45
  } else {
    const slotSize = Math.floor(span / n);
    const slotStart = startMin + idx * slotSize;
    const jitterMax = Math.max(1, Math.min(slotSize - 8, 35));
    const jitter = h % jitterMax;
    targetMin = Math.min(endMin, slotStart + 4 + jitter);
  }

  const hh = String(Math.floor(targetMin / 60)).padStart(2, '0');
  const mm = String(targetMin % 60).padStart(2, '0');
  const ss = String((h >>> 8) % 60).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
};

export const aplicarRegularizacionHistorica = async (req: Request, res: Response) => {
  try {
    const { diasSeleccionados = [] } = req.body;
    if (!Array.isArray(diasSeleccionados) || diasSeleccionados.length === 0) {
      return res.status(400).json({ message: 'Debe seleccionar al menos un día para regularizar.' });
    }

    // Obtener un beneficiario representante por cada sector + programación y cisterna por defecto
    const bensRes = await query(`SELECT id, COALESCE(sector_aahh, sector, '') as sector FROM beneficiarios ORDER BY id ASC`);
    const benBySector = new Map<string, number>();
    let fallbackBenId: number | null = bensRes.rows[0]?.id || null;
    for (const b of bensRes.rows) {
      const key = normalizarSectorClave(b.sector);
      if (key && !benBySector.has(key)) {
        benBySector.set(key, b.id);
      }
    }

    if (!fallbackBenId) {
      return res.status(400).json({ message: 'No existen beneficiarios registrados para vincular las entregas.' });
    }

    const progRes = await query(`SELECT id, cisterna_id, conductor_id FROM programaciones ORDER BY id DESC LIMIT 1`);
    const defaultProgId = progRes.rows[0]?.id || 1;
    const defaultCisternaId = progRes.rows[0]?.cisterna_id || 1;
    const defaultConductorId = progRes.rows[0]?.conductor_id || 1;

    const batchLoteId = `IMP-HIST-${Date.now()}`;
    let insertedCount = 0;
    let skippedCount = 0;
    let totalLitrosInsertados = 0;

    for (const dia of diasSeleccionados) {
      const fechaIso = String(dia.fecha || '').slice(0, 10);
      if (!fechaIso || !/^\d{4}-\d{2}-\d{2}$/.test(fechaIso)) continue;
      const sectoresValidos = (Array.isArray(dia.sectores) ? dia.sectores : [])
        .map((s: any) => ({
          secNorm: normalizarSectorClave(s.sector),
          m3: parseFloat(String(s.m3)),
        }))
        .filter((s: { secNorm: string; m3: number }) => s.secNorm && !isNaN(s.m3) && s.m3 > 0);

      for (let sIdx = 0; sIdx < sectoresValidos.length; sIdx++) {
        const { secNorm, m3 } = sectoresValidos[sIdx];

        const litros = Number((m3 * 1000).toFixed(2));
        const localId = `imp-hist-${fechaIso}-${secNorm.replace(/[^A-Z0-9]/g, '_')}`;

        // Evitar duplicados exactos si ya se importó antes
        const ex = await query(`SELECT id FROM entregas_agua WHERE local_id = $1 LIMIT 1`, [localId]);
        if (ex.rows.length > 0) {
          skippedCount++;
          continue;
        }

        const benId = benBySector.get(secNorm) || fallbackBenId;
        const obs = `Regularización Histórica Facturación (${secNorm} • ${m3.toFixed(2)} m³) [Lote ${batchLoteId}]`;
        const horaSector = generarHoraSectorRegularizado(fechaIso, secNorm, sIdx, sectoresValidos.length);

        await query(
          `INSERT INTO entregas_agua (
            local_id, lote_deposito_id, beneficiario_id, programacion_id, cisterna_id, conductor_id,
            cuota_programada, litros_entregados, saldo_pendiente, estado_entrega,
            observaciones_entrega, fecha_captura, fecha_hora, fecha_asignada, dia_entrega, sincronizado
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,0,'COMPLETA',$9,$10::timestamp,$10::timestamp,$11,'Regularización',1)`,
          [
            localId,
            batchLoteId,
            benId,
            defaultProgId,
            defaultCisternaId,
            defaultConductorId,
            litros,
            litros,
            obs,
            `${fechaIso} ${horaSector}`,
            fechaIso,
          ]
        );
        insertedCount++;
        totalLitrosInsertados += litros;
      }
    }

    res.status(201).json({
      success: true,
      loteId: batchLoteId,
      insertedCount,
      skippedCount,
      totalM3Insertados: Number((totalLitrosInsertados / 1000).toFixed(2)),
      message: `✅ Regularización aplicada: ${insertedCount} registros agregados (+${(totalLitrosInsertados / 1000).toFixed(2)} m³). Lote reversible: ${batchLoteId}`,
    });
  } catch (error: any) {
    console.error('Error en aplicarRegularizacionHistorica:', error);
    res.status(500).json({ message: 'Error al aplicar la regularización histórica.', error: error.message });
  }
};

export const getLotesRegularizacion = async (_req: Request, res: Response) => {
  try {
    const lotesRes = await query(`
      SELECT
        lote_deposito_id as lote_id,
        COUNT(*) as total_registros,
        ROUND((COALESCE(SUM(litros_entregados), 0) / 1000.0)::numeric, 2) as total_m3,
        MIN(COALESCE(NULLIF(SUBSTRING(COALESCE(fecha_asignada::text, '') FROM 1 FOR 10), ''), TO_CHAR(fecha_hora, 'YYYY-MM-DD'))) as fecha_min,
        MAX(COALESCE(NULLIF(SUBSTRING(COALESCE(fecha_asignada::text, '') FROM 1 FOR 10), ''), TO_CHAR(fecha_hora, 'YYYY-MM-DD'))) as fecha_max
      FROM entregas_agua
      WHERE lote_deposito_id LIKE 'IMP-HIST-%'
      GROUP BY lote_deposito_id
      ORDER BY lote_deposito_id DESC
    `);

    const diasRes = await query(`
      SELECT
        lote_deposito_id as lote_id,
        COALESCE(NULLIF(SUBSTRING(COALESCE(fecha_asignada::text, '') FROM 1 FOR 10), ''), TO_CHAR(fecha_hora, 'YYYY-MM-DD')) as fecha,
        COUNT(*) as registros,
        ROUND((COALESCE(SUM(litros_entregados), 0) / 1000.0)::numeric, 2) as m3
      FROM entregas_agua
      WHERE lote_deposito_id LIKE 'IMP-HIST-%'
      GROUP BY 1, 2
      ORDER BY 2 DESC
    `);

    const diasByLote = new Map<string, any[]>();
    for (const d of diasRes.rows) {
      if (!diasByLote.has(d.lote_id)) diasByLote.set(d.lote_id, []);
      diasByLote.get(d.lote_id)!.push({
        fecha: d.fecha,
        registros: parseInt(d.registros, 10) || 0,
        m3: parseFloat(d.m3) || 0,
      });
    }

    const lotes = lotesRes.rows.map((l: any) => ({
      lote_id: l.lote_id,
      total_registros: parseInt(l.total_registros, 10) || 0,
      total_m3: parseFloat(l.total_m3) || 0,
      fecha_min: l.fecha_min,
      fecha_max: l.fecha_max,
      dias: diasByLote.get(l.lote_id) || [],
    }));

    res.json({ success: true, lotes });
  } catch (error: any) {
    console.error('Error listando lotes de regularización:', error);
    res.status(500).json({ message: 'Error consultando lotes importados.', error: error.message });
  }
};

export const revertirLoteRegularizacion = async (req: Request, res: Response) => {
  try {
    const loteId = String(req.params.loteId || '').trim();
    if (!loteId.startsWith('IMP-HIST-')) {
      return res.status(400).json({ message: 'Solo se pueden revertir lotes de regularización histórica (IMP-HIST-*).' });
    }
    const del = await query(
      `DELETE FROM entregas_agua WHERE lote_deposito_id = $1 AND lote_deposito_id LIKE 'IMP-HIST-%' RETURNING id`,
      [loteId]
    );
    res.json({
      success: true,
      deletedCount: del.rows.length,
      message: `↩️ Lote ${loteId} revertido: se eliminaron ${del.rows.length} registros importados (entregas reales intactas).`,
    });
  } catch (error: any) {
    console.error('Error revirtiendo lote:', error);
    res.status(500).json({ message: 'Error al revertir lote.', error: error.message });
  }
};

export const revertirDiaRegularizacion = async (req: Request, res: Response) => {
  try {
    const fecha = String(req.params.fecha || '').trim().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
      return res.status(400).json({ message: 'Fecha inválida (use YYYY-MM-DD).' });
    }
    const del = await query(
      `DELETE FROM entregas_agua
       WHERE lote_deposito_id LIKE 'IMP-HIST-%'
         AND (COALESCE(fecha_asignada::text, '') LIKE $1 || '%' OR TO_CHAR(fecha_hora, 'YYYY-MM-DD') = $1)
       RETURNING id`,
      [fecha]
    );
    res.json({
      success: true,
      deletedCount: del.rows.length,
      message: `↩️ Día ${fecha} revertido: ${del.rows.length} registros importados eliminados.`,
    });
  } catch (error: any) {
    console.error('Error revirtiendo día:', error);
    res.status(500).json({ message: 'Error al revertir día.', error: error.message });
  }
};

export const redistribuirHorariosRegularizacion = async (_req: Request, res: Response) => {
  try {
    const rowsRes = await query(`
      SELECT
        e.id,
        COALESCE(
          NULLIF(SUBSTRING(COALESCE(e.fecha_asignada::text, '') FROM 1 FOR 10), ''),
          TO_CHAR(e.fecha_hora, 'YYYY-MM-DD')
        ) as fecha_iso,
        COALESCE(b.sector_aahh, b.sector, e.local_id, 'SECTOR') as sector_clave
      FROM entregas_agua e
      LEFT JOIN beneficiarios b ON e.beneficiario_id = b.id
      WHERE e.lote_deposito_id LIKE 'IMP-HIST-%'
      ORDER BY fecha_iso ASC, e.id ASC
    `);

    const byDate = new Map<string, Array<{ id: number; sector: string }>>();
    for (const r of rowsRes.rows) {
      const f = String(r.fecha_iso || '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(f)) continue;
      if (!byDate.has(f)) byDate.set(f, []);
      byDate.get(f)!.push({ id: r.id, sector: normalizarSectorClave(r.sector_clave) || `SEC-${r.id}` });
    }

    let updatedCount = 0;
    for (const [fechaIso, items] of byDate.entries()) {
      for (let idx = 0; idx < items.length; idx++) {
        const item = items[idx];
        const horaSector = generarHoraSectorRegularizado(fechaIso, item.sector, idx, items.length);
        const ts = `${fechaIso} ${horaSector}`;
        await query(
          `UPDATE entregas_agua SET fecha_hora = $1::timestamp, fecha_captura = $1::timestamp WHERE id = $2`,
          [ts, item.id]
        );
        updatedCount++;
      }
    }

    res.json({
      success: true,
      updatedCount,
      message: `🕘 Horarios redistribuidos (9:00 AM - 5:00 PM) en ${updatedCount} registros regularizados.`,
    });
  } catch (error: any) {
    console.error('Error redistribuyendo horarios de regularización:', error);
    res.status(500).json({ message: 'Error al redistribuir horarios.', error: error.message });
  }
};

/**
 * Preview de importación histórica a nivel de BENEFICIARIO (Formatos ANEXO 2 y VOL. AGUA ENTREGADO quincenal).
 * Divide los pares de días (01-02, 03-04, etc.) en entregas individuales por día
 * y detecta qué beneficiarios del Excel aún no existen en PostgreSQL.
 */
export const previewRegularizacionFormatoBeneficiarios = async (req: Request, res: Response) => {
  try {
    const file = (req as any).file;
    if (!file || !file.buffer) {
      return res.status(400).json({
        message: 'Debe adjuntar el archivo Excel de formato de entrega (Anexo 2 o Volumen diario quincenal).',
      });
    }

    const anioOpt = req.body?.anio ? parseInt(String(req.body.anio), 10) : undefined;
    const mesOpt = req.body?.mes ? parseInt(String(req.body.mes), 10) : undefined;
    const diaUnicoOpt = req.body?.diaUnico ? parseInt(String(req.body.diaUnico), 10) : undefined;
    const diaInicioOpt = req.body?.diaInicio ? parseInt(String(req.body.diaInicio), 10) : undefined;
    const diaFinOpt = req.body?.diaFin ? parseInt(String(req.body.diaFin), 10) : undefined;

    const parsed = parsearFormatoBeneficiariosExcel(file.buffer, file.originalname || '', {
      anio: Number.isFinite(anioOpt) ? anioOpt : undefined,
      mes: Number.isFinite(mesOpt) ? mesOpt : undefined,
      diaUnico: Number.isFinite(diaUnicoOpt) ? diaUnicoOpt : undefined,
      diaInicio: Number.isFinite(diaInicioOpt) ? diaInicioOpt : undefined,
      diaFin: Number.isFinite(diaFinOpt) ? diaFinOpt : undefined,
    });

    if (parsed.entregas.length === 0) {
      return res.status(400).json({
        message: 'No se encontraron entregas con volumen mayor a 0 en el archivo Excel.',
      });
    }

    // 1. Cargar padrón actual de beneficiarios para cruzar por DNI o Nombre + Sector
    const bensRes = await query(`
      SELECT id, dni, nombres_apellidos, COALESCE(sector_aahh, sector, '') as sector, num_miembros
      FROM beneficiarios
      ORDER BY id ASC
    `);

    const byDni = new Map<string, any>();
    const byNameSector = new Map<string, any>();
    const byNameCount = new Map<string, number>();
    const byNameOnly = new Map<string, any>();

    for (const b of bensRes.rows) {
      const d = normalizarDniClave(b.dni);
      if (d) {
        byDni.set(d, b);
        if (d.length === 7) byDni.set(`0${d}`, b);
      }
      const nKey = normalizarNombreClave(b.nombres_apellidos);
      const sKey = normalizarSectorFormato(b.sector);
      if (nKey) {
        if (sKey) byNameSector.set(`${nKey}|${sKey}`, b);
        byNameCount.set(nKey, (byNameCount.get(nKey) || 0) + 1);
        byNameOnly.set(nKey, b);
      }
    }

    const findBeneficiario = (dni: string, nombre: string, sector: string) => {
      const d = normalizarDniClave(dni);
      if (d) {
        if (byDni.has(d)) return byDni.get(d);
        if (d.length === 7 && byDni.has(`0${d}`)) return byDni.get(`0${d}`);
        if (d.length === 8 && d.startsWith('0') && byDni.has(d.slice(1))) return byDni.get(d.slice(1));
      }
      const nKey = normalizarNombreClave(nombre);
      const sKey = normalizarSectorFormato(sector);
      if (nKey && sKey && byNameSector.has(`${nKey}|${sKey}`)) {
        return byNameSector.get(`${nKey}|${sKey}`);
      }
      if (nKey && byNameCount.get(nKey) === 1 && byNameOnly.has(nKey)) {
        return byNameOnly.get(nKey);
      }
      return null;
    };

    // 2. Consultar entregas existentes por fecha separando reales vs IMP-HIST-*
    const existingRes = await query(`
      SELECT
        COALESCE(
          NULLIF(SUBSTRING(COALESCE(fecha_asignada::text, '') FROM 1 FOR 10), ''),
          TO_CHAR(fecha_hora, 'YYYY-MM-DD')
        ) as fecha_iso,
        COALESCE(SUM(CASE WHEN lote_deposito_id IS NULL OR lote_deposito_id NOT LIKE 'IMP-HIST-%' THEN litros_entregados ELSE 0 END), 0) as real_litros,
        COALESCE(SUM(CASE WHEN lote_deposito_id LIKE 'IMP-HIST-%' THEN litros_entregados ELSE 0 END), 0) as imp_litros,
        COUNT(*) as total_registros
      FROM entregas_agua
      GROUP BY 1
    `);

    const prodByDate = new Map<string, { realM3: number; impM3: number; totalM3: number; count: number }>();
    let totalSistemaActualM3 = 0;
    for (const r of existingRes.rows) {
      const f = String(r.fecha_iso || '').slice(0, 10);
      if (!f) continue;
      const realM3 = Number(((parseFloat(r.real_litros) || 0) / 1000).toFixed(2));
      const impM3 = Number(((parseFloat(r.imp_litros) || 0) / 1000).toFixed(2));
      const totalM3 = Number((realM3 + impM3).toFixed(2));
      totalSistemaActualM3 += totalM3;
      prodByDate.set(f, {
        realM3,
        impM3,
        totalM3,
        count: parseInt(r.total_registros, 10) || 0,
      });
    }

    // 3. Agrupar por fecha y recolectar beneficiarios faltantes
    const faltantesMap = new Map<
      string,
      {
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
    >();
    const encontradosSet = new Set<number>();

    const diasMap = new Map<
      string,
      {
        fecha: string;
        totalExcelLitros: number;
        sectoresLitros: Map<string, number>;
        entregas: Array<{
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
        }>;
        seenKeys: Set<string>;
      }
    >();

    let totalArchivoLitros = 0;

    for (const item of parsed.entregas) {
      const matched = findBeneficiario(item.dni, item.nombre, item.sector);
      const benId: number | null = matched ? matched.id : null;
      const esNuevo = benId === null;

      if (matched) {
        encontradosSet.add(matched.id);
      } else {
        const missKey = `${item.dni || 'NODNI'}|${normalizarNombreClave(item.nombre)}|${item.sector}`;
        if (!faltantesMap.has(missKey)) {
          faltantesMap.set(missKey, {
            key: missKey,
            nombre: item.nombre,
            dni: item.dni,
            sector: item.sector,
            habitantes: item.habitantes,
            mz: item.mz,
            lt: item.lt,
            direccion: item.direccion,
            totalEntregas: 0,
            totalLitros: 0,
          });
        }
        const fm = faltantesMap.get(missKey)!;
        fm.totalEntregas += 1;
        fm.totalLitros = Number((fm.totalLitros + item.litros).toFixed(2));
        if (item.habitantes > fm.habitantes) fm.habitantes = item.habitantes;
      }

      if (!diasMap.has(item.fecha)) {
        diasMap.set(item.fecha, {
          fecha: item.fecha,
          totalExcelLitros: 0,
          sectoresLitros: new Map(),
          entregas: [],
          seenKeys: new Set(),
        });
      }
      const dEntry = diasMap.get(item.fecha)!;
      const dedupKey = benId
        ? `ID:${benId}`
        : `NEW:${item.dni || 'NODNI'}|${normalizarNombreClave(item.nombre)}|${item.sector}`;

      if (dEntry.seenKeys.has(dedupKey)) {
        // Si el mismo beneficiario aparece repetido el mismo día, acumular litros
        const existingItem = dEntry.entregas.find(
          (e) =>
            (benId && e.beneficiarioId === benId) ||
            (!benId &&
              e.beneficiarioId === null &&
              `NEW:${e.dni || 'NODNI'}|${normalizarNombreClave(e.nombre)}|${e.sector}` === dedupKey)
        );
        if (existingItem) {
          existingItem.litros = Number((existingItem.litros + item.litros).toFixed(2));
        }
      } else {
        dEntry.seenKeys.add(dedupKey);
        dEntry.entregas.push({
          beneficiarioId: benId,
          nombre: matched ? matched.nombres_apellidos : item.nombre,
          dni: matched ? normalizarDniClave(matched.dni) || item.dni : item.dni,
          sector: item.sector,
          habitantes: item.habitantes,
          mz: item.mz,
          lt: item.lt,
          direccion: item.direccion,
          litros: item.litros,
          esNuevo,
        });
      }

      dEntry.totalExcelLitros += item.litros;
      dEntry.sectoresLitros.set(item.sector, (dEntry.sectoresLitros.get(item.sector) || 0) + item.litros);
      totalArchivoLitros += item.litros;
    }

    const dias = Array.from(diasMap.values())
      .sort((a, b) => a.fecha.localeCompare(b.fecha))
      .map((d) => {
        const prod = prodByDate.get(d.fecha);
        const faltantesEnDia = d.entregas.filter((e) => e.esNuevo).length;
        const sectoresResumen = Array.from(d.sectoresLitros.entries()).map(([sector, lts]) => ({
          sector,
          m3: Number((lts / 1000).toFixed(2)),
        }));
        return {
          fecha: d.fecha,
          totalExcelM3: Number((d.totalExcelLitros / 1000).toFixed(2)),
          totalBeneficiarios: d.entregas.length,
          faltantesEnDia,
          sectoresResumen,
          yaRegistradoRealM3: prod ? prod.realM3 : 0,
          yaRegistradoImportadoM3: prod ? prod.impM3 : 0,
          yaRegistradoM3: prod ? prod.totalM3 : 0,
          yaTieneEntregasReales: Boolean(prod && prod.realM3 > 0.01),
          entregas: d.entregas,
        };
      });

    const beneficiariosFaltantes = Array.from(faltantesMap.values()).sort((a, b) =>
      a.sector.localeCompare(b.sector) || a.nombre.localeCompare(b.nombre)
    );

    res.json({
      success: true,
      formatoDetectado: parsed.formatoDetectado,
      anioDetectado: parsed.anioDetectado,
      mesDetectado: parsed.mesDetectado,
      diaUnicoDetectado: parsed.diaUnicoDetectado,
      rangoDiasDetectado: parsed.rangoDiasDetectado,
      sectoresDetectados: parsed.sectoresDetectados,
      totalSistemaActualM3: Number(totalSistemaActualM3.toFixed(2)),
      totalArchivoM3: Number((totalArchivoLitros / 1000).toFixed(2)),
      totalRegistrosArchivo: dias.reduce((acc, d) => acc + d.totalBeneficiarios, 0),
      beneficiariosEncontradosCount: encontradosSet.size,
      beneficiariosFaltantes,
      dias,
    });
  } catch (error: any) {
    console.error('Error en previewRegularizacionFormatoBeneficiarios:', error);
    res.status(400).json({
      message: error.message || 'No se pudo leer el archivo Excel de beneficiarios.',
    });
  }
};

/**
 * Aplica la regularización histórica a nivel de BENEFICIARIO por día.
 * Crea automáticamente los beneficiarios faltantes (si crearFaltantes = true) y
 * opcionalmente reemplaza los registros globales previos (IMP-HIST-*) de esos días
 * sin tocar jamás entregas reales de campo/app.
 */
export const aplicarRegularizacionFormatoBeneficiarios = async (req: Request, res: Response) => {
  try {
    const {
      diasSeleccionados = [],
      crearFaltantes = true,
      reemplazarHistorico = true,
      conciliarExistentes = true,
    } = req.body || {};

    if (!Array.isArray(diasSeleccionados) || diasSeleccionados.length === 0) {
      return res.status(400).json({ message: 'Debe seleccionar al menos un día para importar.' });
    }

    const result = await withTransaction(async (client) => {
      const bensRes = await client.query(`
        SELECT id, dni, nombres_apellidos, COALESCE(sector_aahh, sector, '') as sector
        FROM beneficiarios
        ORDER BY id ASC
      `);

      const byDni = new Map<string, number>();
      const byNameSector = new Map<string, number>();
      for (const b of bensRes.rows) {
        const d = normalizarDniClave(b.dni);
        if (d) {
          byDni.set(d, b.id);
          if (d.length === 7) byDni.set(`0${d}`, b.id);
        }
        const nKey = normalizarNombreClave(b.nombres_apellidos);
        const sKey = normalizarSectorFormato(b.sector);
        if (nKey && sKey) byNameSector.set(`${nKey}|${sKey}`, b.id);
      }

      const progRes = await client.query(
        `SELECT id, cisterna_id, conductor_id FROM programaciones ORDER BY id DESC LIMIT 1`
      );
      const defaultProgId = progRes.rows[0]?.id || 1;
      const defaultCisternaId = progRes.rows[0]?.cisterna_id || 1;
      const defaultConductorId = progRes.rows[0]?.conductor_id || 1;

      const fechasValidas: string[] = diasSeleccionados
        .map((d: any) => String(d.fecha || '').slice(0, 10))
        .filter((f: string) => /^\d{4}-\d{2}-\d{2}$/.test(f));

      let replacedHistCount = 0;
      if (reemplazarHistorico && fechasValidas.length > 0) {
        const delRes = await client.query(
          `DELETE FROM entregas_agua
           WHERE lote_deposito_id LIKE 'IMP-HIST-%'
             AND (foto_url IS NULL OR TRIM(foto_url) = '')
             AND COALESCE(
               NULLIF(SUBSTRING(COALESCE(fecha_asignada::text, '') FROM 1 FOR 10), ''),
               TO_CHAR(fecha_hora, 'YYYY-MM-DD')
             ) = ANY($1::text[])
           RETURNING id`,
          [fechasValidas]
        );
        replacedHistCount = delRes.rows.length;
      }

      const batchLoteId = `IMP-HIST-BEN-${Date.now()}`;
      let insertedCount = 0;
      let updatedExistingCount = 0;
      let skippedCount = 0;
      let omittedMissingCount = 0;
      let totalLitrosInsertados = 0;
      const beneficiariosCreados: Array<{ id: number; nombre: string; dni: string; sector: string; habitantes: number }> = [];

      for (const dia of diasSeleccionados) {
        const fechaIso = String(dia.fecha || '').slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(fechaIso)) continue;
        const entregasDia: any[] = Array.isArray(dia.entregas) ? dia.entregas : [];
        if (entregasDia.length === 0) continue;

        // Agrupar sectores únicos del día para asignar horarios escalonados 9:00 AM - 5:00 PM
        const sectoresUnicos = Array.from(
          new Set(entregasDia.map((e) => normalizarSectorFormato(e.sector)))
        );
        const sectorBaseMin = new Map<string, number>();
        sectoresUnicos.forEach((sec, idx) => {
          const hhmmss = generarHoraSectorRegularizado(fechaIso, sec, idx, sectoresUnicos.length);
          const [hh, mm] = hhmmss.split(':').map((x) => parseInt(x, 10));
          sectorBaseMin.set(sec, hh * 60 + mm);
        });
        const sectorCounter = new Map<string, number>();
        const processedBenOnDay = new Set<number>();

        for (const ent of entregasDia) {
          const litros = Number(parseFloat(String(ent.litros || 0)).toFixed(2));
          if (!Number.isFinite(litros) || litros <= 0) continue;

          const secNorm = normalizarSectorFormato(ent.sector);
          const nombreClean = String(ent.nombre || '').trim();
          const dniClean = normalizarDniClave(ent.dni);
          const nKey = normalizarNombreClave(nombreClean);
          const hab = Math.max(1, parseInt(String(ent.habitantes || 1), 10) || 1);

          let benId: number | null = ent.beneficiarioId ? parseInt(String(ent.beneficiarioId), 10) : null;
          if (!benId && dniClean) {
            benId = byDni.get(dniClean) || (dniClean.length === 7 ? byDni.get(`0${dniClean}`) || null : null);
          }
          if (!benId && nKey && secNorm) {
            benId = byNameSector.get(`${nKey}|${secNorm}`) || null;
          }

          if (!benId) {
            if (!crearFaltantes) {
              omittedMissingCount++;
              continue;
            }
            const dniToInsert =
              dniClean || `SD${String(hashStringDeterministic(`${nKey}|${secNorm}`)).slice(0, 8)}`;
            const parts = nombreClean.split(/\s+/).filter(Boolean);
            const nombresVal = parts.slice(0, Math.max(1, Math.floor(parts.length / 2))).join(' ') || nombreClean;
            const apellidosVal = parts.slice(Math.max(1, Math.floor(parts.length / 2))).join(' ');

            const insBen = await client.query(
              `INSERT INTO beneficiarios (
                dni, nombres, apellidos, nombres_apellidos, distrito, sector_aahh, sector,
                num_vivienda, num_miembros, mz, lt, calle_direccion, direccion, telefono, email
              ) VALUES ($1, $2, $3, $4, 'Moyobamba', $5, $5, '', $6, $7, $8, $9, $9, '', NULL)
              ON CONFLICT (dni) DO UPDATE SET
                sector_aahh = COALESCE(NULLIF(beneficiarios.sector_aahh, ''), EXCLUDED.sector_aahh),
                sector = COALESCE(NULLIF(beneficiarios.sector, ''), EXCLUDED.sector)
              RETURNING id, dni, nombres_apellidos`,
              [
                dniToInsert,
                nombresVal,
                apellidosVal,
                nombreClean,
                secNorm,
                hab,
                String(ent.mz || '').trim(),
                String(ent.lt || '').trim(),
                String(ent.direccion || secNorm).trim(),
              ]
            );
            benId = insBen.rows[0].id;
            byDni.set(dniToInsert, benId!);
            if (nKey && secNorm) byNameSector.set(`${nKey}|${secNorm}`, benId!);
            beneficiariosCreados.push({
              id: benId!,
              nombre: nombreClean,
              dni: dniClean || dniToInsert,
              sector: secNorm,
              habitantes: hab,
            });
          } else if (hab > 0) {
            // Sincronizar número de habitantes si el Excel trae un valor válido
            await client.query(
              `UPDATE beneficiarios SET num_miembros = $1 WHERE id = $2 AND (num_miembros IS NULL OR num_miembros <= 0)`,
              [hab, benId]
            );
          }

          // Si el beneficiario YA tiene una entrega ese mismo día (ej. entrega real con foto/firma),
          // conciliar SOLO el monto de litros y preservar intacta la foto, firma y coordenadas.
          if (conciliarExistentes) {
            const exSameDay = await client.query(
              `SELECT id, lote_deposito_id, foto_url
               FROM entregas_agua
               WHERE beneficiario_id = $1
                 AND COALESCE(
                   NULLIF(SUBSTRING(COALESCE(fecha_asignada::text, '') FROM 1 FOR 10), ''),
                   TO_CHAR(fecha_hora, 'YYYY-MM-DD')
                 ) = $2
               ORDER BY (CASE WHEN foto_url IS NOT NULL AND TRIM(foto_url) <> '' THEN 0 ELSE 1 END), id ASC`,
              [benId, fechaIso]
            );

            if (exSameDay.rows.length > 0) {
              const keepRow = exSameDay.rows[0];
              if (processedBenOnDay.has(benId!)) {
                // Acumular si el mismo DNI/beneficiario aparece dos veces en el Excel ese día
                await client.query(
                  `UPDATE entregas_agua
                   SET litros_entregados = litros_entregados + $1,
                       cuota_programada = cuota_programada + $1
                   WHERE id = $2`,
                  [litros, keepRow.id]
                );
              } else {
                // Reemplazar monto exacto manteniendo foto_url, firma_url y fecha_hora intactas
                await client.query(
                  `UPDATE entregas_agua
                   SET litros_entregados = $1,
                       cuota_programada = $1,
                       saldo_pendiente = 0,
                       estado_entrega = 'COMPLETA'
                   WHERE id = $2`,
                  [litros, keepRow.id]
                );
                updatedExistingCount++;
              }
              processedBenOnDay.add(benId!);
              totalLitrosInsertados += litros;
              continue;
            }
          }

          const localId = `imp-ben-${fechaIso}-${benId}`;
          const ex = await client.query(
            `SELECT id, lote_deposito_id FROM entregas_agua WHERE local_id = $1 LIMIT 1`,
            [localId]
          );
          if (ex.rows.length > 0) {
            if (ex.rows[0].lote_deposito_id === batchLoteId) {
              await client.query(
                `UPDATE entregas_agua
                 SET litros_entregados = litros_entregados + $1,
                     cuota_programada = cuota_programada + $1
                 WHERE id = $2`,
                [litros, ex.rows[0].id]
              );
              totalLitrosInsertados += litros;
            } else {
              skippedCount++;
            }
            processedBenOnDay.add(benId!);
            continue;
          }

          // Desplazar unos segundos/minutos dentro del bloque horario del sector (estrictamente 09:00 - 16:59)
          const idxInSec = sectorCounter.get(secNorm) || 0;
          sectorCounter.set(secNorm, idxInSec + 1);
          const baseMin = sectorBaseMin.get(secNorm) ?? 9 * 60 + 30;
          const totalSecOffset = idxInSec * 35;
          const rawTotalMin = baseMin + Math.floor(totalSecOffset / 60);
          const clampedMin = Math.min(16 * 60 + 58, Math.max(9 * 60, rawTotalMin));
          const hh = String(Math.floor(clampedMin / 60)).padStart(2, '0');
          const mm = String(clampedMin % 60).padStart(2, '0');
          const ss = String(totalSecOffset % 60).padStart(2, '0');
          const horaEntrega = `${hh}:${mm}:${ss}`;

          const obs = `Regularización por Beneficiario (${secNorm} • ${litros} L) [Lote ${batchLoteId}]`;

          await client.query(
            `INSERT INTO entregas_agua (
              local_id, lote_deposito_id, beneficiario_id, programacion_id, cisterna_id, conductor_id,
              cuota_programada, litros_entregados, saldo_pendiente, estado_entrega,
              observaciones_entrega, fecha_captura, fecha_hora, fecha_asignada, dia_entrega, sincronizado
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,0,'COMPLETA',$9,$10::timestamp,$10::timestamp,$11,'Regularización',1)`,
            [
              localId,
              batchLoteId,
              benId,
              defaultProgId,
              defaultCisternaId,
              defaultConductorId,
              litros,
              litros,
              obs,
              `${fechaIso} ${horaEntrega}`,
              fechaIso,
            ]
          );
          insertedCount++;
          processedBenOnDay.add(benId!);
          totalLitrosInsertados += litros;
        }
      }

      return {
        batchLoteId,
        insertedCount,
        updatedExistingCount,
        skippedCount,
        omittedMissingCount,
        replacedHistCount,
        totalM3Insertados: Number((totalLitrosInsertados / 1000).toFixed(2)),
        beneficiariosCreados,
      };
    });

    const creadosMsg =
      result.beneficiariosCreados.length > 0
        ? ` Se crearon ${result.beneficiariosCreados.length} beneficiario(s) nuevo(s).`
        : '';
    const updMsg =
      result.updatedExistingCount > 0
        ? ` Se ajustó el volumen en ${result.updatedExistingCount} entrega(s) existente(s) conservando sus fotos intactas.`
        : '';
    const replaceMsg =
      result.replacedHistCount > 0
        ? ` Se reemplazaron ${result.replacedHistCount} registros importados anteriores.`
        : '';

    res.status(201).json({
      success: true,
      loteId: result.batchLoteId,
      insertedCount: result.insertedCount,
      updatedExistingCount: result.updatedExistingCount,
      skippedCount: result.skippedCount,
      omittedMissingCount: result.omittedMissingCount,
      replacedHistCount: result.replacedHistCount,
      totalM3Insertados: result.totalM3Insertados,
      beneficiariosCreados: result.beneficiariosCreados,
      message: `✅ Importación aplicada: ${result.insertedCount} nuevas entregas diarias (${result.totalM3Insertados} m³ totales).${updMsg}${creadosMsg}${replaceMsg} Lote reversible: ${result.batchLoteId}`,
    });
  } catch (error: any) {
    console.error('Error en aplicarRegularizacionFormatoBeneficiarios:', error);
    res.status(500).json({
      message: 'Error al aplicar la importación por beneficiario.',
      error: error.message,
    });
  }
};

/**
 * Concilia automáticamente las entregas de AGO–NOV 2026 por mes y sector contra la Matriz Oficial PNSU
 * (AGO 12.95 | SET 647.70 | OCT 688.35 | NOV 695.70 = 2,044.70 m³) usando los registros ya existentes:
 * - Jamás elimina entregas con foto/firma.
 * - Elimina solo sobrantes duplicados IMP-HIST sin foto si un mes/sector excede la meta.
 * - Ajusta proporcionalmente los litros en las entregas existentes (conservando fotos intactas)
 *   para cuadrar al litro exacto cada mes y cada sector. No toca Diciembre ni otros años.
 */
export const cuadrarEntregasConMatrizOficial = async (_req: Request, res: Response) => {
  try {
    // Metas oficiales exactas de la Matriz Quincenal PNSU al 16/12/2026 (en m³)
    // Total Ago–16 Dic = 2,405.70 m³ (Ago 12.95 | Set 647.70 | Oct 688.35 | Nov 695.70 | Dic 1-16: 361.00)
    const matrizObjetivos: Record<string, Record<string, number>> = {
      '2026-08': {
        'SOL DE INDAÑE': 2.80,
        'SANTIAGO 8 VALLES': 2.75,
        'SAN BORJA': 0.55,
        'SAN LORENZO': 0.25,
        'LOS EUCALIPTOS': 1.60,
        'BRISAS DEL MAYO': 5.00,
      },
      '2026-09': {
        'SOL DE INDAÑE': 170.10,
        'SANTIAGO 8 VALLES': 161.60,
        'SAN BORJA': 24.00,
        'SAN LORENZO': 0.00,
        'LOS EUCALIPTOS': 95.50,
        'BRISAS DEL MAYO': 196.50,
      },
      '2026-10': {
        'SOL DE INDAÑE': 177.70,
        'SANTIAGO 8 VALLES': 175.85,
        'SAN BORJA': 24.80,
        'SAN LORENZO': 0.00,
        'LOS EUCALIPTOS': 106.95,
        'BRISAS DEL MAYO': 203.05,
      },
      '2026-11': {
        'SOL DE INDAÑE': 190.40,
        'SANTIAGO 8 VALLES': 164.10,
        'SAN BORJA': 33.00,
        'SAN LORENZO': 0.00,
        'LOS EUCALIPTOS': 111.70,
        'BRISAS DEL MAYO': 196.50,
      },
      '2026-12': {
        'SOL DE INDAÑE': 96.90,
        'SANTIAGO 8 VALLES': 86.60,
        'SAN BORJA': 17.60,
        'SAN LORENZO': 0.00,
        'LOS EUCALIPTOS': 55.10,
        'BRISAS DEL MAYO': 104.80,
      },
    };

    const resumen = await withTransaction(async (client) => {
      const progRes = await client.query(
        `SELECT id, cisterna_id, conductor_id FROM programaciones ORDER BY id DESC LIMIT 1`
      );
      const defaultProgId = progRes.rows[0]?.id || 1;
      const defaultCisternaId = progRes.rows[0]?.cisterna_id || 1;
      const defaultConductorId = progRes.rows[0]?.conductor_id || 1;

      const bensRes = await client.query(
        `SELECT id, COALESCE(sector_aahh, sector, '') as sector, GREATEST(COALESCE(num_miembros, 1), 1) as num_miembros FROM beneficiarios ORDER BY id ASC`
      );
      const repBenBySector = new Map<string, number>();
      const allBensBySector = new Map<string, Array<{ id: number; miembros: number }>>();
      let fallbackBenId: number | null = bensRes.rows[0]?.id || null;
      for (const b of bensRes.rows) {
        const key = normalizarSectorFormato(b.sector);
        if (key && !repBenBySector.has(key)) repBenBySector.set(key, b.id);
        if (key) {
          if (!allBensBySector.has(key)) allBensBySector.set(key, []);
          allBensBySector.get(key)!.push({ id: b.id, miembros: parseInt(String(b.num_miembros), 10) || 1 });
        }
      }

      const batchLoteId = `IMP-HIST-CUADRE-${Date.now()}`;
      const mesesReporte: Array<{ mes: string; antesM3: number; despuesM3: number; objetivoM3: number }> = [];
      let totalAjustados = 0;
      let totalEliminadosDup = 0;
      let totalInsertados = 0;

      for (const [ym, sectoresObj] of Object.entries(matrizObjetivos)) {
        // Para 2026-12 solo conciliamos la 1.ª quincena (01 al 16 de diciembre) sin tocar entregas del 17 en adelante
        const isDicQuincena = ym === '2026-12';
        const fechaFilterSql = isDicQuincena
          ? `COALESCE(
               NULLIF(SUBSTRING(COALESCE(e.fecha_asignada::text, '') FROM 1 FOR 10), ''),
               TO_CHAR(e.fecha_hora, 'YYYY-MM-DD')
             ) BETWEEN '2026-12-01' AND '2026-12-16'`
          : `COALESCE(
               NULLIF(SUBSTRING(COALESCE(e.fecha_asignada::text, '') FROM 1 FOR 10), ''),
               TO_CHAR(e.fecha_hora, 'YYYY-MM-DD')
             ) LIKE $1 || '%'`;

        const rowsRes = await client.query(
          `SELECT
             e.id,
             e.litros_entregados,
             e.lote_deposito_id,
             e.foto_url,
             COALESCE(
               NULLIF(SUBSTRING(COALESCE(e.fecha_asignada::text, '') FROM 1 FOR 10), ''),
               TO_CHAR(e.fecha_hora, 'YYYY-MM-DD')
             ) as fecha_dia,
             COALESCE(b.sector_aahh, b.sector, '') as sector_raw
           FROM entregas_agua e
           LEFT JOIN beneficiarios b ON e.beneficiario_id = b.id
           WHERE ${fechaFilterSql}
           ORDER BY e.id ASC`,
          isDicQuincena ? [] : [ym]
        );

        const bySector = new Map<string, Array<{ id: number; litros: number; lote: string; tieneFoto: boolean; fechaDia: string }>>();
        let antesMesLts = 0;
        for (const r of rowsRes.rows) {
          const secKey = normalizarSectorFormato(r.sector_raw) || 'OTROS';
          const lts = parseFloat(r.litros_entregados) || 0;
          antesMesLts += lts;
          if (!bySector.has(secKey)) bySector.set(secKey, []);
          bySector.get(secKey)!.push({
            id: r.id,
            litros: lts,
            lote: String(r.lote_deposito_id || ''),
            tieneFoto: Boolean(r.foto_url && String(r.foto_url).trim() !== ''),
            fechaDia: String(r.fecha_dia || '').slice(0, 10),
          });
        }

        // Si existen filas en sectores no reconocidos (ej. 'OTROS' / sector vacío, típico de San Lorenzo 0.25 m³ en Agosto),
        // reasignarlas al primer sector objetivo que tenga 0 registros en ese mes para no duplicar el volumen del mes
        const targetKeys = Object.keys(sectoresObj);
        for (const [secKey, extraItems] of Array.from(bySector.entries())) {
          if (!targetKeys.includes(secKey)) {
            const emptyTargetKey = targetKeys.find(
              (tk) => (sectoresObj[tk] || 0) > 0 && (bySector.get(tk) || []).length === 0
            );
            if (emptyTargetKey) {
              bySector.set(emptyTargetKey, extraItems);
              bySector.delete(secKey);
            }
          }
        }

        let objetivoMesLts = 0;
        let despuesMesLts = 0;

        for (const [secKey, targetM3] of Object.entries(sectoresObj)) {
          const targetLts = Math.round(targetM3 * 1000);
          objetivoMesLts += targetLts;
          let items = bySector.get(secKey) || [];
          let currentLts = Math.round(items.reduce((s, it) => s + it.litros, 0));

          if (Math.abs(currentLts - targetLts) < 1) {
            despuesMesLts += currentLts;
            continue;
          }

          // Si target es 0, eliminar solo registros IMP-HIST sin foto de ese sector en ese mes
          if (targetLts === 0) {
            const removable = items.filter((it) => it.lote.startsWith('IMP-HIST-') && !it.tieneFoto);
            if (removable.length > 0) {
              const ids = removable.map((x) => x.id);
              await client.query(`DELETE FROM entregas_agua WHERE id = ANY($1::int[])`, [ids]);
              totalEliminadosDup += ids.length;
              items = items.filter((it) => !ids.includes(it.id));
            }
            despuesMesLts += Math.round(items.reduce((s, it) => s + it.litros, 0));
            continue;
          }

          // Si excede el objetivo y hay mezcla de registros reales sin IMP-HIST + lotes IMP-HIST sin foto,
          // verificar si quitando los IMP-HIST sin foto queda cerca o exacto al objetivo (caso Setiembre!)
          if (currentLts > targetLts) {
            const impSinFoto = items.filter((it) => it.lote.startsWith('IMP-HIST-') && !it.tieneFoto);
            const nonImp = items.filter((it) => !(it.lote.startsWith('IMP-HIST-') && !it.tieneFoto));
            const nonImpSum = Math.round(nonImp.reduce((s, it) => s + it.litros, 0));

            if (impSinFoto.length > 0 && nonImpSum >= targetLts * 0.95) {
              const ids = impSinFoto.map((x) => x.id);
              await client.query(`DELETE FROM entregas_agua WHERE id = ANY($1::int[])`, [ids]);
              totalEliminadosDup += ids.length;
              items = nonImp;
              currentLts = nonImpSum;
            }
          }

          // Si es 2026-12 (01 al 16 Dic) y faltan litros y existen días sin entregas (ej. 02..07 Dic),
          // completar primero los días faltantes proporcionalmente por beneficiario (50 L/hab) sin alterar entregas previas
          if (isDicQuincena && targetLts > currentLts + 1) {
            const existingDays = new Set(items.map((x) => x.fechaDia));
            const missingDays: string[] = [];
            for (let d = 1; d <= 16; d++) {
              const fIso = `2026-12-${String(d).padStart(2, '0')}`;
              if (!existingDays.has(fIso)) missingDays.push(fIso);
            }
            const sectorBens = allBensBySector.get(secKey) || [];
            if (missingDays.length > 0 && sectorBens.length > 0) {
              const deficitLts = Math.round(targetLts - currentLts);
              const totalPesoBen = sectorBens.reduce((s, b) => s + b.miembros, 0) || sectorBens.length;
              let assignedDeficit = 0;
              for (let di = 0; di < missingDays.length; di++) {
                const fIso = missingDays[di];
                const isLastDay = di === missingDays.length - 1;
                const dayTargetLts = isLastDay
                  ? Math.max(0, deficitLts - assignedDeficit)
                  : Math.round(deficitLts / missingDays.length);
                if (dayTargetLts <= 0) continue;
                assignedDeficit += dayTargetLts;

                const hhmmss = generarHoraSectorRegularizado(fIso, secKey, di, missingDays.length);
                const [hh, mm] = hhmmss.split(':').map((x) => parseInt(x, 10));
                const baseMin = hh * 60 + mm;

                let dayRunning = 0;
                for (let bi = 0; bi < sectorBens.length; bi++) {
                  const ben = sectorBens[bi];
                  const isLastBen = bi === sectorBens.length - 1;
                  const benLts = isLastBen
                    ? Math.max(0, dayTargetLts - dayRunning)
                    : Math.max(0, Math.round((dayTargetLts * ben.miembros) / totalPesoBen));
                  dayRunning += benLts;
                  if (benLts <= 0) continue;

                  const totalMin = Math.min(17 * 60, baseMin + (bi % 45));
                  const tsStr = `${fIso} ${String(Math.floor(totalMin / 60)).padStart(2, '0')}:${String(totalMin % 60).padStart(2, '0')}:00`;
                  const localId = `imp-dic16-${fIso}-${ben.id}`;
                  const insRes = await client.query(
                    `INSERT INTO entregas_agua (
                      local_id, lote_deposito_id, beneficiario_id, programacion_id, cisterna_id, conductor_id,
                      cuota_programada, litros_entregados, saldo_pendiente, estado_entrega,
                      observaciones_entrega, fecha_captura, fecha_hora, fecha_asignada, dia_entrega, sincronizado
                    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,0,'COMPLETA',$9,$10::timestamp,$10::timestamp,$11,'Regularización',1)
                    ON CONFLICT (local_id) DO NOTHING
                    RETURNING id`,
                    [
                      localId,
                      batchLoteId,
                      ben.id,
                      defaultProgId,
                      defaultCisternaId,
                      defaultConductorId,
                      benLts,
                      benLts,
                      `Completado Matriz 16/12/2026 (${secKey})`,
                      tsStr,
                      fIso,
                    ]
                  );
                  if (insRes.rows.length > 0) {
                    items.push({
                      id: insRes.rows[0].id,
                      litros: benLts,
                      lote: batchLoteId,
                      tieneFoto: false,
                      fechaDia: fIso,
                    });
                    currentLts += benLts;
                    totalInsertados++;
                  }
                }
              }
            }
          }

          // Si aún no hay ningún registro en ese mes/sector, insertar 1 registro reversible de cuadre
          if (items.length === 0) {
            const benId = repBenBySector.get(secKey) || fallbackBenId;
            if (benId) {
              const fechaFin = ym === '2026-08' ? '2026-08-31' : `${ym}-28`;
              const localId = `imp-cuadre-${ym}-${secKey.replace(/[^A-Z0-9]/g, '_')}`;
              const exCuadre = await client.query(`SELECT id FROM entregas_agua WHERE local_id = $1 LIMIT 1`, [localId]);
              if (exCuadre.rows.length === 0) {
                await client.query(
                  `INSERT INTO entregas_agua (
                    local_id, lote_deposito_id, beneficiario_id, programacion_id, cisterna_id, conductor_id,
                    cuota_programada, litros_entregados, saldo_pendiente, estado_entrega,
                    observaciones_entrega, fecha_captura, fecha_hora, fecha_asignada, dia_entrega, sincronizado
                  ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,0,'COMPLETA',$9,$10::timestamp,$10::timestamp,$11,'Regularización',1)`,
                  [
                    localId,
                    batchLoteId,
                    benId,
                    defaultProgId,
                    defaultCisternaId,
                    defaultConductorId,
                    targetLts,
                    targetLts,
                    `Cuadre Oficial Matriz PNSU (${secKey} • ${targetM3.toFixed(2)} m³)`,
                    `${fechaFin} 10:30:00`,
                    fechaFin,
                  ]
                );
                totalInsertados++;
              }
              despuesMesLts += targetLts;
            }
            continue;
          }

          // Ajustar proporcionalmente los litros en las entregas existentes (conservando fotos, firmas y fechas)
          if (Math.abs(currentLts - targetLts) >= 1) {
            const factor = currentLts > 0 ? targetLts / currentLts : 0;
            let runningSum = 0;
            for (let i = 0; i < items.length; i++) {
              const it = items[i];
              const isLast = i === items.length - 1;
              const newLts = isLast
                ? Math.max(0, targetLts - runningSum)
                : Math.max(0, Math.round(it.litros * factor));
              runningSum += newLts;
              if (Math.abs(newLts - it.litros) >= 0.5) {
                await client.query(
                  `UPDATE entregas_agua
                   SET litros_entregados = $1,
                       cuota_programada = $1,
                       saldo_pendiente = 0
                   WHERE id = $2`,
                  [newLts, it.id]
                );
                totalAjustados++;
              }
            }
            despuesMesLts += targetLts;
          } else {
            despuesMesLts += currentLts;
          }
        }

        // Verificación final del total real del mes en BD (elimina cualquier sobrante imp-cuadre sin foto si excede el objetivo)
        const totalRealMesRes = await client.query(
          `SELECT id, litros_entregados, lote_deposito_id, foto_url
           FROM entregas_agua e
           WHERE ${fechaFilterSql}
           ORDER BY id DESC`,
          isDicQuincena ? [] : [ym]
        );
        let totalRealLts = Math.round(
          totalRealMesRes.rows.reduce((s: number, r: any) => s + (parseFloat(r.litros_entregados) || 0), 0)
        );
        if (totalRealLts > objetivoMesLts) {
          let excess = totalRealLts - objetivoMesLts;
          // Primero quitar registros imp-cuadre sin foto que sobren exactamente
          for (const r of totalRealMesRes.rows) {
            if (excess <= 0) break;
            const lts = Math.round(parseFloat(r.litros_entregados) || 0);
            const hasFoto = Boolean(r.foto_url && String(r.foto_url).trim() !== '');
            const isCuadre = String(r.lote_deposito_id || '').startsWith('IMP-HIST-CUADRE-');
            if (isCuadre && !hasFoto && lts <= excess) {
              await client.query(`DELETE FROM entregas_agua WHERE id = $1`, [r.id]);
              excess -= lts;
              totalRealLts -= lts;
              totalEliminadosDup++;
            }
          }
          // Si aún queda un pequeño sobrante (por fila en sector no mapeado), descontarlo de la fila más grande del mes sin borrar foto
          if (excess > 0) {
            const targetRow = totalRealMesRes.rows.find(
              (r: any) => Math.round(parseFloat(r.litros_entregados) || 0) > excess
            );
            if (targetRow) {
              const newVal = Math.round(parseFloat(targetRow.litros_entregados) || 0) - excess;
              await client.query(
                `UPDATE entregas_agua SET litros_entregados = $1, cuota_programada = $1 WHERE id = $2`,
                [newVal, targetRow.id]
              );
              totalRealLts -= excess;
              totalAjustados++;
            }
          }
        }
        despuesMesLts = totalRealLts;

        mesesReporte.push({
          mes: ym,
          antesM3: Number((antesMesLts / 1000).toFixed(2)),
          despuesM3: Number((despuesMesLts / 1000).toFixed(2)),
          objetivoM3: Number((objetivoMesLts / 1000).toFixed(2)),
        });
      }

      return { mesesReporte, totalAjustados, totalEliminadosDup, totalInsertados };
    });

    const detalle = resumen.mesesReporte
      .map((m) => `${m.mes}: ${m.antesM3} ➔ ${m.despuesM3} m³ (Meta: ${m.objetivoM3} m³)`)
      .join('\n');

    res.json({
      success: true,
      ...resumen,
      message: `✅ Entregas cuadradas exactamente con la Matriz Oficial PNSU (conservando todas las fotos intactas):\n\n${detalle}\n\nRegistros ajustados: ${resumen.totalAjustados} • Duplicados sin foto depurados: ${resumen.totalEliminadosDup}`,
    });
  } catch (error: any) {
    console.error('Error cuadrando entregas con matriz oficial:', error);
    res.status(500).json({ message: 'No se pudo cuadrar las entregas con la matriz.', error: error.message });
  }
};

/**
 * Recalcula los litros individuales de las entregas grupales (depósitos únicos por sector y lotes diarios)
 * de manera estrictamente proporcional al número de integrantes de cada familia (50 L/hab/día),
 * manteniendo 100% intacto el volumen total entregado por día/lote y todas las fotos/firmas.
 */
export const recalcularEntregasPorHabitantes = async (_req: Request, res: Response) => {
  try {
    const result = await withTransaction(async (client) => {
      const rowsRes = await client.query(`
        SELECT
          e.id,
          e.beneficiario_id,
          e.litros_entregados,
          COALESCE(e.lote_deposito_id, '') as lote_id,
          COALESCE(
            NULLIF(SUBSTRING(COALESCE(e.fecha_asignada::text, '') FROM 1 FOR 10), ''),
            TO_CHAR(e.fecha_hora, 'YYYY-MM-DD')
          ) as fecha_iso,
          COALESCE(b.sector_aahh, b.sector, 'GENERAL') as sector_raw,
          GREATEST(1, COALESCE(b.num_miembros, 1))::int as num_miembros
        FROM entregas_agua e
        INNER JOIN beneficiarios b ON e.beneficiario_id = b.id
        ORDER BY fecha_iso ASC, e.id ASC
      `);

      // Agrupar por (lote_deposito_id + fecha + sector) cuando es un lote grupal o importado diario
      const groups = new Map<
        string,
        Array<{ id: number; litros: number; miembros: number; lote: string }>
      >();

      for (const r of rowsRes.rows) {
        const lote = String(r.lote_id || '').trim();
        const secNorm = normalizarSectorFormato(r.sector_raw) || 'GENERAL';
        // Agrupar entregas que pertenecen a un mismo lote grupal en el mismo día y sector
        const groupKey = lote
          ? `LOTE:${lote}|${r.fecha_iso}|${secNorm}`
          : `DAY:${r.fecha_iso}|${secNorm}`;
        if (!groups.has(groupKey)) groups.set(groupKey, []);
        groups.get(groupKey)!.push({
          id: r.id,
          litros: parseFloat(r.litros_entregados) || 0,
          miembros: Number(r.num_miembros) || 1,
          lote,
        });
      }

      let groupsUpdated = 0;
      let rowsUpdated = 0;

      for (const items of groups.values()) {
        // Solo redistribuir grupos con 2 o más beneficiarios en el mismo sector/día/lote
        if (items.length < 2) continue;
        const totalGrupoLts = Number(items.reduce((s, it) => s + it.litros, 0).toFixed(2));
        if (totalGrupoLts <= 0) continue;

        const totalHab = items.reduce((s, it) => s + Math.max(1, it.miembros), 0);
        if (totalHab <= 0) continue;

        const ltsPorHab = totalGrupoLts / totalHab;
        let acum = 0;
        let changedInGroup = false;

        for (let i = 0; i < items.length; i++) {
          const it = items[i];
          const isLast = i === items.length - 1;
          const newLts = isLast
            ? Number(Math.max(0, totalGrupoLts - acum).toFixed(2))
            : Number((ltsPorHab * it.miembros).toFixed(2));
          acum = Math.round((acum + newLts) * 100) / 100;

          if (Math.abs(newLts - it.litros) >= 0.05) {
            await client.query(
              `UPDATE entregas_agua
               SET litros_entregados = $1,
                   cuota_programada = GREATEST(COALESCE(cuota_programada, $1), $2)
               WHERE id = $3`,
              [newLts, it.miembros * 350, it.id]
            );
            rowsUpdated++;
            changedInGroup = true;
          }
        }
        if (changedInGroup) groupsUpdated++;
      }

      return { groupsUpdated, rowsUpdated };
    });

    res.json({
      success: true,
      ...result,
      message: `👥 Distribución proporcional por habitantes aplicada: ${result.rowsUpdated} entregas reajustadas en ${result.groupsUpdated} grupos diarios/sectores (50 L/hab/día), manteniendo 100% exactos los volúmenes totales y todas las fotos.`,
    });
  } catch (error: any) {
    console.error('Error recalculando entregas por habitantes:', error);
    res.status(500).json({ message: 'No se pudo recalcular la distribución por habitantes.', error: error.message });
  }
};



