import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { format as formatSql } from 'sql-formatter';
import {
  extractOAuthUrlError,
  getSupabaseClient,
  initSupabaseClient,
  signOutCloud,
  type CloudUser,
} from './cloud/supabaseClient';
import {
  deleteCloudDatabase,
  deleteCloudTab,
  fetchCloudWorkspace,
  pushDatabaseToCloud,
  pushTabToCloud,
  saveCloudProfile,
  type CloudWorkspaceBundle,
} from './cloud/supabaseSyncService';
import { AuthModal } from './components/AuthModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ResultsPanel } from './components/ResultsPanel';
import { SchemaExplorer } from './components/SchemaExplorer';
import { SqlEditorPanel } from './components/SqlEditorPanel';
import { TopBar, type SyncStatus } from './components/TopBar';
import {
  CloudConflictModal,
  CreateDatabaseModal,
  CreateTableModal,
  DeleteConfirmModal,
  RenameDatabaseModal,
} from './components/WorkspaceModals';
import { createBrowserSqliteAdapter } from './engine/createBrowserAdapter';
import { DEFAULT_STARTER_SQL, type SqlSnippet } from './engine/starterDataset';
import type {
  AiBugDiagnosis,
  DatabaseWorkspaceMeta,
  EditorTab,
  QueryExecutionResult,
  QueryHistoryEntry,
  SqlEngineAdapter,
  StorageProvider,
  TableSummary,
  ThemeMode,
} from './engine/types';
import { runSqlWithWorkspaceCommands } from './engine/workspaceCommandRunner';
import {
  buildCreateAndInsertSql,
  parseCsvForSqlite,
  parseJsonForSqlite,
} from './utils/dataImport';

const DEFAULT_DB_ID = 'default-sqlite-workspace';

function makeSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

function uint8ToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    parts.push(String.fromCharCode(...bytes.subarray(i, i + chunkSize)));
  }
  return btoa(parts.join(''));
}

function base64ToUint8(base64: string): Uint8Array {
  const binaryStr = atob(base64);
  const bytes = new Uint8Array(binaryStr.length);
  for (let i = 0; i < binaryStr.length; i++) {
    bytes[i] = binaryStr.charCodeAt(i);
  }
  return bytes;
}

function toCloudUser(sbUser: {
  id: string;
  email?: string;
  user_metadata?: Record<string, unknown>;
}): CloudUser {
  const metaName = sbUser.user_metadata?.full_name || sbUser.user_metadata?.name;
  const email = sbUser.email ?? '';
  return {
    id: sbUser.id,
    email,
    displayName:
      typeof metaName === 'string' && metaName.trim()
        ? metaName.trim()
        : email.split('@')[0] || 'Account',
  };
}

interface BackupPayload {
  version: number;
  exportedAt: string;
  activeDatabaseId: string;
  activeTabId: string;
  theme: ThemeMode;
  databases: Array<{
    id: string;
    name: string;
    createdAt: number;
    updatedAt: number;
    binaryBase64: string | null;
  }>;
  tabs: EditorTab[];
}

