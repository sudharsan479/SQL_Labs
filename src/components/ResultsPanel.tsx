import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Bug,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Terminal,
  Wand2,
} from 'lucide-react';
import type { AiBugDiagnosis, QueryExecutionResult, SqlCellValue } from '../engine/types';
import {
  downloadCsvFile,
  formatCellForDisplay,
  serializeToCsv,
  serializeToTsv,
} from '../utils/csvExport';

interface ResultsPanelProps {
  result: QueryExecutionResult | null;
  isExecuting: boolean;
  aiDiagnosis: AiBugDiagnosis | null;
  aiError: string | null;
  aiLoading: boolean;
  onAskAiBugFinder: () => void;
  onApplyAiFix: (fixedSql: string, runImmediately: boolean) => void;
}

type SortDirection = 'asc' | 'desc' | null;

const PAGE_SIZE = 50;

function compareCells(a: SqlCellValue, b: SqlCellValue): number {
  if (a === null || a === undefined) return b === null || b === undefined ? 0 : 1;
  if (b === null || b === undefined) return -1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
}

function isNumericColumn(rows: SqlCellValue[][], colIndex: number): boolean {
  let hasNumber = false;
  for (let i = 0; i < Math.min(rows.length, 30); i++) {
    const val = rows[i][colIndex];
    if (val === null || val === undefined) continue;
    if (typeof val === 'number') {
      hasNumber = true;
    } else {
      return false;
    }
  }
  return hasNumber;
}

