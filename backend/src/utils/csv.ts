export const MAX_CSV_BYTES = 2 * 1024 * 1024; // 2 MB
export const MAX_CSV_IMPORT_ROWS = 1000;

export interface ParsedCsvDocument {
  headers: string[];
  rows: string[][];
}

const FORMULA_CONTROL_START_REGEX = /^[=@\t\r]/;
const ARITHMETIC_FORMULA_REGEX = /^[+-][^0-9\s(]/;

export function hasDangerousCsvFormula(value: string): boolean {
  if (!value) return false;
  const trimmedStart = value.replace(/^ +/, '');
  if (FORMULA_CONTROL_START_REGEX.test(value) || FORMULA_CONTROL_START_REGEX.test(trimmedStart)) {
    return true;
  }
  if (ARITHMETIC_FORMULA_REGEX.test(trimmedStart)) {
    return true;
  }
  // Catch expressions like +1+2 or -2*3 in non-phone text cells
  if (/^[+-]\d+[+\-*/=()]/.test(trimmedStart)) {
    return true;
  }
  return false;
}

export function neutralizeCsvCellForExport(value: string | number | null | undefined): string {
  const str = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replaceAll('"', '""')}"`;
  }
  return safe;
}

export function parseCsvContentStrict(rawCsv: string): ParsedCsvDocument {
  if (!rawCsv || rawCsv.trim().length === 0) {
    throw new Error('CSV file cannot be empty.');
  }
  if (rawCsv.includes('\0')) {
    throw new Error('CSV file contains invalid binary null bytes.');
  }

  const normalized = rawCsv.replace(/^\uFEFF/, '');
  const records: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i]!;
    const next = normalized[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentField += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentField += ch;
      }
    } else if (ch === '"') {
      if (currentField.length > 0) {
        throw new Error('Malformed CSV: unexpected quote character inside unquoted field.');
      }
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentField);
      currentField = '';
    } else if (ch === '\r' && next === '\n') {
      currentRow.push(currentField);
      records.push(currentRow);
      currentRow = [];
      currentField = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      currentRow.push(currentField);
      records.push(currentRow);
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  if (inQuotes) {
    throw new Error('Malformed CSV: unclosed quoted field.');
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    records.push(currentRow);
  }

  const nonEmptyRecords = records.filter((row) => row.some((cell) => cell.trim().length > 0));
  if (nonEmptyRecords.length < 2) {
    throw new Error('CSV must include a header row and at least one contact row.');
  }

  const headers = nonEmptyRecords[0]!.map((h) => h.trim());
  if (headers.some((h) => h.length === 0)) {
    throw new Error('CSV header columns cannot be blank.');
  }

  const rows = nonEmptyRecords.slice(1);
  if (rows.length > MAX_CSV_IMPORT_ROWS) {
    throw new Error(
      `CSV exceeds the maximum allowed limit of ${MAX_CSV_IMPORT_ROWS} rows per import.`,
    );
  }

  return { headers, rows };
}

export function buildCsvDocument(
  headers: string[],
  rows: Array<Array<string | number | null>>,
): string {
  const headerLine = headers.map((h) => neutralizeCsvCellForExport(h)).join(',');
  const bodyLines = rows.map((row) =>
    row.map((cell) => neutralizeCsvCellForExport(cell)).join(','),
  );
  return [headerLine, ...bodyLines].join('\r\n');
}
