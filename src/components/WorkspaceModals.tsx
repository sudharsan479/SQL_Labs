import { useState } from 'react';
import { AlertTriangle, Cloud, Database, Plus, Table2, Trash2 } from 'lucide-react';
import { sanitizeSqlIdentifier } from '../utils/dataImport';

interface CreateDatabaseModalProps {
  isOpen: boolean;
  onCancel: () => void;
  onCreate: (name: string, seedStarter: boolean) => void;
}

export function CreateDatabaseModal({ isOpen, onCancel, onCreate }: CreateDatabaseModalProps) {
  const [name, setName] = useState('');
  const [seedStarter, setSeedStarter] = useState(false);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    onCreate(trimmed, seedStarter);
    setName('');
    setSeedStarter(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-lg border border-slate-300 dark:border-slate-800 bg-white dark:bg-[#111827] shadow-xl p-6 space-y-4"
      >
        <div className="flex items-center gap-2.5">
          <Database className="w-5 h-5 text-blue-700 dark:text-blue-400" />
          <h2
            className="text-base font-semibold text-slate-900 dark:text-slate-100"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Create New Database
          </h2>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="new-db-name"
            className="block text-xs font-medium text-slate-700 dark:text-slate-300"
          >
            Database Name
          </label>
          <input
            id="new-db-name"
            type="text"
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. ecommerce_sandbox"
            maxLength={60}
            className="w-full h-9 px-3 rounded-md text-sm border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>

        <label className="flex items-start gap-2.5 cursor-pointer text-xs text-slate-700 dark:text-slate-300">
          <input
            type="checkbox"
            checked={seedStarter}
            onChange={(e) => setSeedStarter(e.target.checked)}
            className="mt-0.5 rounded border-slate-300 dark:border-slate-700 text-blue-600 focus:ring-blue-600"
          />
          <span>
            Include starter <code className="font-mono">departments</code> &amp;{' '}
            <code className="font-mono">employees</code> sample tables
          </span>
        </label>

        <div className="pt-2 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="h-9 px-4 rounded-md text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!name.trim()}
            className="h-9 px-4 rounded-md text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-700 disabled:opacity-50 transition-colors"
          >
            Create Database
          </button>
        </div>
      </form>
    </div>
  );
}

interface RenameDatabaseModalProps {
  isOpen: boolean;
  initialName: string;
  onCancel: () => void;
  onSave: (nextName: string) => void;
}

export function RenameDatabaseModal({
  isOpen,
  initialName,
  onCancel,
  onSave,
}: RenameDatabaseModalProps) {
  const [name, setName] = useState(initialName);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) onSave(name.trim());
        }}
        className="w-full max-w-sm rounded-lg border border-slate-300 dark:border-slate-800 bg-white dark:bg-[#111827] shadow-xl p-6 space-y-4"
      >
        <h2
          className="text-base font-semibold text-slate-900 dark:text-slate-100"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          Rename Database
        </h2>
        <input
          type="text"
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={60}
          className="w-full h-9 px-3 rounded-md text-sm border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
        />
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="h-8 px-3 rounded-md text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!name.trim()}
            className="h-8 px-4 rounded-md text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-700 disabled:opacity-50"
          >
            Save
          </button>
        </div>
      </form>
    </div>
  );
}

interface DeleteConfirmModalProps {
  isOpen: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  onCancel: () => void;
  onConfirm: () => void;
}

