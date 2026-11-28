// Excel builders for the BVGC Progress Book and Log Book.
// The same code makes the blank templates and each pilot's filled-in export.
const ExcelJS = require('exceljs');
const path = require('path');
const { SYLLABUS, PRE_SOLO } = require('./syllabus');

const C = { dark: 'FF143A1C', green: 'FF1D4D27', mid: 'FF2E6B3A', accent: 'FF94C45C', pale: 'FFEAF3E6', pale2: 'FFF6FAF4', done: 'FFCDE7C4', grey: 'FF6B7A6F', white: 'FFFFFFFF' };
const fill = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
const thin = { style: 'thin', color: { argb: 'FFBFD3BA' } };
const border = { top: thin, left: thin, bottom: thin, right: thin };
const LOGO = path.join(__dirname, 'assets', 'logo-wide.png');
const toDate = (ms) => (ms ? new Date(ms) : null);
const CLUB = 'British Virtual Gliding Club';
const DISCLAIMER = 'Virtual training record for the British Virtual Gliding Club (Roblox). Based on the BGA syllabus — not valid for real-world flying training.';

function titleBlock(ws, wb, cols, title, subtitle) {
  ws.mergeCells(1, 1, 1, cols); ws.mergeCells(2, 1, 2, cols);
  const t = ws.getCell(1, 1); t.value = title;
  t.font = { name: 'Calibri', size: 18, bold: true, color: { argb: C.white } }; t.fill = fill(C.dark);
  t.alignment = { vertical: 'middle', indent: 1 }; ws.getRow(1).height = 34;
  const s = ws.getCell(2, 1); s.value = subtitle;
  s.font = { size: 10, italic: true, color: { argb: C.accent } }; s.fill = fill(C.dark);
  s.alignment = { vertical: 'middle', indent: 1 }; ws.getRow(2).height = 18;
}
function header(ws, rowNo, labels, widths) {
  const r = ws.getRow(rowNo);
  labels.forEach((l, k) => {
    const cell = r.getCell(k + 1); cell.value = l;
    cell.font = { bold: true, color: { argb: C.white } }; cell.fill = fill(C.green);
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true }; cell.border = border;
    if (widths) ws.getColumn(k + 1).width = widths[k];
  });
  r.height = 22;
}
function coverSheet(wb, title, rows, extra = []) {
  const ws = wb.addWorksheet('Cover', { views: [{ showGridLines: false }], properties: { tabColor: { argb: C.green } } });
  ws.getColumn(1).width = 3; ws.getColumn(2).width = 26; ws.getColumn(3).width = 52;
  for (let r = 1; r <= 40; r++) for (let c = 1; c <= 4; c++) ws.getCell(r, c).fill = fill(C.pale2);
  const img = wb.addImage({ filename: LOGO, extension: 'png' });
  ws.addImage(img, { tl: { col: 1, row: 1 }, ext: { width: 470, height: 150 } });
  ws.mergeCells('B10:C10');
  Object.assign(ws.getCell('B10'), { value: title });
  ws.getCell('B10').font = { size: 22, bold: true, color: { argb: C.green } };
  ws.getRow(10).height = 34;
  let r = 12;
  for (const [label, value, fmt] of rows) {
    const a = ws.getCell(r, 2), b = ws.getCell(r, 3);
    a.value = label; a.font = { bold: true, color: { argb: C.white } }; a.fill = fill(C.green); a.border = border; a.alignment = { indent: 1, vertical: 'middle' };
    b.value = value ?? null; b.fill = fill(C.white); b.border = border; b.alignment = { indent: 1, vertical: 'middle', horizontal: 'left' };
    if (fmt) b.numFmt = fmt;
    ws.getRow(r).height = 22; r++;
  }
  r++;
  for (const line of [...extra, DISCLAIMER]) {
    ws.mergeCells(r, 2, r, 3);
    const c = ws.getCell(r, 2); c.value = line; c.font = { italic: true, size: 9, color: { argb: C.grey } }; c.alignment = { wrapText: true, vertical: 'top' };
    ws.getRow(r).height = 30; r++;
  }
  ws.pageSetup = { orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 1 };
  return ws;
}