export function ResultsPanel({
  result,
  isExecuting,
  aiDiagnosis,
  aiError,
  aiLoading,
  onAskAiBugFinder,
  onApplyAiFix,
}: ResultsPanelProps) {
  const [activeStatementIdx, setActiveStatementIdx] = useState(0);
  const [sortCol, setSortCol] = useState<number | null>(null);
  const [sortDir, setSortDir] = useState<SortDirection>(null);
  const [page, setPage] = useState(1);
  const [copiedCellKey, setCopiedCellKey] = useState<string | null>(null);
  const [copiedAll, setCopiedAll] = useState(false);

  useEffect(() => {
    setSortCol(null);
    setSortDir(null);
    setPage(1);
    setCopiedCellKey(null);
    setCopiedAll(false);

    if (!result || result.statements.length === 0) {
      setActiveStatementIdx(0);
      return;
    }
    const lastResultSetIdx = [...result.statements]
      .reverse()
      .findIndex((s) => s.isResultSet);
    if (lastResultSetIdx !== -1) {
      setActiveStatementIdx(result.statements.length - 1 - lastResultSetIdx);
    } else {
      setActiveStatementIdx(result.statements.length - 1);
    }
  }, [result]);

  const activeStatement = result?.statements[activeStatementIdx] ?? null;

  const sortedRows = useMemo(() => {
    if (!activeStatement) return [];
    if (sortCol === null || sortDir === null) return activeStatement.rows;

    const copy = [...activeStatement.rows];
    copy.sort((r1, r2) => {
      const cmp = compareCells(r1[sortCol], r2[sortCol]);
      return sortDir === 'asc' ? cmp : -cmp;
    });
    return copy;
  }, [activeStatement, sortCol, sortDir]);

  const totalPages = Math.max(1, Math.ceil(sortedRows.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageStart = (safePage - 1) * PAGE_SIZE;
  const pagedRows = sortedRows.slice(pageStart, pageStart + PAGE_SIZE);

  const numericFlags = useMemo(() => {
    if (!activeStatement) return [];
    return activeStatement.columns.map((_, idx) => isNumericColumn(activeStatement.rows, idx));
  }, [activeStatement]);

  const handleSort = (colIndex: number) => {
    setPage(1);
    if (sortCol !== colIndex) {
      setSortCol(colIndex);
      setSortDir('asc');
    } else if (sortDir === 'asc') {
      setSortDir('desc');
    } else {
      setSortCol(null);
      setSortDir(null);
    }
  };

  const handleCopyCell = async (value: SqlCellValue, key: string) => {
    try {
      await navigator.clipboard.writeText(formatCellForDisplay(value));
      setCopiedCellKey(key);
      setTimeout(() => setCopiedCellKey((curr) => (curr === key ? null : curr)), 1200);
    } catch {
      // Clipboard blocked
    }
  };

  const handleCopyAll = async () => {
    if (!activeStatement || !activeStatement.isResultSet) return;
    try {
      const tsv = serializeToTsv(activeStatement.columns, sortedRows);
      await navigator.clipboard.writeText(tsv);
      setCopiedAll(true);
      setTimeout(() => setCopiedAll(false), 1400);
    } catch {
      // Clipboard blocked
    }
  };

  const handleExportCsv = () => {
    if (!activeStatement || !activeStatement.isResultSet) return;
    const csv = serializeToCsv(activeStatement.columns, sortedRows);
    const timestamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    downloadCsvFile(`querylab-results-${timestamp}.csv`, csv);
  };

  const renderAiDiagnosisBox = () => {
    if (!aiLoading && !aiDiagnosis && !aiError) return null;

    return (
      <div className="mt-3 max-w-3xl rounded-lg border border-blue-300 dark:border-blue-900/70 bg-blue-50/70 dark:bg-blue-950/25 p-4 space-y-2.5">
        <div className="flex items-center gap-2 text-xs font-semibold text-blue-800 dark:text-blue-300">
          <Bug className="w-4 h-4 shrink-0" />
          <span>AI Bug Finder</span>
        </div>

        {aiLoading ? (
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Analyzing SQL syntax and active schema...
          </p>
        ) : aiError ? (
          <p className="text-xs text-red-700 dark:text-red-400">{aiError}</p>
        ) : aiDiagnosis ? (
          <>
            <p className="text-xs text-slate-800 dark:text-slate-200 leading-relaxed">
              <span className="font-semibold">{aiDiagnosis.bugLocation}: </span>
              {aiDiagnosis.explanation}
            </p>
            <pre className="p-2.5 rounded border border-slate-300 dark:border-slate-800 bg-white dark:bg-[#0B0F17] text-xs font-mono text-slate-900 dark:text-slate-200 overflow-x-auto whitespace-pre-wrap">
              {aiDiagnosis.fixedSql}
            </pre>
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => onApplyAiFix(aiDiagnosis.fixedSql, false)}
                className="inline-flex items-center gap-1.5 h-7 px-3 rounded text-xs font-medium text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#141B29] hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Wand2 className="w-3.5 h-3.5" />
                <span>Apply Fix</span>
              </button>
              <button
                type="button"
                onClick={() => onApplyAiFix(aiDiagnosis.fixedSql, true)}
                className="inline-flex items-center gap-1.5 h-7 px-3 rounded text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-700"
              >
                <span>Apply &amp; Run</span>
              </button>
            </div>
          </>
        ) : null}
      </div>
    );
  };

  return (
    <section
      aria-label="Query Output"
      className="flex flex-col h-full min-h-0 bg-white dark:bg-[#0B0F17] border-t border-slate-300 dark:border-slate-800/90"
    >
      {/* Output Header Strip */}
      <div className="min-h-9 px-3 py-1.5 flex flex-wrap items-center justify-between gap-3 border-b border-slate-300 dark:border-slate-800/90 bg-[#F4F7FB] dark:bg-[#0E131D] shrink-0">
        <div className="flex items-center gap-3 min-w-0 flex-wrap">
          <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
            Results
          </span>

          {result && (
            <div className="flex items-center gap-2 text-xs whitespace-nowrap tabular-nums">
              {result.status === 'success' ? (
                <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Success</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 font-semibold text-red-600 dark:text-red-400">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>Error</span>
                </span>
              )}

              <span aria-hidden="true" className="text-slate-400">
                ·
              </span>
              <span className="font-mono text-slate-700 dark:text-slate-400">
                {result.durationMs.toFixed(1)} ms
              </span>

              {result.status === 'success' && activeStatement && (
                <>
                  <span aria-hidden="true" className="text-slate-400">
                    ·
                  </span>
                  <span className="text-slate-700 dark:text-slate-400">
                    {activeStatement.isResultSet
                      ? `${activeStatement.rows.length} ${
                          activeStatement.rows.length === 1 ? 'row' : 'rows'
                        }`
                      : `${result.totalRowsAffected} ${
                          result.totalRowsAffected === 1 ? 'row' : 'rows'
                        } affected`}
                  </span>
                </>
              )}
            </div>
          )}

          {result && result.statements.length > 1 && (
            <div className="flex items-center gap-1 pl-2 border-l border-slate-300 dark:border-slate-800">
              {result.statements.map((stmt, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    setActiveStatementIdx(idx);
                    setPage(1);
                    setSortCol(null);
                    setSortDir(null);
                  }}
                  className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors whitespace-nowrap ${
                    idx === activeStatementIdx
                      ? 'bg-slate-800 dark:bg-slate-700 text-white'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800'
                  }`}
                >
                  Stmt {idx + 1}
                  {stmt.isResultSet ? ` (${stmt.rows.length})` : ''}
                </button>
              ))}
            </div>
          )}
        </div>

        {activeStatement && activeStatement.isResultSet && (
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopyAll}
              className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700/80 bg-white dark:bg-[#141B29] hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              {copiedAll ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                  <span>Copy</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700/80 bg-white dark:bg-[#141B29] hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
              <span>Export CSV</span>
            </button>
          </div>
        )}
      </div>

      {/* Main Output Body */}
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        {isExecuting ? (
          <div className="p-4 space-y-2">
            <div className="h-8 w-full rounded bg-slate-200/70 dark:bg-slate-800/60 animate-pulse" />
            <div className="h-8 w-full rounded bg-slate-200/70 dark:bg-slate-800/40 animate-pulse" />
            <div className="h-8 w-5/6 rounded bg-slate-200/70 dark:bg-slate-800/40 animate-pulse" />
          </div>
        ) : !result ? (
          <div className="flex-1 overflow-auto p-6 flex flex-col items-center justify-center text-center">
            <Terminal className="w-6 h-6 text-slate-400 dark:text-slate-600 mb-2" />
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Run a query to view results
            </p>
            {renderAiDiagnosisBox()}
          </div>
        ) : result.status === 'error' && result.error ? (
          <div className="flex-1 overflow-auto p-4">
            <div className="max-w-3xl rounded-lg border border-red-300 dark:border-red-900/60 bg-red-50 dark:bg-red-950/20 p-4 space-y-3">
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-2 text-red-700 dark:text-red-400">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span className="text-sm font-semibold">{result.error.category}</span>
                </div>
                <span className="font-mono text-xs tabular-nums text-red-700 dark:text-red-300/80">
                  Line {result.error.line}, Column {result.error.column}
                </span>
              </div>

              <p className="text-sm text-red-950 dark:text-red-200 font-medium">
                {result.error.message}
              </p>

              <div className="space-y-1">
                <div className="text-[11px] font-semibold text-red-800 dark:text-red-300/80">
                  Statement
                </div>
                <pre className="p-2.5 rounded border border-red-200 dark:border-red-900/50 bg-white dark:bg-[#0B0F17] text-xs font-mono text-slate-900 dark:text-slate-200 overflow-x-auto whitespace-pre-wrap">
                  {result.error.query}
                </pre>
              </div>

              <div className="flex items-center justify-between gap-3 flex-wrap pt-1">
                <div className="text-xs text-slate-800 dark:text-slate-300">
                  <span className="font-semibold">Possible issue: </span>
                  {result.error.hint}
                </div>
                <button
                  type="button"
                  onClick={onAskAiBugFinder}
                  disabled={aiLoading}
                  className="inline-flex items-center gap-1.5 h-7 px-3 rounded text-xs font-semibold text-blue-800 dark:text-blue-300 border border-blue-300 dark:border-blue-800 bg-white dark:bg-[#141B29] hover:bg-blue-50 dark:hover:bg-blue-950/40 disabled:opacity-50 shrink-0"
                >
                  <Bug className="w-3.5 h-3.5" />
                  <span>{aiLoading ? 'Analyzing...' : 'Find Bug with AI'}</span>
                </button>
              </div>
            </div>

            {renderAiDiagnosisBox()}
          </div>
        ) : activeStatement && activeStatement.isResultSet ? (
          <>
            {(aiLoading || aiDiagnosis || aiError) && (
              <div className="px-4 pb-3 border-b border-slate-200 dark:border-slate-800">
                {renderAiDiagnosisBox()}
              </div>
            )}
            <div className="flex-1 overflow-auto">
              {activeStatement.rows.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center p-6 text-center">
                  <p className="text-sm font-medium text-slate-800 dark:text-slate-300">
                    Query returned 0 rows
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Columns: {activeStatement.columns.join(', ')}
                  </p>
                </div>
              ) : (
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="sticky top-0 z-10 bg-[#E9EEF5] dark:bg-[#111827] border-b border-slate-300 dark:border-slate-800">
                    <tr>
                      <th className="w-12 px-3 py-2 font-mono text-[11px] font-medium text-slate-600 dark:text-slate-400 text-right border-r border-slate-300 dark:border-slate-800/80 select-none">
                        #
                      </th>
                      {activeStatement.columns.map((col, colIdx) => {
                        const isNumeric = numericFlags[colIdx];
                        const isSorted = sortCol === colIdx;
                        return (
                          <th
                            key={`${col}-${colIdx}`}
                            className={`px-3 py-2 font-mono text-[11px] font-semibold text-slate-800 dark:text-slate-200 border-r border-slate-300/80 dark:border-slate-800/70 last:border-r-0 whitespace-nowrap select-none ${
                              isNumeric ? 'text-right' : 'text-left'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => handleSort(colIdx)}
                              className={`inline-flex items-center gap-1.5 hover:text-blue-700 dark:hover:text-blue-400 transition-colors ${
                                isNumeric ? 'flex-row-reverse' : ''
                              }`}
                            >
                              <span>{col}</span>
                              {isSorted && sortDir === 'asc' ? (
                                <ArrowUp className="w-3 h-3 text-blue-700 dark:text-blue-400" />
                              ) : isSorted && sortDir === 'desc' ? (
                                <ArrowDown className="w-3 h-3 text-blue-700 dark:text-blue-400" />
                              ) : (
                                <ArrowUpDown className="w-3 h-3 text-slate-500 opacity-60" />
                              )}
                            </button>
                          </th>
                        );
                      })}
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800/70">
                    {pagedRows.map((row, rIdx) => {
                      const globalRowNum = pageStart + rIdx + 1;
                      return (
                        <tr
                          key={globalRowNum}
                          className="h-9 odd:bg-white even:bg-slate-50/70 dark:odd:bg-[#0B0F17] dark:even:bg-[#0E131D]/60 hover:bg-blue-50/60 dark:hover:bg-[#131B2B] transition-colors"
                        >
                          <td className="px-3 py-1.5 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-500 text-right border-r border-slate-200 dark:border-slate-800/70 select-none">
                            {globalRowNum}
                          </td>
                          {row.map((cell, cIdx) => {
                            const cellKey = `${globalRowNum}-${cIdx}`;
                            const isNull = cell === null || cell === undefined;
                            const isNumeric = numericFlags[cIdx];
                            const isCopied = copiedCellKey === cellKey;

                            return (
                              <td
                                key={cellKey}
                                onClick={() => handleCopyCell(cell, cellKey)}
                                title="Click to copy cell value"
                                className={`px-3 py-1.5 font-mono text-[12px] max-w-[320px] truncate cursor-pointer border-r border-slate-200/80 dark:border-slate-800/50 last:border-r-0 ${
                                  isNumeric ? 'text-right tabular-nums' : 'text-left'
                                } ${
                                  isCopied
                                    ? 'bg-blue-100 dark:bg-blue-950/40 text-blue-800 dark:text-blue-300'
                                    : isNull
                                      ? 'italic text-amber-700 dark:text-amber-400/80'
                                      : 'text-slate-900 dark:text-slate-200'
                                }`}
                              >
                                {isCopied ? 'Copied' : formatCellForDisplay(cell)}
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>

            {sortedRows.length > PAGE_SIZE && (
              <div className="h-9 px-3 flex items-center justify-between border-t border-slate-300 dark:border-slate-800/90 bg-[#F4F7FB] dark:bg-[#0E131D] text-xs text-slate-700 dark:text-slate-400 shrink-0 tabular-nums">
                <span>
                  Showing {pageStart + 1}–{Math.min(pageStart + PAGE_SIZE, sortedRows.length)} of{' '}
                  {sortedRows.length} rows
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    disabled={safePage <= 1}
                    className="inline-flex items-center gap-1 h-6 px-2 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-40 disabled:pointer-events-none"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    <span>Prev</span>
                  </button>
                  <span className="px-2 font-mono text-[11px]">
                    {safePage} / {totalPages}
                  </span>
                  <button
                    type="button"
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    disabled={safePage >= totalPages}
                    className="inline-flex items-center gap-1 h-6 px-2 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-40 disabled:pointer-events-none"
                  >
                    <span>Next</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="flex-1 overflow-auto p-4">
            <div className="max-w-2xl rounded-lg border border-emerald-300 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/20 p-4">
              <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-400">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span className="text-sm font-semibold">Statement executed successfully</span>
              </div>
              <p className="mt-1.5 text-xs text-slate-800 dark:text-slate-300 tabular-nums">
                {result.statements.length > 1
                  ? `${result.statements.length} statements completed · `
                  : ''}
                {result.totalRowsAffected}{' '}
                {result.totalRowsAffected === 1 ? 'row' : 'rows'} affected in{' '}
                {result.durationMs.toFixed(1)} ms.
                {result.mutatedDatabase
                  ? ' Changes saved to your local browser database.'
                  : ''}
              </p>
            </div>
            {renderAiDiagnosisBox()}
          </div>
        )}
      </div>
    </section>
  );
}