export function DeleteConfirmModal({
  isOpen,
  title,
  description,
  confirmLabel,
  onCancel,
  onConfirm,
}: DeleteConfirmModalProps) {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-md rounded-lg border border-slate-300 dark:border-slate-800 bg-white dark:bg-[#111827] shadow-xl p-6">
        <div className="flex items-start gap-3">
          <div className="p-2 rounded-md bg-red-500/10 text-red-600 dark:text-red-400 shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div>
            <h2
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {title}
            </h2>
            <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">{description}</p>
          </div>
        </div>
        <div className="mt-6 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="h-9 px-4 rounded-md text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="h-9 px-4 rounded-md text-xs font-semibold text-white bg-red-600 hover:bg-red-700"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

interface ColumnDraft {
  name: string;
  type: 'INTEGER' | 'TEXT' | 'REAL' | 'BLOB';
  primaryKey: boolean;
  notNull: boolean;
}

interface CreateTableModalProps {
  isOpen: boolean;
  onCancel: () => void;
  onCreateSql: (ddl: string) => void;
}

export function CreateTableModal({ isOpen, onCancel, onCreateSql }: CreateTableModalProps) {
  const [tableName, setTableName] = useState('');
  const [columns, setColumns] = useState<ColumnDraft[]>([
    { name: 'id', type: 'INTEGER', primaryKey: true, notNull: true },
    { name: 'name', type: 'TEXT', primaryKey: false, notNull: true },
  ]);

  if (!isOpen) return null;

  const updateCol = (idx: number, patch: Partial<ColumnDraft>) => {
    setColumns((prev) => prev.map((c, i) => (i === idx ? { ...c, ...patch } : c)));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const safeTable = sanitizeSqlIdentifier(tableName, 'new_table');
    const validCols = columns.filter((c) => c.name.trim().length > 0);
    if (validCols.length === 0) return;

    const defs = validCols.map((c) => {
      const safeCol = sanitizeSqlIdentifier(c.name, 'col');
      const parts = [`"${safeCol}"`, c.type];
      if (c.primaryKey) parts.push('PRIMARY KEY');
      if (c.notNull && !c.primaryKey) parts.push('NOT NULL');
      return `  ${parts.join(' ')}`;
    });

    const ddl = `CREATE TABLE "${safeTable}" (\n${defs.join(',\n')}\n);`;
    onCreateSql(ddl);
    setTableName('');
    setColumns([
      { name: 'id', type: 'INTEGER', primaryKey: true, notNull: true },
      { name: 'name', type: 'TEXT', primaryKey: false, notNull: true },
    ]);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-lg rounded-lg border border-slate-300 dark:border-slate-800 bg-white dark:bg-[#111827] shadow-xl p-6 space-y-4"
      >
        <div className="flex items-center gap-2">
          <Table2 className="w-5 h-5 text-blue-700 dark:text-blue-400" />
          <h2
            className="text-base font-semibold text-slate-900 dark:text-slate-100"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Create Table
          </h2>
        </div>

        <div className="space-y-1">
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
            Table Name
          </label>
          <input
            type="text"
            autoFocus
            value={tableName}
            onChange={(e) => setTableName(e.target.value)}
            placeholder="e.g. products"
            className="w-full h-9 px-3 rounded-md text-sm font-mono border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Columns</span>
            <button
              type="button"
              onClick={() =>
                setColumns((prev) => [
                  ...prev,
                  { name: '', type: 'TEXT', primaryKey: false, notNull: false },
                ])
              }
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Column</span>
            </button>
          </div>

          <div className="max-h-56 overflow-y-auto space-y-2 pr-1">
            {columns.map((col, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <input
                  type="text"
                  value={col.name}
                  onChange={(e) => updateCol(idx, { name: e.target.value })}
                  placeholder="column_name"
                  className="flex-1 h-8 px-2.5 rounded text-xs font-mono border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
                />
                <select
                  value={col.type}
                  onChange={(e) =>
                    updateCol(idx, { type: e.target.value as ColumnDraft['type'] })
                  }
                  className="h-8 px-2 rounded text-xs font-mono border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
                >
                  <option value="INTEGER">INTEGER</option>
                  <option value="TEXT">TEXT</option>
                  <option value="REAL">REAL</option>
                  <option value="BLOB">BLOB</option>
                </select>
                <label className="flex items-center gap-1 text-[11px] text-slate-700 dark:text-slate-300 whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={col.primaryKey}
                    onChange={(e) => updateCol(idx, { primaryKey: e.target.checked })}
                  />
                  PK
                </label>
                <label className="flex items-center gap-1 text-[11px] text-slate-700 dark:text-slate-300 whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={col.notNull}
                    onChange={(e) => updateCol(idx, { notNull: e.target.checked })}
                  />
                  NN
                </label>
                <button
                  type="button"
                  disabled={columns.length <= 1}
                  onClick={() => setColumns((prev) => prev.filter((_, i) => i !== idx))}
                  className="p-1 text-slate-400 hover:text-red-600 disabled:opacity-30"
                  aria-label="Remove column"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="pt-2 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="h-9 px-4 rounded-md text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!tableName.trim()}
            className="h-9 px-4 rounded-md text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-700 disabled:opacity-50"
          >
            Create Table
          </button>
        </div>
      </form>
    </div>
  );
}

interface CloudConflictModalProps {
  isOpen: boolean;
  localDbCount: number;
  cloudDbCount: number;
  cloudTabCount: number;
  onKeepLocalPushToCloud: () => void;
  onUseCloudReplaceLocal: () => void;
  onMergeBoth: () => void;
}

export function CloudConflictModal({
  isOpen,
  localDbCount,
  cloudDbCount,
  cloudTabCount,
  onKeepLocalPushToCloud,
  onUseCloudReplaceLocal,
  onMergeBoth,
}: CloudConflictModalProps) {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-md rounded-lg border border-slate-300 dark:border-slate-800 bg-white dark:bg-[#111827] shadow-xl p-6 space-y-4">
        <div className="flex items-start gap-3">
          <Cloud className="w-5 h-5 text-blue-700 dark:text-blue-400 shrink-0 mt-0.5" />
          <div>
            <h2
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Sync Local &amp; Cloud Workspaces
            </h2>
            <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Your cloud account has {cloudDbCount}{' '}
              {cloudDbCount === 1 ? 'database' : 'databases'} and {cloudTabCount} saved{' '}
              {cloudTabCount === 1 ? 'tab' : 'tabs'}, while this browser has {localDbCount} local{' '}
              {localDbCount === 1 ? 'database' : 'databases'}. Choose how to sync without losing
              data:
            </p>
          </div>
        </div>

        <div className="space-y-2 pt-1">
          <button
            type="button"
            onClick={onMergeBoth}
            className="w-full text-left px-4 py-2.5 rounded-md text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-700 transition-colors"
          >
            Merge Both (Keep local databases and add cloud databases/tabs)
          </button>
          <button
            type="button"
            onClick={onUseCloudReplaceLocal}
            className="w-full text-left px-4 py-2.5 rounded-md text-xs font-medium text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            Restore from Cloud (Replace local browser state with cloud backup)
          </button>
          <button
            type="button"
            onClick={onKeepLocalPushToCloud}
            className="w-full text-left px-4 py-2.5 rounded-md text-xs font-medium text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            Keep Local &amp; Overwrite Cloud Backup
          </button>
        </div>
      </div>
    </div>
  );
}
