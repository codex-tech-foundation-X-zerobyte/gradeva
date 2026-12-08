import readXlsxFile from 'read-excel-file/browser';
import { mapHeader } from '../setup/logic';

const cell = (v: unknown): string => {
  if (v === null || v === undefined) return '';
  let s = v instanceof Date ? v.toISOString().slice(0, 10) : String(v);
  s = s.replace(/\s*[\r\n]+\s*/g, ' ').trim(); // a line break inside a cell would split one pupil into two rows
  return /[",]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Turns spreadsheet rows into CSV text, so Excel and CSV files share one parser. Empty rows are dropped. */
export function rowsToCsv(rows: unknown[][]): string {
  return rows.filter((r) => r.some((v) => v !== null && v !== undefined && String(v).trim() !== '')).map((r) => r.map(cell).join(',')).join('\n');
}

type Sheet = { sheet: string; data: unknown[][] };
/** The sheet that holds the pupils: the first whose top row looks like our column headings, else the first sheet with any data. */
export function pickSheet(sheets: Sheet[]): Sheet | null {
  const filled = sheets.filter((s) => s.data.some((r) => r.some((v) => String(v ?? '').trim() !== '')));
  const firstRow = (s: Sheet) => (s.data.find((r) => r.some((v) => String(v ?? '').trim() !== '')) ?? []).map((v) => String(v ?? ''));
  return filled.find((s) => mapHeader(firstRow(s))) ?? filled[0] ?? null;
}

/** Reads a .xlsx or a CSV file as CSV text. Phone numbers in Excel often lose their leading zero; the phone check puts it back. */
export async function fileToCsv(file: File): Promise<string> {
  if (/\.xlsx$/i.test(file.name)) {
    const sheets = (await readXlsxFile(file)) as unknown as Sheet[];
    const pick = pickSheet(sheets);
    return pick ? rowsToCsv(pick.data) : '';
  }
  return file.text();
}
