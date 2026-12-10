import type { SqlCellValue } from '../engine/types';

export function formatCellForDisplay(value: SqlCellValue): string {
  if (value === null || value === undefined) {
    return 'NULL';
  }
  if (value instanceof Uint8Array) {
    return `<BLOB ${value.byteLength} bytes>`;
  }
  return String(value);
}

function escapeCsvCell(value: SqlCellValue): string {
  if (value === null || value === undefined) {
    return '';
  }
  const str =
    value instanceof Uint8Array
      ? `<BLOB ${value.byteLength} bytes>`
      : String(value);

  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function serializeToCsv(columns: string[], rows: SqlCellValue[][]): string {
  const headerLine = columns.map((col) => escapeCsvCell(col)).join(',');
  const bodyLines = rows.map((row) => row.map((cell) => escapeCsvCell(cell)).join(','));
  return [headerLine, ...bodyLines].join('\r\n');
}

export function serializeToTsv(columns: string[], rows: SqlCellValue[][]): string {
  const headerLine = columns.join('\t');
  const bodyLines = rows.map((row) =>
    row
      .map((cell) => {
        if (cell === null || cell === undefined) return 'NULL';
        if (cell instanceof Uint8Array) return `<BLOB ${cell.byteLength} bytes>`;
        return String(cell).replace(/[\t\r\n]+/g, ' ');
      })
      .join('\t'),
  );
  return [headerLine, ...bodyLines].join('\n');
}

export function downloadCsvFile(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
