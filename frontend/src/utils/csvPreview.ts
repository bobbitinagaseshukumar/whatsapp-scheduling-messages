import type { CsvImportRowError } from '../types/contacts';

export const CLIENT_MAX_CSV_BYTES = 2 * 1024 * 1024;
export const CLIENT_MAX_CSV_ROWS = 1000;

export interface CsvPreviewData {
  headers: string[];
  previewRows: string[][];
  totalDataRows: number;
}

export function parseCsvForPreview(rawCsv: string): CsvPreviewData {
  if (!rawCsv || rawCsv.trim().length === 0) {
    throw new Error('The selected CSV file is empty.');
  }
  if (rawCsv.includes('\0')) {
    throw new Error('CSV file appears corrupted or binary.');
  }

  const normalized = rawCsv.replace(/^\uFEFF/, '');
  const records: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i]!;
    const next = normalized[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      if (field.length > 0) {
        throw new Error('Malformed CSV quote formatting.');
      }
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(field);
      records.push(row);
      row = [];
      field = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field);
      records.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (inQuotes) {
    throw new Error('Malformed CSV: unclosed quoted cell.');
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    records.push(row);
  }

  const nonEmpty = records.filter((r) => r.some((cell) => cell.trim().length > 0));
  if (nonEmpty.length < 2) {
    throw new Error('CSV must contain a header row and at least one data row.');
  }

  const headers = nonEmpty[0]!.map((h) => h.trim()).filter(Boolean);
  if (headers.length === 0) {
    throw new Error('CSV header columns cannot be empty.');
  }

  const dataRows = nonEmpty.slice(1);
  if (dataRows.length > CLIENT_MAX_CSV_ROWS) {
    throw new Error(`CSV exceeds maximum limit of ${CLIENT_MAX_CSV_ROWS} rows per upload.`);
  }

  return {
    headers,
    previewRows: dataRows.slice(0, 5),
    totalDataRows: dataRows.length,
  };
}

export function guessColumnMapping(headers: string[]) {
  const findMatch = (candidates: string[]) =>
    headers.find((h) => candidates.some((c) => h.toLowerCase().includes(c))) ?? '';

  return {
    fullNameColumn: findMatch(['full_name', 'fullname', 'name', 'contact']) || headers[0] || '',
    phoneColumn:
      findMatch(['phone_e164', 'phone', 'whatsapp', 'mobile', 'number']) || headers[1] || '',
    emailColumn: findMatch(['email', 'mail']),
    companyColumn: findMatch(['company', 'org', 'business']),
    notesColumn: findMatch(['note', 'remark']),
    tagsColumn: findMatch(['tag', 'label', 'group']),
  };
}

function neutralizeCsvValue(value: string | number): string {
  const text = String(value ?? '');
  const guarded = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  if (/[",\r\n]/.test(guarded)) {
    return `"${guarded.replaceAll('"', '""')}"`;
  }
  return guarded;
}

export function buildErrorReportCsvContent(errors: CsvImportRowError[]): string {
  const header = ['Row Number', 'Raw Name', 'Raw Phone', 'Reason']
    .map(neutralizeCsvValue)
    .join(',');
  const lines = errors.map((err) =>
    [err.rowNumber, err.rawName, err.rawPhone, err.reason].map(neutralizeCsvValue).join(','),
  );
  return [header, ...lines].join('\r\n');
}
