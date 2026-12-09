import ExcelJS from 'exceljs';
import type { EventRecord, RsvpRecord, RsvpStatus } from './store/types.js';
import { computeEventStats, formatEventDateRange, statusLabel } from './utils.js';

const MIN_PRINT_ROWS = 30;

const STATUS_SORT_ORDER: Record<RsvpStatus, number> = {
  yes: 0,
  maybe: 1,
  no: 2,
};

const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FFD9CCB4' } },
  bottom: { style: 'thin', color: { argb: 'FFD9CCB4' } },
  left: { style: 'thin', color: { argb: 'FFD9CCB4' } },
  right: { style: 'thin', color: { argb: 'FFD9CCB4' } },
};

const COUNTER_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FFC8A253' } },
  bottom: { style: 'thin', color: { argb: 'FFC8A253' } },
  left: { style: 'thin', color: { argb: 'FFC8A253' } },
  right: { style: 'thin', color: { argb: 'FFC8A253' } },
};

function sanitizeExcelText(val: string): string {
  const str = String(val ?? '');
  return /^[=+\-@]/.test(str) ? `'${str}` : str;
}

export async function buildRsvpsExcel(
  event: EventRecord,
  rsvps: RsvpRecord[]
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Inviti di Comunità';
  workbook.created = new Date();
  workbook.modified = new Date();

  const sheet = workbook.addWorksheet('Adesioni', {
    views: [{ state: 'frozen', ySplit: 4, showGridLines: true }],
    pageSetup: {
      paperSize: 9, // A4
      orientation: 'portrait',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: rsvps.length <= MIN_PRINT_ROWS ? 1 : 0,
      horizontalCentered: true,
      margins: {
        left: 0.35,
        right: 0.35,
        top: 0.4,
        bottom: 0.4,
        header: 0.2,
        footer: 0.2,
      },
      printTitlesRow: '1:4',
    },
  });

  // 5 colonne essenziali calibrate per 1 pagina A4 verticale
  sheet.columns = [
    { key: 'idx', width: 5 },
    { key: 'guestName', width: 30 },
    { key: 'status', width: 14 },
    { key: 'totalPeople', width: 15 },
    { key: 'notes', width: 34 },
  ];

  // --- RIGA 1: Titolo della Convivenza / Evento in forte risalto ---
  sheet.mergeCells('A1:E1');
  const titleCell = sheet.getCell('A1');
  titleCell.value = sanitizeExcelText(event.title.toUpperCase());
  titleCell.font = {
    name: 'Calibri',
    size: 16,
    bold: true,
    color: { argb: 'FFFFFFFF' },
  };
  titleCell.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF7B2D26' }, // Bordeaux liturgico
  };
  titleCell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  sheet.getRow(1).height = 34;

  // --- RIGA 2: Sottotitolo con Comunità, Data e Luogo ---
  sheet.mergeCells('A2:E2');
  const metaParts = [
    event.community,
    formatEventDateRange(event.eventDate, event.eventEndDate),
    event.location,
  ].filter(Boolean);
  const subCell = sheet.getCell('A2');
  subCell.value = sanitizeExcelText(metaParts.join('  ·  '));
  subCell.font = {
    name: 'Calibri',
    size: 10.5,
    italic: true,
    bold: true,
    color: { argb: 'FF5B4D42' },
  };
  subCell.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFF6ECD6' }, // Pergamena oro chiaro
  };
  subCell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  subCell.border = {
    bottom: { style: 'medium', color: { argb: 'FFB58932' } },
  };
  sheet.getRow(2).height = 22;

  // --- RIGA 3: Spaziatura leggera ---
  sheet.getRow(3).height = 8;

  // --- RIGA 4: Intestazioni Colonne ad alto contrasto ---
  const headerRow = sheet.getRow(4);
  headerRow.values = [
    '#',
    'NOME / FAMIGLIA',
    'STATO',
    'TOTALE PERSONE',
    'NOTE / ESIGENZE ALIMENTARI',
  ];
  headerRow.height = 26;
  headerRow.eachCell((cell, colNumber) => {
    cell.font = {
      name: 'Calibri',
      size: 11,
      bold: true,
      color: { argb: 'FFFFFFFF' },
    };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF3B2D23' }, // Inchiostro caldo scuro
    };
    cell.alignment = {
      vertical: 'middle',
      horizontal: colNumber === 2 || colNumber === 5 ? 'left' : 'center',
      wrapText: true,
    };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF3B2D23' } },
      bottom: { style: 'medium', color: { argb: 'FFB58932' } },
      left: { style: 'thin', color: { argb: 'FF5B4D42' } },
      right: { style: 'thin', color: { argb: 'FF5B4D42' } },
    };
  });

  // Ordinamento: Presenti -> In Forse -> Assenti
  const sortedRsvps = [...rsvps].sort((a, b) => {
    const orderDiff = STATUS_SORT_ORDER[a.status] - STATUS_SORT_ORDER[b.status];
    if (orderDiff !== 0) return orderDiff;
    return a.guestName.localeCompare(b.guestName, 'it');
  });

  const totalRows = Math.max(MIN_PRINT_ROWS, sortedRsvps.length);
  const firstDataRow = 5;
  const lastDataRow = firstDataRow + totalRows - 1;

  for (let i = 0; i < totalRows; i++) {
    const rowNum = firstDataRow + i;
    const r = sortedRsvps[i];
    const row = sheet.getRow(rowNum);
    row.height = 20;

    if (r) {
      const totalPeople = r.status === 'no' ? 0 : 1 + Math.max(0, r.companionsCount);
      row.values = [
        i + 1,
        sanitizeExcelText(r.guestName),
        statusLabel(r.status),
        totalPeople,
        sanitizeExcelText(r.dietaryNotes),
      ];
    } else {
      row.values = [i + 1, '', '', '', ''];
    }

    // Stili base + riempimento statico per anteprima immediata anche su smartphone
    let bgArgb = i % 2 === 0 ? 'FFFFFFFF' : 'FFFAF7F0';
    let fontArgb = 'FF261E18';
    if (r?.status === 'yes') {
      bgArgb = 'FFE9F2EA'; // Verde ulivo chiaro
      fontArgb = 'FF244327';
    } else if (r?.status === 'maybe') {
      bgArgb = 'FFFFF4D6'; // Ambra chiaro
      fontArgb = 'FF7A5816';
    } else if (r?.status === 'no') {
      bgArgb = 'FFFCEAE8'; // Terracotta/rosso chiaro
      fontArgb = 'FF7B2D26';
    }

    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      if (colNumber > 5) return;
      cell.font = {
        name: 'Calibri',
        size: 10,
        bold: colNumber === 3 || colNumber === 4,
        color: { argb: colNumber === 1 && !r ? 'FF9E8F7F' : fontArgb },
      };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: bgArgb },
      };
      cell.alignment = {
        vertical: 'middle',
        horizontal: colNumber === 2 || colNumber === 5 ? 'left' : 'center',
        wrapText: colNumber === 5,
      };
      cell.border = THIN_BORDER;
    });
  }

  // --- FORMATTAZIONE CONDIZIONALE NATIVA EXCEL sulle 30+ righe ---
  // Così anche modificando lo stato a mano in Excel la riga cambia colore automaticamente
  const dataRange = `A${firstDataRow}:E${lastDataRow}`;
  sheet.addConditionalFormatting({
    ref: dataRange,
    rules: [
      {
        type: 'expression',
        priority: 1,
        formulae: [`=$C${firstDataRow}="Partecipo"`],
        style: {
          fill: {
            type: 'pattern',
            pattern: 'solid',
            bgColor: { argb: 'FFE9F2EA' },
            fgColor: { argb: 'FFE9F2EA' },
          },
          font: { color: { argb: 'FF244327' } },
        },
      },
      {
        type: 'expression',
        priority: 2,
        formulae: [`=$C${firstDataRow}="Forse"`],
        style: {
          fill: {
            type: 'pattern',
            pattern: 'solid',
            bgColor: { argb: 'FFFFF4D6' },
            fgColor: { argb: 'FFFFF4D6' },
          },
          font: { color: { argb: 'FF7A5816' } },
        },
      },
      {
        type: 'expression',
        priority: 3,
        formulae: [`=$C${firstDataRow}="Non posso"`],
        style: {
          fill: {
            type: 'pattern',
            pattern: 'solid',
            bgColor: { argb: 'FFFCEAE8' },
            fgColor: { argb: 'FFFCEAE8' },
          },
          font: { color: { argb: 'FF7B2D26' } },
        },
      },
    ],
  });

  // --- SPAZIO PRIMA DEI 3 COUNTER SUL FONDO PAGINA ---
  const spacerRowNum = lastDataRow + 1;
  sheet.getRow(spacerRowNum).height = 10;

  // --- 3 COUNTER RIEPILOGATIVI IN FONDO PAGINA CON FORMULE DINAMICHE ---
  const stats = computeEventStats(rsvps);
  const statusRange = `C${firstDataRow}:C${lastDataRow}`;
  const peopleRange = `D${firstDataRow}:D${lastDataRow}`;

  const counterSpecs: Array<{
    rowNum: number;
    label: string;
    nucleiFormula: string;
    nucleiResult: number;
    peopleFormula: string | null;
    peopleResult: number | null;
    peopleSuffix: string;
    bgArgb: string;
    textArgb: string;
  }> = [
    {
      rowNum: spacerRowNum + 1,
      label: 'PRESENTI (Partecipo)',
      nucleiFormula: `COUNTIF(${statusRange},"Partecipo")`,
      nucleiResult: stats.yesResponses,
      peopleFormula: `SUMIF(${statusRange},"Partecipo",${peopleRange})`,
      peopleResult: stats.confirmedPeople,
      peopleSuffix: 'persone totali confermate',
      bgArgb: 'FFD9EAD9',
      textArgb: 'FF1F4022',
    },
    {
      rowNum: spacerRowNum + 2,
      label: 'IN FORSE (Forse)',
      nucleiFormula: `COUNTIF(${statusRange},"Forse")`,
      nucleiResult: stats.maybeResponses,
      peopleFormula: `SUMIF(${statusRange},"Forse",${peopleRange})`,
      peopleResult: stats.maybePeople,
      peopleSuffix: 'persone in forse',
      bgArgb: 'FFFBECB9',
      textArgb: 'FF6B4C0E',
    },
    {
      rowNum: spacerRowNum + 3,
      label: 'ASSENTI (Non posso)',
      nucleiFormula: `COUNTIF(${statusRange},"Non posso")`,
      nucleiResult: stats.noResponses,
      peopleFormula: null,
      peopleResult: null,
      peopleSuffix: 'risposte negative',
      bgArgb: 'FFF6D8D5',
      textArgb: 'FF7B2D26',
    },
  ];

  for (const spec of counterSpecs) {
    const r = sheet.getRow(spec.rowNum);
    r.height = 24;

    sheet.mergeCells(`A${spec.rowNum}:B${spec.rowNum}`);
    const labelCell = sheet.getCell(`A${spec.rowNum}`);
    labelCell.value = spec.label;

    const nucleiCell = sheet.getCell(`C${spec.rowNum}`);
    nucleiCell.value = {
      formula: spec.nucleiFormula,
      result: spec.nucleiResult,
    };
    nucleiCell.numFmt = '0" nuclei"';

    const peopleCell = sheet.getCell(`D${spec.rowNum}`);
    if (spec.peopleFormula !== null && spec.peopleResult !== null) {
      peopleCell.value = {
        formula: spec.peopleFormula,
        result: spec.peopleResult,
      };
      peopleCell.numFmt = '0';
    } else {
      peopleCell.value = '—';
    }

    const descCell = sheet.getCell(`E${spec.rowNum}`);
    descCell.value = spec.peopleSuffix;

    for (let col = 1; col <= 5; col++) {
      const cell = r.getCell(col);
      cell.font = {
        name: 'Calibri',
        size: col === 4 ? 12 : 10.5,
        bold: col !== 5,
        italic: col === 5,
        color: { argb: spec.textArgb },
      };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: spec.bgArgb },
      };
      cell.alignment = {
        vertical: 'middle',
        horizontal: col === 1 || col === 5 ? 'left' : 'center',
      };
      cell.border = COUNTER_BORDER;
    }
  }

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}
