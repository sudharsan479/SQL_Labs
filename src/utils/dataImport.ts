export interface ParsedTabularImport {
  suggestedTableName: string;
  columns: { name: string; type: 'INTEGER' | 'REAL' | 'TEXT' }[];
  rows: (string | number | null)[][];
}

export function sanitizeSqlIdentifier(raw: string, fallback = 'imported_table'): string {
  const cleaned = raw
    .replace(/\.[^/.]+$/, '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');

  if (!cleaned) return fallback;
  return /^[0-9]/.test(cleaned) ? `t_${cleaned}` : cleaned;
}

function parseCsvMatrix(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i];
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
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      if (row.some((cell) => cell.trim() !== '')) {
        rows.push(row);
      }
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    if (row.some((cell) => cell.trim() !== '')) {
      rows.push(row);
    }
  }

  return rows;
}

function inferColumnType(values: string[]): 'INTEGER' | 'REAL' | 'TEXT' {
  let hasValue = false;
  let allInt = true;
  let allFloat = true;

  for (const raw of values) {
    const trimmed = raw.trim();
    if (!trimmed || trimmed.toUpperCase() === 'NULL') continue;
    hasValue = true;
    if (!/^-?\d+$/.test(trimmed)) {
      allInt = false;
    }
    if (!/^-?\d+(\.\d+)?$/.test(trimmed)) {
      allFloat = false;
    }
  }

  if (!hasValue) return 'TEXT';
  if (allInt) return 'INTEGER';
  if (allFloat) return 'REAL';
  return 'TEXT';
}

function coerceValue(
  raw: string | number | boolean | null | undefined,
  type: 'INTEGER' | 'REAL' | 'TEXT',
): string | number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') return raw;
  if (typeof raw === 'boolean') return raw ? 1 : 0;

  const trimmed = String(raw).trim();
  if (!trimmed || trimmed.toUpperCase() === 'NULL') return null;
  if (type === 'INTEGER') {
    const n = Number.parseInt(trimmed, 10);
    return Number.isNaN(n) ? null : n;
  }
  if (type === 'REAL') {
    const n = Number.parseFloat(trimmed);
    return Number.isNaN(n) ? null : n;
  }
  return String(raw);
}

export function parseCsvForSqlite(filename: string, content: string): ParsedTabularImport {
  const matrix = parseCsvMatrix(content);
  if (matrix.length < 1) {
    throw new Error('The CSV file is empty.');
  }

  const rawHeaders = matrix[0];
  const dataRows = matrix.slice(1);
  const usedNames = new Set<string>();

  const columns = rawHeaders.map((hdr, idx) => {
    let colName = sanitizeSqlIdentifier(hdr, `col_${idx + 1}`);
    let suffix = 2;
    while (usedNames.has(colName)) {
      colName = `${colName}_${suffix++}`;
    }
    usedNames.add(colName);

    const sampleValues = dataRows.slice(0, 200).map((r) => r[idx] ?? '');
    const type = inferColumnType(sampleValues);
    return { name: colName, type };
  });

  const rows = dataRows.map((rawRow) =>
    columns.map((col, idx) => coerceValue(rawRow[idx] ?? null, col.type)),
  );

  return {
    suggestedTableName: sanitizeSqlIdentifier(filename, 'csv_data'),
    columns,
    rows,
  };
}

export function parseJsonForSqlite(filename: string, content: string): ParsedTabularImport {
  const parsed: unknown = JSON.parse(content);
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error('JSON import requires a non-empty array of objects.');
  }

  const keySet = new Set<string>();
  for (const item of parsed.slice(0, 200)) {
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      for (const k of Object.keys(item)) {
        keySet.add(k);
      }
    }
  }

  const rawKeys = Array.from(keySet);
  if (rawKeys.length === 0) {
    throw new Error('JSON objects do not contain any fields.');
  }

  const usedNames = new Set<string>();
  const columns = rawKeys.map((rawKey, idx) => {
    let colName = sanitizeSqlIdentifier(rawKey, `col_${idx + 1}`);
    let suffix = 2;
    while (usedNames.has(colName)) {
      colName = `${colName}_${suffix++}`;
    }
    usedNames.add(colName);

    const sampleStrings = parsed.slice(0, 200).map((item) => {
      const val = (item as Record<string, unknown>)[rawKey];
      return val === null || val === undefined ? '' : String(val);
    });

    return {
      name: colName,
      rawKey,
      type: inferColumnType(sampleStrings),
    };
  });

  const rows = parsed.map((item) => {
    const obj = (item ?? {}) as Record<string, unknown>;
    return columns.map((col) => {
      const val = obj[col.rawKey];
      if (val !== null && typeof val === 'object') {
        return JSON.stringify(val);
      }
      return coerceValue(val as string | number | boolean | null | undefined, col.type);
    });
  });

  return {
    suggestedTableName: sanitizeSqlIdentifier(filename, 'json_data'),
    columns: columns.map(({ name, type }) => ({ name, type })),
    rows,
  };
}

function sqlLiteral(value: string | number | null): string {
  if (value === null) return 'NULL';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'NULL';
  return `'${value.replace(/'/g, "''")}'`;
}

export function buildCreateAndInsertSql(
  tableName: string,
  parsed: ParsedTabularImport,
): string {
  const safeTable = sanitizeSqlIdentifier(tableName, 'imported_table');
  const colDefs = parsed.columns
    .map((c) => `  "${c.name}" ${c.type}`)
    .join(',\n');

  const ddl = `CREATE TABLE "${safeTable}" (\n${colDefs}\n);`;
  if (parsed.rows.length === 0) {
    return ddl;
  }

  const colList = parsed.columns.map((c) => `"${c.name}"`).join(', ');
  const chunkSize = 200;
  const inserts: string[] = [];

  for (let i = 0; i < parsed.rows.length; i += chunkSize) {
    const chunk = parsed.rows.slice(i, i + chunkSize);
    const valuesBlock = chunk
      .map((row) => `(${row.map((v) => sqlLiteral(v)).join(', ')})`)
      .join(',\n  ');
    inserts.push(`INSERT INTO "${safeTable}" (${colList}) VALUES\n  ${valuesBlock};`);
  }

  return `${ddl}\n\n${inserts.join('\n\n')}`;
}
