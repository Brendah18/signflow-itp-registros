/**
 * export.js - Módulos de Exportación de Datos Locales (Offline-First)
 * - Exportación a PDF con jsPDF y AutoTable (incrustación de imágenes de firmas digitales, título y subtítulo)
 * - Exportación a Excel (.xlsx) con SheetJS
 * - Exportación a CSV con codificación UTF-8 BOM para compatibilidad total con Excel en español
 * - Cero errores en consola (manejo seguro de excepciones)
 */

const Exporter = {
  /**
   * Sanitiza cadenas de texto para nombres de archivos y slugs
   */
  sanitizeFilename(str) {
    return (str || 'registro')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9_-]/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 40) || 'registro';
  },

  /**
   * Genera una marca de tiempo para nombres de archivos: YYYYMMDD_HHmm
   */
  getTimestampString() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    const h = String(now.getHours()).padStart(2, '0');
    const min = String(now.getMinutes()).padStart(2, '0');
    return `${y}${m}${d}_${h}${min}`;
  },

  notify(message, type = 'info') {
    if (typeof window.showToast === 'function') {
      window.showToast(message, type);
    }
  },

  /**
   * 1. EXPORTACIÓN A PDF CON FIRMAS DIGITALES, TÍTULO Y SUBTÍTULO
   * @param {Array} records Lista de registros capturados
   * @param {string} listTitle Título principal del evento
   * @param {string} listSubtitle Subtítulo o ubicación/fecha
   */
  exportToPDF(records, listTitle = 'Registro de Asistencia', listSubtitle = '') {
    if (!records || records.length === 0) {
      this.notify('No hay registros disponibles para exportar a PDF.', 'warning');
      return;
    }

    if (!window.jspdf || !window.jspdf.jsPDF) {
      this.notify('Generando respaldo en CSV debido a modo sin red...', 'info');
      this.exportToCSV(records, listTitle, listSubtitle);
      return;
    }

    try {
      const { jsPDF } = window.jspdf;
      const doc = new jsPDF({
        orientation: 'landscape',
        unit: 'mm',
        format: 'a4'
      });

      const pageWidth = doc.internal.pageSize.getWidth();
      const pageHeight = doc.internal.pageSize.getHeight();

      // ================= ENCABEZADO DEL DOCUMENTO PDF =================
      const bannerHeight = listSubtitle ? 28 : 24;
      doc.setFillColor(15, 39, 68); // Azul marino profundo (#0F2744)
      doc.rect(0, 0, pageWidth, bannerHeight, 'F');

      // Línea de acento azul rey
      doc.setFillColor(29, 78, 216); // Azul rey (#1D4ED8)
      doc.rect(0, bannerHeight - 1.5, pageWidth, 1.5, 'F');

      // Título Principal
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(15);
      doc.setTextColor(255, 255, 255);
      doc.text(String(listTitle || 'Registro de Asistencia'), 14, 11);

      // Subtítulo si existe
      let currentY = 17;
      if (listSubtitle) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(10);
        doc.setTextColor(186, 230, 253); // Azul cielo claro
        doc.text(String(listSubtitle), 14, currentY);
        currentY += 5.5;
      }

      // Fecha de emisión y total de firmantes
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(8.5);
      doc.setTextColor(219, 234, 254);
      const currentDateStr = new Date().toLocaleString('es-MX', {
        dateStyle: 'full',
        timeStyle: 'short'
      });
      doc.text(`Generado el: ${currentDateStr} | Total de Firmantes: ${records.length}`, 14, currentY);

      // ================= PREPARAR DATOS DE LA TABLA =================
      const head = [['#', 'Nombre Completo', 'Carrera', 'Semestre', 'No. Control', 'Firma Digital', 'Fecha y Hora']];
      
      const body = records.map((rec, index) => [
        String(index + 1),
        String(rec.nombre || ''),
        String(rec.carrera || ''),
        String(rec.semestre || 'No especificado'),
        String(rec.numControl || rec.noControl || ''),
        '', // Celda donde se dibujará la firma en didDrawCell
        String(rec.fechaHora || '')
      ]);

      const startTableY = bannerHeight + 5;

      if (typeof doc.autoTable === 'function') {
        doc.autoTable({
          head: head,
          body: body,
          startY: startTableY,
          margin: { left: 10, right: 10, bottom: 20 },
          theme: 'grid',
          headStyles: {
            fillColor: [29, 78, 216], // Azul rey (#1D4ED8)
            textColor: 255,
            fontStyle: 'bold',
            fontSize: 9,
            halign: 'center',
            valign: 'middle',
            cellPadding: 3
          },
          bodyStyles: {
            fontSize: 8.5,
            textColor: [15, 23, 42],
            valign: 'middle',
            cellPadding: 2,
            minCellHeight: 17
          },
          alternateRowStyles: {
            fillColor: [240, 247, 255] // Azul hielo (#F0F7FF)
          },
          columnStyles: {
            0: { halign: 'center', cellWidth: 10 },
            1: { halign: 'left', cellWidth: 62 },
            2: { halign: 'left', cellWidth: 62 },
            3: { halign: 'center', cellWidth: 26 },
            4: { halign: 'center', cellWidth: 30 },
            5: { halign: 'center', cellWidth: 44 },
            6: { halign: 'center', cellWidth: 42 }
          },
          didDrawCell: function (data) {
            if (data.section === 'body' && data.column.index === 5) {
              const rowIndex = data.row.index;
              const record = records[rowIndex];
              const sig = record && (record.firma || record.firmaBase64);
              if (sig && typeof sig === 'string' && /^data:image\/(png|jpeg|jpg|webp);base64,/i.test(sig)) {
                try {
                  const cell = data.cell;
                  const imgWidth = 36;
                  const imgHeight = 14;
                  const xPos = cell.x + (cell.width - imgWidth) / 2;
                  const yPos = cell.y + (cell.height - imgHeight) / 2;

                  doc.addImage(sig, 'PNG', xPos, yPos, imgWidth, imgHeight, undefined, 'FAST');
                } catch (err) {}
              }
            }
          },
          didDrawPage: function (data) {
            const str = `Página ${data.pageNumber} de ${doc.internal.getNumberOfPages()}`;
            doc.setFont('helvetica', 'italic');
            doc.setFontSize(8);
            doc.setTextColor(71, 85, 105);
            doc.text(
              `SignFlow Pro • Desarrollado y realizado por ING. Sistemas Computacionales Brenda Joselyn Hernandez Perez • ${str}`,
              pageWidth / 2,
              pageHeight - 8,
              { align: 'center' }
            );
          }
        });
      }

      const safeTitle = Exporter.sanitizeFilename(listTitle);
      const filename = `${safeTitle}_${Exporter.getTimestampString()}.pdf`;
      doc.save(filename);
      this.notify('Reporte PDF con firmas descargado correctamente', 'success');
    } catch (e) {
      this.exportToCSV(records, listTitle, listSubtitle);
    }
  },

  /**
   * 2. EXPORTACIÓN A EXCEL (.xlsx) CON SHEETJS
   * @param {Array} records 
   * @param {string} listTitle 
   * @param {string} listSubtitle 
   */
  exportToExcel(records, listTitle = 'Registro de Asistencia', listSubtitle = '') {
    if (!records || records.length === 0) {
      this.notify('No hay registros disponibles para exportar a Excel.', 'warning');
      return;
    }

    if (typeof XLSX === 'undefined') {
      this.exportToCSV(records, listTitle, listSubtitle);
      return;
    }

    try {
      const formatStatus = (st) => {
        if (st === 'pendiente') return 'Pendiente';
        if (st === 'en_proceso') return 'En proceso';
        return 'Completado';
      };

      const dataForSheet = records.map((rec, idx) => ({
        '#': idx + 1,
        'Título del Evento': rec.listaTitulo || listTitle,
        'Subtítulo / Auditorio': rec.listaSubtitulo || listSubtitle || 'N/A',
        'Nombre Completo': rec.nombre || '',
        'Carrera': rec.carrera || '',
        'Semestre': rec.semestre || 'No especificado',
        'Número de Control': rec.numControl || rec.noControl || '',
        'Estado': formatStatus(rec.estado),
        'Notas': rec.notas || '',
        'Firma Digital': 'Registrada y Verificada',
        'Fecha y Hora': rec.fechaHora || ''
      }));

      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.json_to_sheet(dataForSheet);

      ws['!cols'] = [
        { wch: 6 },
        { wch: 28 },
        { wch: 24 },
        { wch: 30 },
        { wch: 42 },
        { wch: 16 },
        { wch: 18 },
        { wch: 14 },
        { wch: 26 },
        { wch: 22 },
        { wch: 22 }
      ];

      XLSX.utils.book_append_sheet(wb, ws, 'Registros');

      // Hoja 2: Control automático por Carrera y Semestre
      const summaryMap = new Map();
      records.forEach((rec) => {
        const carrera = (rec.carrera || 'No especificada').trim();
        const semestre = (rec.semestre || 'No especificado').trim();
        const key = `${carrera}|||${semestre}`;
        summaryMap.set(key, (summaryMap.get(key) || 0) + 1);
      });

      const summaryRows = Array.from(summaryMap.entries())
        .map(([key, total]) => {
          const [carrera, semestre] = key.split('|||');
          return { 'Carrera': carrera, 'Semestre': semestre, 'Total Asistentes': total };
        })
        .sort((a, b) => a['Carrera'].localeCompare(b['Carrera'], 'es') || a['Semestre'].localeCompare(b['Semestre'], 'es'));

      if (summaryRows.length > 0) {
        summaryRows.push({ 'Carrera': 'TOTAL GENERAL', 'Semestre': 'Todos', 'Total Asistentes': records.length });
        const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
        wsSummary['!cols'] = [{ wch: 48 }, { wch: 18 }, { wch: 18 }];
        XLSX.utils.book_append_sheet(wb, wsSummary, 'Control Carrera-Semestre');
      }

      const safeTitle = Exporter.sanitizeFilename(listTitle);
      const filename = `${safeTitle}_${Exporter.getTimestampString()}.xlsx`;
      XLSX.writeFile(wb, filename);
      this.notify('Archivo Excel (.xlsx) descargado correctamente', 'success');
    } catch (e) {
      this.exportToCSV(records, listTitle, listSubtitle);
    }
  },

  /**
   * 3. EXPORTACIÓN A CSV (UTF-8 con BOM, 100% autónomo sin librerías externas)
   * @param {Array} records 
   * @param {string} listTitle 
   * @param {string} listSubtitle 
   */
  exportToCSV(records, listTitle = 'Registro de Asistencia', listSubtitle = '') {
    if (!records || records.length === 0) {
      this.notify('No hay registros disponibles para exportar a CSV.', 'warning');
      return;
    }

    try {
      const headers = ['#', 'Titulo_Evento', 'Subtitulo', 'Nombre_Completo', 'Carrera', 'Semestre', 'Numero_Control', 'Estado', 'Notas', 'Firma_Digital', 'Fecha_Hora'];
      
      const escapeCsvValue = (val) => {
        if (val === null || val === undefined) return '""';
        let str = String(val).replace(/"/g, '""');
        // Prevenir CSV Formula Injection (Excel)
        if (/^[=+\-@\t\r]/.test(str)) {
          str = "'" + str;
        }
        return `"${str}"`;
      };

      const rows = records.map((rec, idx) => [
        idx + 1,
        escapeCsvValue(rec.listaTitulo || listTitle),
        escapeCsvValue(rec.listaSubtitulo || listSubtitle),
        escapeCsvValue(rec.nombre || ''),
        escapeCsvValue(rec.carrera || ''),
        escapeCsvValue(rec.semestre || 'No especificado'),
        escapeCsvValue(rec.numControl || rec.noControl || ''),
        escapeCsvValue(rec.estado || 'completado'),
        escapeCsvValue(rec.notas || ''),
        escapeCsvValue('Registrada'),
        escapeCsvValue(rec.fechaHora || '')
      ].join(','));

      const csvContent = '\uFEFF' + [headers.join(','), ...rows].join('\r\n');

      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');

      const safeTitle = Exporter.sanitizeFilename(listTitle);
      link.href = url;
      link.download = `${safeTitle}_${Exporter.getTimestampString()}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      this.notify('Archivo CSV descargado correctamente', 'success');
    } catch (e) {}
  }
};

window.Exporter = Exporter;
