import { useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Clock,
  Code2,
  Copy,
  Database,
  Eye,
  FileUp,
  Folder,
  FolderOpen,
  KeyRound,
  Pencil,
  Plus,
  RefreshCw,
  Table2,
  Timer,
  Trash2,
} from 'lucide-react';
import { QUICK_SNIPPETS, type SqlSnippet } from '../engine/starterDataset';
import type {
  DatabaseWorkspaceMeta,
  QueryHistoryEntry,
  TableSummary,
} from '../engine/types';

interface SchemaExplorerProps {
  databases: DatabaseWorkspaceMeta[];
  activeDatabaseId: string;
  onSelectDatabase: (dbId: string) => void;
  onCreateDatabase: () => void;
  onRenameDatabase: (db: DatabaseWorkspaceMeta) => void;
  onDeleteDatabase: (db: DatabaseWorkspaceMeta) => void;
  tables: TableSummary[];
  isReady: boolean;
  onRefreshSchema: () => void;
  onCreateTable: () => void;
  onPreviewTable: (table: TableSummary) => void;
  onDropTable: (table: TableSummary) => void;
  onInsertTableName: (name: string) => void;
  onImportFiles: (files: FileList) => void;
  importStatus: string | null;
  onLoadSnippet: (snippet: SqlSnippet) => void;
  history: QueryHistoryEntry[];
  onLoadHistoryQuery: (sql: string) => void;
  selectedTableKey: string | null;
}