function QueryLabWorkspace() {
  const adapterRef = useRef<SqlEngineAdapter | null>(null);
  const storageRef = useRef<StorageProvider | null>(null);

  const [isReady, setIsReady] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);
  const [theme, setTheme] = useState<ThemeMode>('dark');

  const [databases, setDatabases] = useState<DatabaseWorkspaceMeta[]>([]);
  const [activeDatabaseId, setActiveDatabaseId] = useState<string>(DEFAULT_DB_ID);
  const databasesRef = useRef<DatabaseWorkspaceMeta[]>([]);
  const activeDatabaseIdRef = useRef<string>(DEFAULT_DB_ID);

  const [tabs, setTabs] = useState<EditorTab[]>([]);
  const [activeTabId, setActiveTabId] = useState<string>('tab-1');
  const [history, setHistory] = useState<QueryHistoryEntry[]>([]);

  const [tables, setTables] = useState<TableSummary[]>([]);
  const [selectedTableKey, setSelectedTableKey] = useState<string | null>(null);
  const [result, setResult] = useState<QueryExecutionResult | null>(null);
  const [isExecuting, setIsExecuting] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true,
  );
  const [editorHeightPct, setEditorHeightPct] = useState(46);

  // Modals
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [createDbOpen, setCreateDbOpen] = useState(false);
  const [renamingDb, setRenamingDb] = useState<DatabaseWorkspaceMeta | null>(null);
  const [deletingDb, setDeletingDb] = useState<DatabaseWorkspaceMeta | null>(null);
  const [createTableOpen, setCreateTableOpen] = useState(false);
  const [droppingTable, setDroppingTable] = useState<TableSummary | null>(null);

  // Import & Editor token insertion
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [insertTokenRequest, setInsertTokenRequest] = useState<{
    text: string;
    seq: number;
  } | null>(null);

  // Supabase Auth & Sync
  const [user, setUser] = useState<CloudUser | null>(null);
  const [supabaseReady, setSupabaseReady] = useState(() => getSupabaseClient() !== null);
  const [authReady, setAuthReady] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('local');
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [pendingCloudConflict, setPendingCloudConflict] =
    useState<CloudWorkspaceBundle | null>(null);

  // AI Bug Finder
  const [aiDiagnosis, setAiDiagnosis] = useState<AiBugDiagnosis | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);

  const splitContainerRef = useRef<HTMLDivElement | null>(null);
  const isDraggingSplit = useRef(false);

  useEffect(() => {
    databasesRef.current = databases;
  }, [databases]);

  useEffect(() => {
    activeDatabaseIdRef.current = activeDatabaseId;
  }, [activeDatabaseId]);

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) ?? tabs[0] ?? null,
    [tabs, activeTabId],
  );
  const activeSql = activeTab?.sql ?? '';

  const activeDbMeta = useMemo(
    () => databases.find((d) => d.id === activeDatabaseId) ?? databases[0] ?? null,
    [databases, activeDatabaseId],
  );

  const applyThemeClass = useCallback((mode: ThemeMode) => {
    if (typeof document === 'undefined') return;
    document.documentElement.classList.toggle('dark', mode === 'dark');
  }, []);

  const refreshSchema = useCallback(async () => {
    if (!adapterRef.current) return [];
    const list = await adapterRef.current.listTables();
    setTables(list);
    return list;
  }, []);

  // Boot SQLite WASM & hydrate local IndexedDB workspace
  useEffect(() => {
    let cancelled = false;
    const { adapter, storage } = createBrowserSqliteAdapter();
    adapterRef.current = adapter;
    storageRef.current = storage;

    (async () => {
      try {
        const [savedPrefs, savedDbs, savedTabs, savedHistory] = await Promise.all([
          storage.loadPreferences(),
          storage.loadDatabasesMeta(),
          storage.loadTabs(),
          storage.loadHistory(),
        ]);

        const initialTheme: ThemeMode = savedPrefs?.theme ?? 'dark';
        const initialDbs: DatabaseWorkspaceMeta[] =
          savedDbs.length > 0
            ? savedDbs
            : [
                {
                  id: DEFAULT_DB_ID,
                  name: 'main_db',
                  createdAt: Date.now(),
                  updatedAt: Date.now(),
                },
              ];

        const initialDbId = initialDbs.some((d) => d.id === savedPrefs?.activeDatabaseId)
          ? savedPrefs!.activeDatabaseId
          : initialDbs[0].id;

        const initialTabs: EditorTab[] =
          savedTabs.length > 0
            ? savedTabs
            : [
                {
                  id: 'tab-1',
                  databaseId: initialDbId,
                  title: 'Query 1',
                  sql: DEFAULT_STARTER_SQL,
                  order: 0,
                  updatedAt: Date.now(),
                },
              ];

        const initialTabId = initialTabs.some((t) => t.id === savedPrefs?.activeTabId)
          ? savedPrefs!.activeTabId
          : initialTabs[0].id;

        if (!cancelled) {
          setTheme(initialTheme);
          applyThemeClass(initialTheme);
          databasesRef.current = initialDbs;
          activeDatabaseIdRef.current = initialDbId;
          setDatabases(initialDbs);
          setActiveDatabaseId(initialDbId);
          setTabs(initialTabs);
          setActiveTabId(initialTabId);
          setHistory(savedHistory);
        }

        if (savedDbs.length === 0) {
          await storage.saveDatabasesMeta(initialDbs);
        }
        if (savedTabs.length === 0) {
          await storage.saveTabs(initialTabs);
        }

        await adapter.switchDatabase(initialDbId, {
          seedStarter: initialDbId === DEFAULT_DB_ID,
        });
        const schemaList = await adapter.listTables();
        const activeTabSql =
          initialTabs.find((t) => t.id === initialTabId)?.sql ?? DEFAULT_STARTER_SQL;
        const initialRun = activeTabSql.trim() ? await adapter.execute(activeTabSql) : null;

        if (!cancelled) {
          setTables(schemaList);
          setResult(initialRun);
          setIsReady(true);
        }
      } catch (err) {
        if (!cancelled) {
          setInitError(err instanceof Error ? err.message : 'Failed to initialize SQL engine.');
        }
      }
    })();

    return () => {
      cancelled = true;
      adapter.dispose();
    };
  }, [applyThemeClass]);

  // Persist tabs, databases meta & preferences to IndexedDB
  useEffect(() => {
    if (!isReady || !storageRef.current) return;
    const timer = window.setTimeout(() => {
      const storage = storageRef.current;
      if (!storage) return;
      void storage.saveTabs(tabs);
      void storage.saveDatabasesMeta(databases);
      void storage.savePreferences({
        theme,
        activeDatabaseId,
        activeTabId,
        updatedAt: Date.now(),
      });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [tabs, databases, theme, activeDatabaseId, activeTabId, isReady]);

  // Push full local workspace to Supabase
  const pushAllLocalToCloud = useCallback(
    async (currentUser: CloudUser) => {
      const storage = storageRef.current;
      const adapter = adapterRef.current;
      if (!storage || !adapter || !getSupabaseClient()) return;

      setSyncStatus('syncing');
      try {
        await saveCloudProfile(currentUser.id, {
          activeDatabaseId: activeDatabaseIdRef.current,
          activeTabId,
          theme,
        });

        for (const dbMeta of databasesRef.current) {
          let binary: Uint8Array | null = null;
          let tblCount = 0;
          if (dbMeta.id === activeDatabaseIdRef.current) {
            binary = await adapter.exportBinary();
            const tbls = await adapter.listTables();
            tblCount = tbls.filter((t) => t.schema === 'main').length;
          } else {
            binary = await storage.loadDatabaseBinary(dbMeta.id);
          }
          if (binary) {
            await pushDatabaseToCloud(currentUser.id, dbMeta, binary, tblCount);
          }
        }

        for (const tab of tabs) {
          await pushTabToCloud(currentUser.id, tab);
        }

        setSyncStatus('synced');
        setLastSyncedAt(Date.now());
        setSyncNotice(null);
      } catch (err) {
        setSyncStatus('error');
        setSyncNotice(err instanceof Error ? err.message : 'Cloud sync failed.');
      }
    },
    [activeTabId, tabs, theme],
  );

  // Supabase Auth initialization & listener (handles both build-time & /api/config env vars)
  const checkedUserIdRef = useRef<string | null>(null);
  useEffect(() => {
    const oauthErr = extractOAuthUrlError();
    if (oauthErr) {
      setSyncNotice(`Sign-in error: ${oauthErr}`);
    }

    let mounted = true;
    let unsubscribe: (() => void) | null = null;

    void (async () => {
      const client = await initSupabaseClient();
      if (!mounted) return;

      if (!client) {
        setSupabaseReady(false);
        setAuthReady(true);
        setSyncStatus('local');
        return;
      }

      setSupabaseReady(true);

      const { data } = await client.auth.getSession();
      if (!mounted) return;
      if (data.session?.user) {
        setUser(toCloudUser(data.session.user));
      } else {
        setUser(null);
      }
      setAuthReady(true);

      const {
        data: { subscription },
      } = client.auth.onAuthStateChange((_event, session) => {
        if (!mounted) return;
        if (session?.user) {
          setUser(toCloudUser(session.user));
          setAuthModalOpen(false);
          setSyncNotice(null);
        } else {
          setUser(null);
          checkedUserIdRef.current = null;
          setSyncStatus('local');
          setLastSyncedAt(null);
          setPendingCloudConflict(null);
        }
        setAuthReady(true);
      });

      unsubscribe = () => subscription.unsubscribe();
    })();

    return () => {
      mounted = false;
      if (unsubscribe) unsubscribe();
    };
  }, []);

  // Check cloud workspace whenever active user changes and SQL engine is ready
  useEffect(() => {
    if (!authReady || !user || !isReady || !getSupabaseClient()) return;
    if (checkedUserIdRef.current === user.id) return;
    checkedUserIdRef.current = user.id;

    (async () => {
      setSyncStatus('syncing');
      try {
        const cloud = await fetchCloudWorkspace(user.id);
        if (!cloud || (cloud.databases.length === 0 && cloud.tabs.length === 0)) {
          await pushAllLocalToCloud(user);
          return;
        }
        setPendingCloudConflict(cloud);
        setSyncStatus('synced');
      } catch (err) {
        setSyncStatus('error');
        setSyncNotice(err instanceof Error ? err.message : 'Could not load cloud workspace.');
      }
    })();
  }, [authReady, isReady, pushAllLocalToCloud, user]);

  // Debounced auto-sync for active tab & preferences when signed in
  useEffect(() => {
    if (!user || !isReady || !activeTab || pendingCloudConflict || !getSupabaseClient()) return;
    const timer = window.setTimeout(async () => {
      try {
        setSyncStatus('syncing');
        await saveCloudProfile(user.id, { activeDatabaseId, activeTabId, theme });
        await pushTabToCloud(user.id, activeTab);
        setSyncStatus('synced');
        setLastSyncedAt(Date.now());
      } catch (err) {
        setSyncStatus('error');
        setSyncNotice(err instanceof Error ? err.message : 'Tab cloud sync failed.');
      }
    }, 1500);

    return () => window.clearTimeout(timer);
  }, [activeTab, activeDatabaseId, activeTabId, isReady, pendingCloudConflict, theme, user]);

  // Draggable vertical divider
  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isDraggingSplit.current || !splitContainerRef.current) return;
      const rect = splitContainerRef.current.getBoundingClientRect();
      if (rect.height <= 0) return;
      const pct = ((e.clientY - rect.top) / rect.height) * 100;
      setEditorHeightPct(Math.min(75, Math.max(25, pct)));
    };

    const handleMouseUp = () => {
      isDraggingSplit.current = false;
      document.body.style.cursor = '';
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, []);

  const syncActiveDatabaseSnapshot = useCallback(
    async (dbMeta: DatabaseWorkspaceMeta, updatedTables: TableSummary[]) => {
      if (!user || !adapterRef.current || !getSupabaseClient()) return;
      try {
        setSyncStatus('syncing');
        const binary = await adapterRef.current.exportBinary();
        const mainCount = updatedTables.filter((t) => t.schema === 'main').length;
        await saveCloudProfile(user.id, {
          activeDatabaseId: dbMeta.id,
          activeTabId,
          theme,
        });
        await pushDatabaseToCloud(user.id, dbMeta, binary, mainCount);
        setSyncStatus('synced');
        setLastSyncedAt(Date.now());
      } catch (err) {
        setSyncStatus('error');
        setSyncNotice(err instanceof Error ? err.message : 'Database sync failed.');
      }
    },
    [activeTabId, theme, user],
  );

  const handleToggleTheme = () => {
    setTheme((prev) => {
      const next: ThemeMode = prev === 'dark' ? 'light' : 'dark';
      applyThemeClass(next);
      return next;
    });
  };

  const updateActiveTabSql = useCallback(
    (nextSql: string) => {
      setTabs((prev) =>
        prev.map((t) =>
          t.id === activeTabId ? { ...t, sql: nextSql, updatedAt: Date.now() } : t,
        ),
      );
    },
    [activeTabId],
  );

  // Executes SQLite statements plus CREATE DATABASE / USE / DROP DATABASE / SHOW / DESCRIBE
  const executeSql = useCallback(
    async (sqlInput?: string) => {
      const adapter = adapterRef.current;
      const storage = storageRef.current;
      if (!adapter || !storage || !isReady) return;

      const queryText = sqlInput ?? activeSql;
      const prevDbId = activeDatabaseIdRef.current;

      setIsExecuting(true);
      setAiDiagnosis(null);
      setAiError(null);

      try {
        const execResult = await runSqlWithWorkspaceCommands(queryText, adapter, {
          getDatabases: () => databasesRef.current,
          getActiveDatabaseId: () => activeDatabaseIdRef.current,
          createDatabaseByName: async (name: string, ifNotExists: boolean) => {
            const existing = databasesRef.current.find(
              (d) => d.name.toLowerCase() === name.toLowerCase(),
            );
            if (existing) {
              if (ifNotExists) return existing;
              throw new Error(`Database "${name}" already exists.`);
            }
            const newMeta: DatabaseWorkspaceMeta = {
              id: makeSafeId('db'),
              name,
              createdAt: Date.now(),
              updatedAt: Date.now(),
            };
            const nextList = [...databasesRef.current, newMeta];
            databasesRef.current = nextList;
            setDatabases(nextList);
            await storage.saveDatabasesMeta(nextList);
            return newMeta;
          },
          switchDatabaseByNameOrId: async (nameOrId: string) => {
            const target = databasesRef.current.find(
              (d) => d.name.toLowerCase() === nameOrId.toLowerCase() || d.id === nameOrId,
            );
            if (!target) {
              throw new Error(`Database "${nameOrId}" does not exist.`);
            }
            if (activeDatabaseIdRef.current !== target.id) {
              await adapter.switchDatabase(target.id, { seedStarter: false });
              activeDatabaseIdRef.current = target.id;
              setActiveDatabaseId(target.id);
              setSelectedTableKey(null);
            }
            return target;
          },
          dropDatabaseByName: async (name: string, ifExists: boolean) => {
            const target = databasesRef.current.find(
              (d) => d.name.toLowerCase() === name.toLowerCase() || d.id === name,
            );
            if (!target) {
              if (ifExists) return;
              throw new Error(`Database "${name}" does not exist.`);
            }
            if (databasesRef.current.length <= 1) {
              throw new Error('Cannot drop the only remaining database.');
            }
            const remaining = databasesRef.current.filter((d) => d.id !== target.id);
            databasesRef.current = remaining;
            setDatabases(remaining);
            await storage.saveDatabasesMeta(remaining);
            await storage.deleteDatabaseBinary(target.id);
            if (user) {
              void deleteCloudDatabase(user.id, target.id);
            }
            if (activeDatabaseIdRef.current === target.id) {
              const fallback = remaining[0];
              await adapter.switchDatabase(fallback.id, { seedStarter: false });
              activeDatabaseIdRef.current = fallback.id;
              setActiveDatabaseId(fallback.id);
              setSelectedTableKey(null);
            }
          },
        });

        setResult(execResult);

        if (activeDatabaseIdRef.current !== prevDbId) {
          setSelectedTableKey(null);
        }

        const updatedTables = await refreshSchema();

        const nextEntry: QueryHistoryEntry = {
          id: makeSafeId('hist'),
          databaseId: activeDatabaseIdRef.current,
          sql: queryText.trim(),
          status: execResult.status,
          durationMs: execResult.durationMs,
          rowsCount: execResult.totalRowsReturned,
          executedAt: Date.now(),
        };
        setHistory((prev) => {
          const updated = [nextEntry, ...prev].slice(0, 50);
          void storage.saveHistory(updated);
          return updated;
        });

        const currentActiveMeta =
          databasesRef.current.find((d) => d.id === activeDatabaseIdRef.current) ?? null;
        if (execResult.mutatedDatabase && currentActiveMeta) {
          void syncActiveDatabaseSnapshot(currentActiveMeta, updatedTables);
        }
      } finally {
        setIsExecuting(false);
      }
    },
    [activeSql, isReady, refreshSchema, syncActiveDatabaseSnapshot, user],
  );

  const handleFormatSql = () => {
    if (!activeSql.trim()) return;
    try {
      const formatted = formatSql(activeSql, {
        language: 'sqlite',
        keywordCase: 'upper',
        tabWidth: 2,
      });
      updateActiveTabSql(formatted);
    } catch {
      // Keep original SQL if formatter rejects incomplete syntax
    }
  };

  const handleClearSql = () => {
    updateActiveTabSql('');
    setAiDiagnosis(null);
    setAiError(null);
    if (result?.status === 'error') {
      setResult(null);
    }
  };

  // Multi-Tab Handlers
  const handleAddTab = () => {
    const newId = makeSafeId('tab');
    const nextNumber = tabs.length + 1;
    const newTab: EditorTab = {
      id: newId,
      databaseId: activeDatabaseId,
      title: `Query ${nextNumber}`,
      sql: '-- Write SQL here\n',
      order: tabs.length,
      updatedAt: Date.now(),
    };
    setTabs((prev) => [...prev, newTab]);
    setActiveTabId(newId);
    setAiDiagnosis(null);
    setAiError(null);
  };

  const handleCloseTab = (tabId: string) => {
    if (tabs.length <= 1) return;
    setTabs((prev) => {
      const remaining = prev.filter((t) => t.id !== tabId);
      if (tabId === activeTabId && remaining.length > 0) {
        setActiveTabId(remaining[0].id);
      }
      return remaining.map((t, idx) => ({ ...t, order: idx }));
    });
    if (user) {
      void deleteCloudTab(user.id, tabId);
    }
  };

  const handleRenameTab = (tabId: string, newTitle: string) => {
    setTabs((prev) =>
      prev.map((t) =>
        t.id === tabId ? { ...t, title: newTitle.slice(0, 80), updatedAt: Date.now() } : t,
      ),
    );
  };

  // Multi-Database Handlers
  const handleSelectDatabase = async (dbId: string) => {
    const adapter = adapterRef.current;
    if (!adapter || dbId === activeDatabaseIdRef.current) return;
    setIsExecuting(true);
    setAiDiagnosis(null);
    setAiError(null);
    try {
      await adapter.switchDatabase(dbId, { seedStarter: false });
      activeDatabaseIdRef.current = dbId;
      setActiveDatabaseId(dbId);
      setSelectedTableKey(null);
      const schemaList = await refreshSchema();
      if (schemaList.length > 0) {
        const preview = await adapter.getTablePreview(schemaList[0].name, schemaList[0].schema, 100);
        setResult(preview);
      } else {
        setResult(null);
      }
    } finally {
      setIsExecuting(false);
    }
  };

  const handleCreateDatabase = async (name: string, seedStarter: boolean) => {
    const adapter = adapterRef.current;
    if (!adapter) return;
    const newId = makeSafeId('db');
    const newMeta: DatabaseWorkspaceMeta = {
      id: newId,
      name,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    setCreateDbOpen(false);
    setIsExecuting(true);
    try {
      await adapter.switchDatabase(newId, { seedStarter });
      const nextList = [...databasesRef.current, newMeta];
      databasesRef.current = nextList;
      activeDatabaseIdRef.current = newId;
      setDatabases(nextList);
      setActiveDatabaseId(newId);
      setSelectedTableKey(null);
      const updatedTables = await refreshSchema();
      setResult(null);
      void syncActiveDatabaseSnapshot(newMeta, updatedTables);
    } finally {
      setIsExecuting(false);
    }
  };

  const handleRenameDatabase = (nextName: string) => {
    if (!renamingDb) return;
    const updatedMeta: DatabaseWorkspaceMeta = {
      ...renamingDb,
      name: nextName,
      updatedAt: Date.now(),
    };
    const nextList = databasesRef.current.map((d) =>
      d.id === renamingDb.id ? updatedMeta : d,
    );
    databasesRef.current = nextList;
    setDatabases(nextList);
    setRenamingDb(null);
    if (updatedMeta.id === activeDatabaseIdRef.current) {
      void syncActiveDatabaseSnapshot(updatedMeta, tables);
    }
  };

  const handleDeleteDatabase = async () => {
    if (!deletingDb || databasesRef.current.length <= 1) return;
    const targetId = deletingDb.id;
    const remaining = databasesRef.current.filter((d) => d.id !== targetId);
    setDeletingDb(null);
    databasesRef.current = remaining;
    setDatabases(remaining);

    await storageRef.current?.deleteDatabaseBinary(targetId);
    if (user) {
      void deleteCloudDatabase(user.id, targetId);
    }

    if (activeDatabaseIdRef.current === targetId && remaining.length > 0) {
      await handleSelectDatabase(remaining[0].id);
    }
  };

  // Table & Import Actions
  const handlePreviewTable = async (table: TableSummary) => {
    const adapter = adapterRef.current;
    if (!adapter || !isReady) return;
    const key = `${table.schema}.${table.name}`;
    setSelectedTableKey(key);
    const qualified = table.schema === 'temp' ? `temp."${table.name}"` : `"${table.name}"`;
    const previewQuery = `SELECT * FROM ${qualified} LIMIT 100;`;
    updateActiveTabSql(previewQuery);
    await executeSql(previewQuery);
  };

  const handleDropTableConfirm = async () => {
    const adapter = adapterRef.current;
    if (!adapter || !droppingTable) return;
    const target = droppingTable;
    setDroppingTable(null);
    setIsExecuting(true);
    try {
      const res = await adapter.dropTable(target.name, target.schema);
      setResult(res);
      const updatedTables = await refreshSchema();
      if (activeDbMeta) {
        void syncActiveDatabaseSnapshot(activeDbMeta, updatedTables);
      }
    } finally {
      setIsExecuting(false);
    }
  };

  const handleImportFiles = async (fileList: FileList) => {
    const adapter = adapterRef.current;
    if (!adapter || !isReady) return;

    for (const file of Array.from(fileList)) {
      const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
      const text = await file.text();
      try {
        if (ext === 'sql') {
          const newId = makeSafeId('tab');
          const tabTitle = file.name.replace(/\.sql$/i, '').slice(0, 60) || 'Imported SQL';
          setTabs((prev) => [
            ...prev,
            {
              id: newId,
              databaseId: activeDatabaseIdRef.current,
              title: tabTitle,
              sql: text,
              order: prev.length,
              updatedAt: Date.now(),
            },
          ]);
          setActiveTabId(newId);
          await executeSql(text);
          setImportStatus(`Loaded ${file.name}`);
        } else if (ext === 'csv' || ext === 'json') {
          const parsed =
            ext === 'csv'
              ? parseCsvForSqlite(file.name, text)
              : parseJsonForSqlite(file.name, text);
          const batchSql = buildCreateAndInsertSql(parsed.suggestedTableName, parsed);
          const res = await adapter.execute(batchSql);
          if (res.status === 'success') {
            const updatedTables = await refreshSchema();
            const preview = await adapter.getTablePreview(parsed.suggestedTableName, 'main', 100);
            setResult(preview);
            setImportStatus(
              `Imported ${parsed.suggestedTableName} (${parsed.rows.length} rows)`,
            );
            if (activeDbMeta) {
              void syncActiveDatabaseSnapshot(activeDbMeta, updatedTables);
            }
          } else {
            setResult(res);
            setImportStatus(`Failed to import ${file.name}`);
          }
        } else {
          setImportStatus(`Unsupported file type: .${ext}`);
        }
      } catch (err) {
        setImportStatus(err instanceof Error ? err.message : `Import failed for ${file.name}`);
      }
    }
  };

  // Portable JSON Backup Export / Import
  const handleExportWorkspaceBackup = async () => {
    const adapter = adapterRef.current;
    const storage = storageRef.current;
    if (!adapter || !storage) return;

    const exportedDbs: BackupPayload['databases'] = [];
    for (const dbMeta of databasesRef.current) {
      let binary: Uint8Array | null = null;
      if (dbMeta.id === activeDatabaseIdRef.current) {
        binary = await adapter.exportBinary();
      } else {
        binary = await storage.loadDatabaseBinary(dbMeta.id);
      }
      exportedDbs.push({
        id: dbMeta.id,
        name: dbMeta.name,
        createdAt: dbMeta.createdAt,
        updatedAt: dbMeta.updatedAt,
        binaryBase64: binary ? uint8ToBase64(binary) : null,
      });
    }

    const payload: BackupPayload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      activeDatabaseId: activeDatabaseIdRef.current,
      activeTabId,
      theme,
      databases: exportedDbs,
      tabs,
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `sqllabs-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleImportWorkspaceBackup = async (file: File) => {
    const adapter = adapterRef.current;
    const storage = storageRef.current;
    if (!adapter || !storage) return;

    try {
      const parsed = JSON.parse(await file.text()) as Partial<BackupPayload>;
      if (!Array.isArray(parsed.databases) || parsed.databases.length === 0) {
        throw new Error('Invalid backup file: no databases found.');
      }

      const nextDbs: DatabaseWorkspaceMeta[] = [];
      for (const item of parsed.databases) {
        if (!item.id || !item.name) continue;
        nextDbs.push({
          id: String(item.id),
          name: String(item.name),
          createdAt: Number(item.createdAt ?? Date.now()),
          updatedAt: Number(item.updatedAt ?? Date.now()),
        });
        if (item.binaryBase64) {
          await storage.saveDatabaseBinary(String(item.id), base64ToUint8(item.binaryBase64));
        }
      }

      if (nextDbs.length === 0) {
        throw new Error('Invalid backup file: empty workspace.');
      }

      const nextTabs: EditorTab[] =
        Array.isArray(parsed.tabs) && parsed.tabs.length > 0 ? parsed.tabs : tabs;

      const nextActiveDb = nextDbs.some((d) => d.id === parsed.activeDatabaseId)
        ? String(parsed.activeDatabaseId)
        : nextDbs[0].id;
      const nextActiveTab = nextTabs.some((t) => t.id === parsed.activeTabId)
        ? String(parsed.activeTabId)
        : nextTabs[0].id;
      const nextTheme: ThemeMode = parsed.theme === 'light' ? 'light' : 'dark';

      databasesRef.current = nextDbs;
      activeDatabaseIdRef.current = nextActiveDb;
      setDatabases(nextDbs);
      setTabs(nextTabs);
      setActiveDatabaseId(nextActiveDb);
      setActiveTabId(nextActiveTab);
      setTheme(nextTheme);
      applyThemeClass(nextTheme);

      await storage.saveDatabasesMeta(nextDbs);
      await storage.saveTabs(nextTabs);
      await storage.savePreferences({
        theme: nextTheme,
        activeDatabaseId: nextActiveDb,
        activeTabId: nextActiveTab,
        updatedAt: Date.now(),
      });

      await adapter.switchDatabase(nextActiveDb, { seedStarter: false });
      await refreshSchema();
      const targetSql = nextTabs.find((t) => t.id === nextActiveTab)?.sql ?? '';
      if (targetSql.trim()) {
        const res = await adapter.execute(targetSql);
        setResult(res);
      } else {
        setResult(null);
      }
      setImportStatus(`Restored backup (${nextDbs.length} DBs)`);
    } catch (err) {
      setSyncNotice(err instanceof Error ? err.message : 'Failed to import backup file.');
    }
  };

  // Cloud Conflict Resolution
  const handleConflictMerge = async () => {
    const cloud = pendingCloudConflict;
    const storage = storageRef.current;
    const adapter = adapterRef.current;
    if (!cloud || !storage || !adapter || !user) return;
    setPendingCloudConflict(null);

    const mergedDbs = [...databasesRef.current];
    for (const cDb of cloud.databases) {
      if (!mergedDbs.some((d) => d.id === cDb.id)) {
        await storage.saveDatabaseBinary(cDb.id, cDb.binary);
        mergedDbs.push({
          id: cDb.id,
          name: cDb.name,
          createdAt: cDb.updatedAtMs,
          updatedAt: cDb.updatedAtMs,
        });
      }
    }

    const mergedTabs = [...tabs];
    for (const cTab of cloud.tabs) {
      if (!mergedTabs.some((t) => t.id === cTab.id)) {
        mergedTabs.push(cTab);
      }
    }

    databasesRef.current = mergedDbs;
    setDatabases(mergedDbs);
    setTabs(mergedTabs);
    await storage.saveDatabasesMeta(mergedDbs);
    await storage.saveTabs(mergedTabs);
    await pushAllLocalToCloud(user);
  };

  const handleConflictUseCloud = async () => {
    const cloud = pendingCloudConflict;
    const storage = storageRef.current;
    const adapter = adapterRef.current;
    if (!cloud || !storage || !adapter) return;
    setPendingCloudConflict(null);

    const cloudMeta: DatabaseWorkspaceMeta[] = cloud.databases.map((d) => ({
      id: d.id,
      name: d.name,
      createdAt: d.updatedAtMs,
      updatedAt: d.updatedAtMs,
    }));

    for (const cDb of cloud.databases) {
      await storage.saveDatabaseBinary(cDb.id, cDb.binary);
    }

    const nextDbs = cloudMeta.length > 0 ? cloudMeta : databasesRef.current;
    const nextTabs = cloud.tabs.length > 0 ? cloud.tabs : tabs;
    const nextActiveDb = nextDbs.some((d) => d.id === cloud.activeDatabaseId)
      ? cloud.activeDatabaseId
      : nextDbs[0].id;
    const nextActiveTab = nextTabs.some((t) => t.id === cloud.activeTabId)
      ? cloud.activeTabId
      : nextTabs[0].id;

    databasesRef.current = nextDbs;
    activeDatabaseIdRef.current = nextActiveDb;
    setDatabases(nextDbs);
    setTabs(nextTabs);
    setActiveDatabaseId(nextActiveDb);
    setActiveTabId(nextActiveTab);
    setTheme(cloud.theme);
    applyThemeClass(cloud.theme);

    await adapter.switchDatabase(nextActiveDb, { seedStarter: false });
    await refreshSchema();
    const targetSql = nextTabs.find((t) => t.id === nextActiveTab)?.sql ?? '';
    if (targetSql.trim()) {
      const res = await adapter.execute(targetSql);
      setResult(res);
    }
  };

  const handleConflictKeepLocal = async () => {
    setPendingCloudConflict(null);
    if (user) {
      await pushAllLocalToCloud(user);
    }
  };

  // AI Bug Finder
  const handleAskAiBugFinder = async (sqlOverride?: string) => {
    const targetSql = (sqlOverride ?? activeSql).trim();
    if (!targetSql) return;

    setAiLoading(true);
    setAiError(null);
    setAiDiagnosis(null);

    const schemaSummary = tables
      .map(
        (t) =>
          `${t.schema === 'temp' ? 'TEMP ' : ''}${t.name}(${t.columns
            .map((c) => `${c.name} ${c.type}${c.primaryKey ? ' PK' : ''}`)
            .join(', ')})`,
      )
      .join('\n');

    try {
      const response = await fetch('/api/ai/debug-sql', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sql: targetSql,
          errorMessage: result?.status === 'error' ? result.error?.rawMessage : '',
          schemaSummary,
        }),
      });
      const data = (await response.json()) as AiBugDiagnosis & { error?: string };
      if (!response.ok) {
        setAiError(data.error || 'AI Bug Finder could not analyze this query.');
        return;
      }
      setAiDiagnosis(data);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Network error calling AI Bug Finder.');
    } finally {
      setAiLoading(false);
    }
  };

  const handleApplyAiFix = (fixedSql: string, runImmediately: boolean) => {
    updateActiveTabSql(fixedSql);
    if (runImmediately) {
      void executeSql(fixedSql);
    }
  };

  const mainTableCount = tables.filter((t) => t.schema === 'main').length;
  const tempTableCount = tables.filter((t) => t.schema === 'temp').length;

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-[#E9EEF5] dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100">
      <TopBar
        theme={theme}
        onToggleTheme={handleToggleTheme}
        sidebarOpen={sidebarOpen}
        onToggleSidebar={() => setSidebarOpen((o) => !o)}
        activeDbName={activeDbMeta?.name ?? 'main_db'}
        tableCount={mainTableCount}
        tempTableCount={tempTableCount}
        isReady={isReady}
        user={user}
        syncStatus={syncStatus}
        lastSyncedAt={lastSyncedAt}
        onOpenAuthModal={() => setAuthModalOpen(true)}
        onSignOut={() => void signOutCloud()}
        onManualSync={() => {
          if (user) void pushAllLocalToCloud(user);
        }}
      />

      {syncNotice && (
        <div className="px-4 py-1.5 text-xs bg-amber-100 dark:bg-amber-950/50 border-b border-amber-300 dark:border-amber-900/60 text-amber-900 dark:text-amber-200 flex items-center justify-between gap-2 shrink-0">
          <span>{syncNotice}</span>
          <button
            type="button"
            onClick={() => setSyncNotice(null)}
            className="text-xs font-semibold hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {initError ? (
        <main className="flex-1 flex items-center justify-center p-6">
          <div className="max-w-md rounded-lg border border-red-300 dark:border-red-900/60 bg-white dark:bg-[#111827] p-6">
            <h1 className="text-base font-semibold text-red-600 dark:text-red-400">
              Could not initialize SQL engine
            </h1>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">{initError}</p>
          </div>
        </main>
      ) : (
        <div className="flex-1 min-h-0 flex relative overflow-hidden">
          {sidebarOpen && (
            <div
              className="fixed inset-0 top-12 z-20 bg-slate-950/40 md:hidden"
              onClick={() => setSidebarOpen(false)}
              aria-hidden="true"
            />
          )}

          {sidebarOpen && (
            <div className="fixed inset-y-0 top-12 left-0 z-30 w-72 md:static md:z-auto md:w-68 lg:w-74 shrink-0 h-[calc(100vh-3rem)] md:h-full">
              <SchemaExplorer
                databases={databases}
                activeDatabaseId={activeDatabaseId}
                onSelectDatabase={(dbId) => void handleSelectDatabase(dbId)}
                onCreateDatabase={() => setCreateDbOpen(true)}
                onRenameDatabase={(dbMeta) => setRenamingDb(dbMeta)}
                onDeleteDatabase={(dbMeta) => setDeletingDb(dbMeta)}
                tables={tables}
                isReady={isReady}
                onRefreshSchema={() => void refreshSchema()}
                onCreateTable={() => setCreateTableOpen(true)}
                onPreviewTable={(tbl) => {
                  void handlePreviewTable(tbl);
                  if (window.innerWidth < 768) setSidebarOpen(false);
                }}
                onDropTable={(tbl) => setDroppingTable(tbl)}
                onInsertTableName={(name) =>
                  setInsertTokenRequest({ text: `"${name}"`, seq: Date.now() })
                }
                onImportFiles={(files) => void handleImportFiles(files)}
                importStatus={importStatus}
                onLoadSnippet={(snippet: SqlSnippet) => {
                  setSelectedTableKey(null);
                  updateActiveTabSql(snippet.sql);
                  void executeSql(snippet.sql);
                  if (window.innerWidth < 768) setSidebarOpen(false);
                }}
                history={history}
                onLoadHistoryQuery={(histSql) => {
                  updateActiveTabSql(histSql);
                  if (window.innerWidth < 768) setSidebarOpen(false);
                }}
                selectedTableKey={selectedTableKey}
              />
            </div>
          )}

          <main
            ref={splitContainerRef}
            className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden"
          >
            <div style={{ height: `${editorHeightPct}%` }} className="min-h-0 shrink-0">
              <SqlEditorPanel
                tabs={tabs}
                activeTabId={activeTabId}
                onSelectTab={(id) => {
                  setActiveTabId(id);
                  setAiDiagnosis(null);
                  setAiError(null);
                }}
                onAddTab={handleAddTab}
                onCloseTab={handleCloseTab}
                onRenameTab={handleRenameTab}
                value={activeSql}
                onChange={updateActiveTabSql}
                onRun={executeSql}
                onFormat={handleFormatSql}
                onClear={handleClearSql}
                onAiBugCheck={(sqlToCheck) => void handleAskAiBugFinder(sqlToCheck)}
                aiChecking={aiLoading}
                isReady={isReady}
                isExecuting={isExecuting}
                theme={theme}
                error={result?.status === 'error' ? (result.error ?? null) : null}
                insertTokenRequest={insertTokenRequest}
              />
            </div>

            <div
              role="separator"
              aria-orientation="horizontal"
              aria-label="Resize editor and results panels"
              onMouseDown={() => {
                isDraggingSplit.current = true;
                document.body.style.cursor = 'row-resize';
              }}
              className="h-1.5 shrink-0 cursor-row-resize bg-slate-300 dark:bg-slate-800/80 hover:bg-blue-600/80 dark:hover:bg-blue-500/70 transition-colors"
            />

            <div className="flex-1 min-h-0">
              <ResultsPanel
                result={result}
                isExecuting={isExecuting}
                aiDiagnosis={aiDiagnosis}
                aiError={aiError}
                aiLoading={aiLoading}
                onAskAiBugFinder={() => void handleAskAiBugFinder()}
                onApplyAiFix={handleApplyAiFix}
              />
            </div>
          </main>
        </div>
      )}

      <AuthModal
        isOpen={authModalOpen}
        supabaseReady={supabaseReady}
        onClose={() => setAuthModalOpen(false)}
        onExportWorkspaceBackup={() => void handleExportWorkspaceBackup()}
        onImportWorkspaceBackup={(file) => void handleImportWorkspaceBackup(file)}
      />

      <CreateDatabaseModal
        isOpen={createDbOpen}
        onCancel={() => setCreateDbOpen(false)}
        onCreate={(name, seed) => void handleCreateDatabase(name, seed)}
      />

      <RenameDatabaseModal
        key={renamingDb?.id ?? 'none'}
        isOpen={Boolean(renamingDb)}
        initialName={renamingDb?.name ?? ''}
        onCancel={() => setRenamingDb(null)}
        onSave={handleRenameDatabase}
      />

      <DeleteConfirmModal
        isOpen={Boolean(deletingDb)}
        title={`Delete database "${deletingDb?.name ?? ''}"?`}
        description="This permanently deletes this database and all of its tables from local browser storage (and cloud backup if signed in)."
        confirmLabel="Delete Database"
        onCancel={() => setDeletingDb(null)}
        onConfirm={() => void handleDeleteDatabase()}
      />

      <CreateTableModal
        isOpen={createTableOpen}
        onCancel={() => setCreateTableOpen(false)}
        onCreateSql={(ddl) => {
          setCreateTableOpen(false);
          updateActiveTabSql(ddl);
          void executeSql(ddl);
        }}
      />

      <DeleteConfirmModal
        isOpen={Boolean(droppingTable)}
        title={`Drop table "${droppingTable?.name ?? ''}"?`}
        description="This removes the table and all of its rows from the active database."
        confirmLabel="Drop Table"
        onCancel={() => setDroppingTable(null)}
        onConfirm={() => void handleDropTableConfirm()}
      />

      <CloudConflictModal
        isOpen={Boolean(pendingCloudConflict)}
        localDbCount={databases.length}
        cloudDbCount={pendingCloudConflict?.databases.length ?? 0}
        cloudTabCount={pendingCloudConflict?.tabs.length ?? 0}
        onMergeBoth={() => void handleConflictMerge()}
        onUseCloudReplaceLocal={() => void handleConflictUseCloud()}
        onKeepLocalPushToCloud={() => void handleConflictKeepLocal()}
      />
    </div>
  );
}

export default function App() {
  if (
    typeof window !== 'undefined' &&
    window.location.pathname.replace(/\/+$/, '') === '/privacy'
  ) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 px-6 py-12">
        <div className="max-w-2xl mx-auto space-y-5">
          <h1 className="text-2xl font-bold">SQL Labs — Privacy Policy</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            All SQL databases, tables, and editor tabs you create in SQL Labs are stored locally in
            your browser by default.
          </p>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            If you choose to sign in with Google or Email, your email and user ID are used solely to
            authenticate you and sync your private databases and query tabs across sessions. Each
            user&apos;s data is strictly isolated to their own account.
          </p>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Contact: sudharsan4787@gmail.com
          </p>
          <a
            href="/"
            className="inline-block text-sm font-semibold text-blue-700 dark:text-blue-400 hover:underline"
          >
            ← Back to SQL Labs
          </a>
        </div>
      </div>
    );
  }

  return (
    <ErrorBoundary>
      <QueryLabWorkspace />
    </ErrorBoundary>
  );
}