// ===================== PROGRESS BOOK =====================
// data: { bookNo, pilot, discord, started, issuedBy, issuedAt, progress: {key: {briefed:{name,at}, ...}}, theory: [{at, text, name}] }
async function buildProgressBook(data = {}) {
  const wb = new ExcelJS.Workbook();
  wb.creator = CLUB; wb.created = new Date();
  coverSheet(wb, 'SPL Training Progress Book', [
    ['Book number', data.bookNo ?? ''],
    ['Student pilot', data.pilot ?? ''],
    ['Discord', data.discord ?? ''],
    ['Date training started', toDate(data.started), 'dd/mm/yyyy'],
    ['Issued by', data.issuedBy ?? ''],
    ['Issued on', toDate(data.issuedAt), 'dd/mm/yyyy'],
    ['Club', CLUB],
  ], [
    'Each exercise item is recorded as Briefed, Taught and Satisfactory, with the instructor\'s name and date — following the BGA SFCL SPL Training Progress Card (Nov 2025, exercises 1–17).',
    'Items marked BI(S) can be signed by a BI(S) or FI(S). All other items need an FI(S) or above.',
  ]);

  // ---- training record ----
  const ws = wb.addWorksheet('Training Record', { views: [{ state: 'frozen', ySplit: 5, showGridLines: false }], properties: { tabColor: { argb: C.accent } } });
  const COLS = 9;
  titleBlock(ws, wb, COLS, `SPL Training Progress Book${data.bookNo ? ` — ${data.bookNo}` : ''}${data.pilot ? ` — ${data.pilot}` : ''}`,
    'Based on the BGA SFCL SPL Training Progress Card (Nov 2025 v1.4) · exercises 1–17');
  // two-row header
  const widths = [9, 62, 8, 18, 12, 18, 12, 18, 12];
  header(ws, 4, ['Ex', 'Exercise', 'Level', 'Briefed', '', 'Taught', '', 'Satisfactory', ''], widths);
  header(ws, 5, ['', '', '', 'Name', 'Date', 'Name', 'Date', 'Name', 'Date']);
  ws.mergeCells('A4:A5'); ws.mergeCells('B4:B5'); ws.mergeCells('C4:C5'); ws.mergeCells('D4:E4'); ws.mergeCells('F4:G4'); ws.mergeCells('H4:I4');
  let r = 6;
  const ranges = {};
  for (const s of SYLLABUS) {
    ws.mergeCells(r, 1, r, COLS);
    const head = ws.getCell(r, 1);
    head.value = `${s.id === 'opt' ? 'Optional' : `Exercise ${s.id}`} · ${s.title}${s.note ? `   (${s.note})` : ''}`;
    head.font = { bold: true, color: { argb: C.white } }; head.fill = fill(C.mid); head.alignment = { indent: 1, vertical: 'middle' };
    ws.getRow(r).height = 20; r++;
    const first = r;
    s.items.forEach((it, n) => {
      const row = ws.getRow(r);
      const p = data.progress?.[it.key] ?? {};
      row.values = [s.id, it.text, it.level === 'BI' ? 'BI(S)' : 'FI(S)',
        p.briefed?.name ?? null, toDate(p.briefed?.at), p.taught?.name ?? null, toDate(p.taught?.at), p.satisfactory?.name ?? null, toDate(p.satisfactory?.at)];
      for (let c = 1; c <= COLS; c++) {
        const cell = row.getCell(c);
        cell.border = border; cell.fill = fill(n % 2 ? C.pale2 : C.white);
        cell.alignment = { vertical: 'middle', wrapText: c === 2, horizontal: [1, 3, 5, 7, 9].includes(c) ? 'center' : 'left' };
        if ([5, 7, 9].includes(c)) cell.numFmt = 'dd/mm/yyyy';
      }
      row.getCell(1).font = { color: { argb: C.grey }, size: 9 };
      row.getCell(3).font = { bold: true, size: 9, color: { argb: it.level === 'BI' ? C.mid : C.grey } };
      r++;
    });
    ranges[s.id] = [first, r - 1];
  }
  // whole row turns green once "Satisfactory" has a date
  ws.addConditionalFormatting({ ref: `A6:I${r}`, rules: [{ type: 'expression', priority: 1, formulae: ['AND($I6<>"",$C6<>"")'], style: { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: C.done } } } }] });
  ws.pageSetup = { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '4:5' };

  // ---- summary ----
  const sm = wb.addWorksheet('Summary', { views: [{ showGridLines: false }], properties: { tabColor: { argb: C.green } } });
  titleBlock(sm, wb, 6, 'Progress summary', 'Updates automatically from the Training Record sheet');
  header(sm, 4, ['Exercise', 'Title', 'Items', 'Briefed', 'Taught', 'Satisfactory'], [12, 58, 9, 11, 11, 14]);
  sm.getColumn(7).width = 14; const h7 = sm.getCell(4, 7); h7.value = 'Complete'; Object.assign(h7, {}); h7.font = { bold: true, color: { argb: C.white } }; h7.fill = fill(C.green); h7.border = border; h7.alignment = { horizontal: 'center', vertical: 'middle' };
  let sr = 5;
  for (const s of SYLLABUS) {
    const [a, b] = ranges[s.id], TR = `'Training Record'`;
    const row = sm.getRow(sr);
    row.values = [s.id === 'opt' ? 'Optional' : s.id, s.title, b - a + 1,
      { formula: `COUNT(${TR}!E${a}:E${b})` }, { formula: `COUNT(${TR}!G${a}:G${b})` }, { formula: `COUNT(${TR}!I${a}:I${b})` }, { formula: `F${sr}/C${sr}` }];
    for (let c = 1; c <= 7; c++) { const cell = row.getCell(c); cell.border = border; cell.fill = fill(sr % 2 ? C.white : C.pale2); cell.alignment = { vertical: 'middle', horizontal: c === 2 ? 'left' : 'center' }; }
    row.getCell(7).numFmt = '0%';
    if (PRE_SOLO.includes(s.id)) row.getCell(1).font = { bold: true, color: { argb: C.mid } };
    sr++;
  }
  const tot = sm.getRow(sr);
  tot.values = ['TOTAL', '', { formula: `SUM(C5:C${sr - 1})` }, { formula: `SUM(D5:D${sr - 1})` }, { formula: `SUM(E5:E${sr - 1})` }, { formula: `SUM(F5:F${sr - 1})` }, { formula: `F${sr}/C${sr}` }];
  for (let c = 1; c <= 7; c++) { const cell = tot.getCell(c); cell.font = { bold: true, color: { argb: C.white } }; cell.fill = fill(C.green); cell.border = border; cell.alignment = { horizontal: 'center' }; }
  tot.getCell(7).numFmt = '0%';
  sm.addConditionalFormatting({ ref: `G5:G${sr - 1}`, rules: [{ type: 'dataBar', priority: 1, minLength: 0, maxLength: 100, cfvo: [{ type: 'num', value: 0 }, { type: 'num', value: 1 }], color: { argb: 'FF5DA845' } }] });
  sm.getCell(`B${sr + 2}`).value = 'Bold exercise numbers are required before first solo (plus one launch type: 11a or 11b).';
  sm.getCell(`B${sr + 2}`).font = { italic: true, size: 9, color: { argb: C.grey } };
  sm.pageSetup = { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 1 };

  // ---- theory / other training ----
  const th = wb.addWorksheet('Theory & Notes', { views: [{ state: 'frozen', ySplit: 4, showGridLines: false }] });
  titleBlock(th, wb, 4, 'Theoretical knowledge & other training', 'Brief details of SPL theoretical knowledge or other training');
  header(th, 4, ['Date', 'Details', 'Instructor', 'Signed'], [13, 80, 22, 14]);
  const theory = data.theory ?? [];
  for (let k = 0; k < Math.max(40, theory.length + 10); k++) {
    const t = theory[k]; const row = th.getRow(5 + k);
    row.values = [toDate(t?.at), t?.text ?? null, t?.name ?? null, null];
    for (let c = 1; c <= 4; c++) { const cell = row.getCell(c); cell.border = border; cell.fill = fill(k % 2 ? C.pale2 : C.white); cell.alignment = { vertical: 'top', wrapText: c === 2 }; }
    row.getCell(1).numFmt = 'dd/mm/yyyy';
  }
  wb.views = [{ activeTab: 1 }];
  return wb.xlsx.writeBuffer();
}