export function SchemaExplorer({
  databases,
  activeDatabaseId,
  onSelectDatabase,
  onCreateDatabase,
  onRenameDatabase,
  onDeleteDatabase,
  tables,
  isReady,
  onRefreshSchema,
  onCreateTable,
  onPreviewTable,
  onDropTable,
  onInsertTableName,
  onImportFiles,
  importStatus,
  onLoadSnippet,
  history,
  onLoadHistoryQuery,
  selectedTableKey,
}: SchemaExplorerProps) {
  const [expandedDbIds, setExpandedDbIds] = useState<Record<string, boolean>>({});
  const [tablesGroupOpen, setTablesGroupOpen] = useState(true);
  const [tempGroupOpen, setTempGroupOpen] = useState(true);
  const [expandedTableKeys, setExpandedTableKeys] = useState<Record<string, boolean>>({
    'main.departments': true,
    'main.employees': true,
  });
  const [bottomTab, setBottomTab] = useState<'snippets' | 'history'>('snippets');
  const [isDragOver, setIsDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const mainTables = tables.filter((t) => t.schema === 'main');
  const tempTables = tables.filter((t) => t.schema === 'temp');

  const isDbExpanded = (dbId: string) => {
    if (dbId in expandedDbIds) return expandedDbIds[dbId];
    return dbId === activeDatabaseId;
  };

  const handleDbFolderClick = (dbId: string) => {
    if (dbId !== activeDatabaseId) {
      onSelectDatabase(dbId);
      setExpandedDbIds((prev) => ({ ...prev, [dbId]: true }));
    } else {
      setExpandedDbIds((prev) => ({ ...prev, [dbId]: !isDbExpanded(dbId) }));
    }
  };

  const toggleTableExpand = (key: string) => {
    setExpandedTableKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const renderTableRows = (items: TableSummary[], isTemp: boolean) => (
    <ul className="space-y-0.5 pl-3">
      {items.map((table) => {
        const key = `${table.schema}.${table.name}`;
        const isExpanded = Boolean(expandedTableKeys[key]);
        const isSelected = selectedTableKey === key;

        return (
          <li key={key}>
            <div
              className={`group flex items-center justify-between gap-1 px-1.5 py-1 rounded text-xs transition-colors ${
                isSelected
                  ? 'bg-blue-100 dark:bg-blue-950/50 text-blue-900 dark:text-blue-200'
                  : 'text-slate-800 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800/60'
              }`}
            >
              <button
                type="button"
                onClick={() => toggleTableExpand(key)}
                className="flex items-center gap-1.5 min-w-0 flex-1 text-left"
              >
                {isExpanded ? (
                  <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                )}
                {isTemp ? (
                  <Timer className="w-3.5 h-3.5 text-amber-600 dark:text-amber-500 shrink-0" />
                ) : (
                  <Table2 className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400 shrink-0" />
                )}
                <span className="truncate font-mono text-[12px]">{table.name}</span>
              </button>

              <div className="flex items-center gap-0.5 shrink-0">
                <span className="text-[11px] font-mono tabular-nums text-slate-500 mr-1">
                  {table.rowCount}
                </span>
                <button
                  type="button"
                  onClick={() => onPreviewTable(table)}
                  title={`Select rows from ${table.name}`}
                  aria-label={`Preview ${table.name}`}
                  className="p-0.5 rounded text-slate-500 hover:text-blue-700 dark:hover:text-blue-400 hover:bg-slate-300/60 dark:hover:bg-slate-700/60"
                >
                  <Eye className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onInsertTableName(table.name)}
                  title={`Insert "${table.name}"`}
                  aria-label={`Insert ${table.name}`}
                  className="hidden group-hover:inline-flex p-0.5 rounded text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-300/60 dark:hover:bg-slate-700/60"
                >
                  <Copy className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => onDropTable(table)}
                  title={`Drop ${table.name}`}
                  aria-label={`Drop ${table.name}`}
                  className="hidden group-hover:inline-flex p-0.5 rounded text-slate-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-slate-300/60 dark:hover:bg-slate-700/60"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            </div>

            {isExpanded && (
              <ul className="ml-4 pl-2 border-l border-slate-300 dark:border-slate-800 my-0.5 space-y-0.5">
                {table.columns.map((col) => (
                  <li
                    key={col.name}
                    className="flex items-center justify-between gap-2 py-0.5 px-1.5 text-[11px] text-slate-700 dark:text-slate-400"
                  >
                    <span className="flex items-center gap-1.5 min-w-0 truncate font-mono">
                      {col.primaryKey && (
                        <KeyRound
                          className="w-3 h-3 text-amber-600 dark:text-amber-500 shrink-0"
                          aria-label="Primary key"
                        />
                      )}
                      <span className="truncate text-slate-800 dark:text-slate-300">
                        {col.name}
                      </span>
                    </span>
                    <span className="font-mono text-[10px] text-slate-500 shrink-0">
                      {col.type}
                      {col.foreignKey ? ` → ${col.foreignKey.targetTable}` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ul>
  );

  return (
    <aside className="w-full h-full flex flex-col bg-[#F1F5F9] dark:bg-[#0E131D] border-r border-slate-300 dark:border-slate-800/90 select-none overflow-hidden">
      {/* VS Code style Explorer Header */}
      <div className="h-9 px-3 flex items-center justify-between border-b border-slate-300 dark:border-slate-800/90 shrink-0">
        <span className="text-[11px] font-semibold tracking-wider text-slate-600 dark:text-slate-400 uppercase">
          Explorer
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onCreateDatabase}
            disabled={!isReady}
            title="New database"
            aria-label="New database"
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-semibold text-blue-700 dark:text-blue-400 hover:bg-blue-100/80 dark:hover:bg-blue-950/40 disabled:opacity-40"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>DB</span>
          </button>
          <button
            type="button"
            onClick={onRefreshSchema}
            disabled={!isReady}
            title="Refresh"
            aria-label="Refresh explorer"
            className="p-1 rounded text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-slate-100 hover:bg-slate-200/80 dark:hover:bg-slate-800 disabled:opacity-40"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* VS Code style Collapsible Folder Tree */}
      <div className="flex-1 overflow-y-auto py-1.5 px-1.5">
        {!isReady ? (
          <div className="px-2 py-3 space-y-2">
            <div className="h-4 w-3/4 rounded bg-slate-300/70 dark:bg-slate-800 animate-pulse" />
            <div className="h-4 w-2/3 rounded bg-slate-300/70 dark:bg-slate-800 animate-pulse" />
          </div>
        ) : (
          <ul className="space-y-0.5">
            {databases.map((dbMeta) => {
              const isActive = dbMeta.id === activeDatabaseId;
              const isOpen = isActive && isDbExpanded(dbMeta.id);

              return (
                <li key={dbMeta.id}>
                  <div
                    className={`group flex items-center justify-between gap-1 px-1.5 py-1.5 rounded-md text-xs transition-colors ${
                      isActive
                        ? 'bg-white dark:bg-[#161F30] text-slate-900 dark:text-slate-100 font-semibold border border-slate-300 dark:border-slate-700/80'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleDbFolderClick(dbMeta.id)}
                      className="flex items-center gap-1.5 min-w-0 flex-1 text-left"
                    >
                      {isOpen ? (
                        <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                      )}
                      <Database
                        className={`w-3.5 h-3.5 shrink-0 ${
                          isActive
                            ? 'text-blue-700 dark:text-blue-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      />
                      <span className="truncate">{dbMeta.name}</span>
                    </button>

                    <div className="flex items-center gap-0.5 shrink-0 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                      <button
                        type="button"
                        onClick={() => {
                          if (!isActive) onSelectDatabase(dbMeta.id);
                          onCreateTable();
                        }}
                        title={`Add table to ${dbMeta.name}`}
                        aria-label={`Add table to ${dbMeta.name}`}
                        className="p-0.5 rounded text-slate-500 hover:text-blue-700 dark:hover:text-blue-400 hover:bg-slate-200 dark:hover:bg-slate-700"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onRenameDatabase(dbMeta)}
                        title={`Rename ${dbMeta.name}`}
                        aria-label={`Rename ${dbMeta.name}`}
                        className="p-0.5 rounded text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-700"
                      >
                        <Pencil className="w-3 h-3" />
                      </button>
                      {databases.length > 1 && (
                        <button
                          type="button"
                          onClick={() => onDeleteDatabase(dbMeta)}
                          title={`Delete ${dbMeta.name}`}
                          aria-label={`Delete ${dbMeta.name}`}
                          className="p-0.5 rounded text-slate-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-slate-200 dark:hover:bg-slate-700"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Nested Folders inside the active database */}
                  {isOpen && (
                    <div className="ml-3 pl-2 border-l border-slate-300 dark:border-slate-800 my-1 space-y-1">
                      {/* Tables Folder */}
                      <div>
                        <div className="group flex items-center justify-between px-1.5 py-1 rounded text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800/50">
                          <button
                            type="button"
                            onClick={() => setTablesGroupOpen((o) => !o)}
                            className="flex items-center gap-1.5 min-w-0 flex-1 text-left font-medium"
                          >
                            {tablesGroupOpen ? (
                              <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                            )}
                            {tablesGroupOpen ? (
                              <FolderOpen className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
                            ) : (
                              <Folder className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
                            )}
                            <span>Tables</span>
                            <span className="text-[11px] font-mono tabular-nums text-slate-500">
                              ({mainTables.length})
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={onCreateTable}
                            title="New table"
                            aria-label="New table"
                            className="p-0.5 rounded text-slate-500 hover:text-blue-700 dark:hover:text-blue-400 hover:bg-slate-300/60 dark:hover:bg-slate-700"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        {tablesGroupOpen &&
                          (mainTables.length === 0 ? (
                            <div className="pl-6 py-1 text-[11px] text-slate-500">
                              Empty — click + to add a table
                            </div>
                          ) : (
                            renderTableRows(mainTables, false)
                          ))}
                      </div>

                      {/* Temp Tables Folder (shown when active session has temp tables) */}
                      {tempTables.length > 0 && (
                        <div>
                          <button
                            type="button"
                            onClick={() => setTempGroupOpen((o) => !o)}
                            className="w-full flex items-center gap-1.5 px-1.5 py-1 rounded text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800/50 text-left"
                          >
                            {tempGroupOpen ? (
                              <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                            )}
                            <Folder className="w-3.5 h-3.5 text-amber-600 dark:text-amber-500 shrink-0" />
                            <span>Temp Tables</span>
                            <span className="text-[11px] font-mono tabular-nums text-slate-500">
                              ({tempTables.length})
                            </span>
                          </button>
                          {tempGroupOpen && renderTableRows(tempTables, true)}
                        </div>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Import Dropzone */}
      <div className="px-2.5 py-2 border-t border-slate-300 dark:border-slate-800/90 shrink-0">
        <input
          ref={fileInputRef}
          type="file"
          accept=".csv,.json,.sql"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              onImportFiles(e.target.files);
              e.target.value = '';
            }
          }}
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragOver(true);
          }}
          onDragLeave={() => setIsDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragOver(false);
            if (e.dataTransfer.files.length > 0) {
              onImportFiles(e.dataTransfer.files);
            }
          }}
          disabled={!isReady}
          className={`w-full py-1.5 px-2.5 rounded-md border border-dashed text-center transition-colors ${
            isDragOver
              ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300'
              : 'border-slate-400/80 dark:border-slate-700 bg-white/70 dark:bg-[#111827] hover:border-blue-600 text-slate-700 dark:text-slate-300'
          }`}
        >
          <div className="flex items-center justify-center gap-1.5 text-xs font-medium">
            <FileUp className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
            <span>Import CSV / JSON / SQL</span>
          </div>
          {importStatus && (
            <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400 truncate">
              {importStatus}
            </p>
          )}
        </button>
      </div>

      {/* Snippets / History */}
      <div className="border-t border-slate-300 dark:border-slate-800/90 p-2 shrink-0 bg-[#E9EEF5]/70 dark:bg-[#0B0F17]/50">
        <div className="flex items-center gap-1 p-0.5 mb-1.5 rounded-md bg-slate-200/90 dark:bg-[#141B29]">
          <button
            type="button"
            onClick={() => setBottomTab('snippets')}
            className={`flex-1 inline-flex items-center justify-center gap-1.5 py-1 rounded text-[11px] font-medium transition-colors ${
              bottomTab === 'snippets'
                ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-slate-100 shadow-2xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Code2 className="w-3 h-3" />
            <span>Snippets</span>
          </button>
          <button
            type="button"
            onClick={() => setBottomTab('history')}
            className={`flex-1 inline-flex items-center justify-center gap-1.5 py-1 rounded text-[11px] font-medium transition-colors ${
              bottomTab === 'history'
                ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-slate-100 shadow-2xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Clock className="w-3 h-3" />
            <span>History ({history.length})</span>
          </button>
        </div>

        <div className="max-h-24 overflow-y-auto space-y-0.5">
          {bottomTab === 'snippets' ? (
            QUICK_SNIPPETS.map((snippet) => (
              <button
                key={snippet.id}
                type="button"
                onClick={() => onLoadSnippet(snippet)}
                className="w-full text-left px-2 py-1 rounded text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-200/80 dark:hover:bg-slate-800/70 transition-colors truncate"
                title={snippet.label}
              >
                {snippet.label}
              </button>
            ))
          ) : history.length === 0 ? (
            <p className="px-2 py-1.5 text-xs text-slate-500">No queries yet.</p>
          ) : (
            history.slice(0, 15).map((entry) => (
              <button
                key={entry.id}
                type="button"
                onClick={() => onLoadHistoryQuery(entry.sql)}
                className="w-full text-left px-2 py-1 rounded text-[11px] font-mono text-slate-700 dark:text-slate-300 hover:bg-slate-200/80 dark:hover:bg-slate-800/70 transition-colors flex items-center justify-between gap-2"
                title={entry.sql}
              >
                <span className="truncate">{entry.sql.replace(/\s+/g, ' ')}</span>
                <span
                  className={`shrink-0 text-[10px] tabular-nums ${
                    entry.status === 'error'
                      ? 'text-red-600 dark:text-red-400'
                      : 'text-emerald-700 dark:text-emerald-400'
                  }`}
                >
                  {entry.durationMs.toFixed(0)}ms
                </span>
              </button>
            ))
          )}
        </div>
      </div>
    </aside>
  );
}