// ===================== LOG BOOK =====================
const CAPACITIES = ['P2 (dual)', 'P1 (solo)', 'P1 (instructing)', 'P1 (passenger)'];
const LAUNCHES = ['Winch', 'Aerotow', 'Self-launch', 'Bungee', 'Car'];
// data: { pilot, discord, entries: [{date (ms), glider, reg, capacity, launch, site, minutes, instructor, exercises, remarks, by}] }
async function buildLogBook(data = {}) {
  const wb = new ExcelJS.Workbook();
  wb.creator = CLUB; wb.created = new Date();
  const entries = data.entries ?? [];
  coverSheet(wb, 'Pilot Log Book', [
    ['Pilot', data.pilot ?? ''],
    ['Discord', data.discord ?? ''],
    ['Flights recorded', entries.length || null],
    ['Exported', data.pilot ? new Date() : null, 'dd/mm/yyyy'],
    ['Club', CLUB],
  ], ['Layout follows a standard BGA glider pilot logbook: date, type, registration, capacity, launch method and site, flight time and remarks. Totals are on the Totals sheet.']);

  const ws = wb.addWorksheet('Log Book', { views: [{ state: 'frozen', ySplit: 4, showGridLines: false }], properties: { tabColor: { argb: C.accent } } });
  const COLS = 11, ROWS = Math.max(500, entries.length + 100), last = 4 + ROWS;
  titleBlock(ws, wb, COLS, `Pilot Log Book${data.pilot ? ` — ${data.pilot}` : ''}`, 'Capacity and Launch have drop-down lists · Flight time as h:mm (e.g. 0:25)');
  header(ws, 4, ['No.', 'Date', 'Glider type', 'Reg / Comp No.', 'Capacity', 'Launch', 'Launch site', 'Flight time', 'Instructor / P1', 'Exercises / Remarks', 'Entered by'],
    [6, 12, 16, 14, 16, 12, 18, 11, 20, 46, 18]);
  for (let k = 0; k < ROWS; k++) {
    const e = entries[k], row = ws.getRow(5 + k);
    row.values = [e ? k + 1 : null, toDate(e?.date), e?.glider ?? null, e?.reg ?? null, e?.capacity ?? null, e?.launch ?? null, e?.site ?? null,
      e ? e.minutes / 1440 : null, e?.instructor ?? null, e ? [e.exercises, e.remarks].filter(Boolean).join(' — ') || null : null, e?.by ?? null];
    for (let c = 1; c <= COLS; c++) { const cell = row.getCell(c); cell.border = border; cell.fill = fill(k % 2 ? C.pale2 : C.white); cell.alignment = { vertical: 'middle', wrapText: c === 10, horizontal: [1, 2, 6, 8].includes(c) ? 'center' : 'left' }; }
    row.getCell(2).numFmt = 'dd/mm/yyyy'; row.getCell(8).numFmt = '[h]:mm';
  }
  ws.dataValidations.add(`E5:E${last}`, { type: 'list', allowBlank: true, formulae: [`"${CAPACITIES.join(',')}"`] });
  ws.dataValidations.add(`F5:F${last}`, { type: 'list', allowBlank: true, formulae: [`"${LAUNCHES.join(',')}"`] });
  ws.pageSetup = { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '4:4' };

  // ---- totals ----
  const t = wb.addWorksheet('Totals', { views: [{ showGridLines: false }], properties: { tabColor: { argb: C.green } } });
  titleBlock(t, wb, 3, 'Totals', 'Updates automatically from the Log Book sheet');
  header(t, 4, ['', 'Flights', 'Hours (h:mm)'], [26, 12, 14]);
  const L = `'Log Book'`, rng = (col) => `${L}!${col}5:${col}${last}`;
  const lines = [
    ['All flights', `COUNT(${rng('B')})`, `SUM(${rng('H')})`],
    ['P1 (all)', `COUNTIF(${rng('E')},"P1*")`, `SUMIF(${rng('E')},"P1*",${rng('H')})`],
    ['P2 (dual)', `COUNTIF(${rng('E')},"P2*")`, `SUMIF(${rng('E')},"P2*",${rng('H')})`],
    ...CAPACITIES.slice(1).map(cap => [`   ${cap}`, `COUNTIF(${rng('E')},"${cap}")`, `SUMIF(${rng('E')},"${cap}",${rng('H')})`]),
    ...LAUNCHES.map(l => [`${l} launches`, `COUNTIF(${rng('F')},"${l}")`, `SUMIF(${rng('F')},"${l}",${rng('H')})`]),
  ];
  lines.forEach(([label, f1, f2], k) => {
    const row = t.getRow(5 + k);
    row.values = [label, { formula: f1 }, { formula: f2 }];
    for (let c = 1; c <= 3; c++) { const cell = row.getCell(c); cell.border = border; cell.fill = fill(k === 0 ? C.done : (k % 2 ? C.pale2 : C.white)); cell.alignment = { horizontal: c === 1 ? 'left' : 'center', indent: c === 1 ? 1 : 0 }; }
    row.getCell(3).numFmt = '[h]:mm';
    if (k === 0) row.font = { bold: true };
  });
  const lr = 5 + lines.length + 1;
  t.getCell(`A${lr}`).value = 'Last flight'; t.getCell(`A${lr}`).font = { bold: true };
  t.pageSetup = { orientation: 'portrait', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 1 };
  t.getCell(`B${lr}`).value = { formula: `IF(COUNT(${rng('B')})=0,"",MAX(${rng('B')}))` }; t.getCell(`B${lr}`).numFmt = 'dd/mm/yyyy';
  wb.views = [{ activeTab: 1 }];
  return wb.xlsx.writeBuffer();
}

module.exports = { buildProgressBook, buildLogBook, CAPACITIES, LAUNCHES };
