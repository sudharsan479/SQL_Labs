import { openDB, type IDBPDatabase } from 'idb';
import type {
  DatabaseWorkspaceMeta,
  EditorTab,
  QueryHistoryEntry,
  StorageProvider,
  WorkspacePreferences,
} from '../engine/types';

const DB_NAME = 'querylab-local-db';
const DB_VERSION = 2;
const STORE_DATABASES = 'databases';
const STORE_WORKSPACE = 'workspace';
const STORE_META = 'meta';

const KEY_DATABASES_META = 'databases-meta';
const KEY_TABS = 'editor-tabs';
const KEY_HISTORY = 'query-history';
const KEY_PREFERENCES = 'user-preferences';
const LEGACY_WORKSPACE_KEY = 'default-workspace';

interface DatabaseRecord {
  id: string;
  binary: Uint8Array;
  updatedAt: number;
}

export class IndexedDbStorageProvider implements StorageProvider {
  private dbPromise: Promise<IDBPDatabase> | null = null;

  private getDb(): Promise<IDBPDatabase> {
    if (!this.dbPromise) {
      this.dbPromise = openDB(DB_NAME, DB_VERSION, {
        upgrade(db) {
          if (!db.objectStoreNames.contains(STORE_DATABASES)) {
            db.createObjectStore(STORE_DATABASES, { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains(STORE_WORKSPACE)) {
            db.createObjectStore(STORE_WORKSPACE, { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains(STORE_META)) {
            db.createObjectStore(STORE_META, { keyPath: 'id' });
          }
        },
      });
    }
    return this.dbPromise;
  }

  async loadDatabaseBinary(key: string): Promise<Uint8Array | null> {
    try {
      const db = await this.getDb();
      const record = (await db.get(STORE_DATABASES, key)) as DatabaseRecord | undefined;
      if (!record?.binary) {
        return null;
      }
      return record.binary instanceof Uint8Array
        ? record.binary
        : new Uint8Array(record.binary);
    } catch {
      return null;
    }
  }

  async saveDatabaseBinary(key: string, data: Uint8Array): Promise<void> {
    const db = await this.getDb();
    const record: DatabaseRecord = {
      id: key,
      binary: new Uint8Array(data),
      updatedAt: Date.now(),
    };
    await db.put(STORE_DATABASES, record);
  }

  async deleteDatabaseBinary(key: string): Promise<void> {
    const db = await this.getDb();
    await db.delete(STORE_DATABASES, key);
  }

  async loadDatabasesMeta(): Promise<DatabaseWorkspaceMeta[]> {
    try {
      const db = await this.getDb();
      const record = (await db.get(STORE_META, KEY_DATABASES_META)) as
        | { id: string; items: DatabaseWorkspaceMeta[] }
        | undefined;
      return Array.isArray(record?.items) ? record.items : [];
    } catch {
      return [];
    }
  }

  async saveDatabasesMeta(list: DatabaseWorkspaceMeta[]): Promise<void> {
    const db = await this.getDb();
    await db.put(STORE_META, { id: KEY_DATABASES_META, items: list });
  }

  async loadTabs(): Promise<EditorTab[]> {
    try {
      const db = await this.getDb();
      const record = (await db.get(STORE_META, KEY_TABS)) as
        | { id: string; items: EditorTab[] }
        | undefined;
      if (Array.isArray(record?.items) && record.items.length > 0) {
        return record.items;
      }
      // Migrate legacy Phase 1 SQL tab if present
      const legacy = (await db.get(STORE_WORKSPACE, LEGACY_WORKSPACE_KEY)) as
        | { sql?: string; updatedAt?: number }
        | undefined;
      if (legacy?.sql) {
        return [
          {
            id: 'tab-starter',
            databaseId: 'default-sqlite-workspace',
            title: 'Query 1',
            sql: legacy.sql,
            order: 0,
            updatedAt: legacy.updatedAt ?? Date.now(),
          },
        ];
      }
      return [];
    } catch {
      return [];
    }
  }

  async saveTabs(tabs: EditorTab[]): Promise<void> {
    const db = await this.getDb();
    await db.put(STORE_META, { id: KEY_TABS, items: tabs });
  }

  async loadHistory(): Promise<QueryHistoryEntry[]> {
    try {
      const db = await this.getDb();
      const record = (await db.get(STORE_META, KEY_HISTORY)) as
        | { id: string; items: QueryHistoryEntry[] }
        | undefined;
      return Array.isArray(record?.items) ? record.items : [];
    } catch {
      return [];
    }
  }

  async saveHistory(entries: QueryHistoryEntry[]): Promise<void> {
    const db = await this.getDb();
    await db.put(STORE_META, { id: KEY_HISTORY, items: entries.slice(0, 50) });
  }

  async loadPreferences(): Promise<WorkspacePreferences | null> {
    try {
      const db = await this.getDb();
      const record = (await db.get(STORE_META, KEY_PREFERENCES)) as
        | (WorkspacePreferences & { id: string })
        | undefined;
      if (record) {
        return {
          theme: record.theme,
          activeDatabaseId: record.activeDatabaseId,
          activeTabId: record.activeTabId,
          updatedAt: record.updatedAt,
        };
      }
      // Check legacy Phase 1 workspace theme
      const legacy = (await db.get(STORE_WORKSPACE, LEGACY_WORKSPACE_KEY)) as
        | { theme?: 'dark' | 'light'; updatedAt?: number }
        | undefined;
      if (legacy?.theme) {
        return {
          theme: legacy.theme,
          activeDatabaseId: 'default-sqlite-workspace',
          activeTabId: 'tab-starter',
          updatedAt: legacy.updatedAt ?? Date.now(),
        };
      }
      return null;
    } catch {
      return null;
    }
  }

  async savePreferences(prefs: WorkspacePreferences): Promise<void> {
    const db = await this.getDb();
    await db.put(STORE_META, { id: KEY_PREFERENCES, ...prefs });
  }
}

export class MemoryStorageProvider implements StorageProvider {
  private binaries = new Map<string, Uint8Array>();
  private dbsMeta: DatabaseWorkspaceMeta[] = [];
  private tabs: EditorTab[] = [];
  private history: QueryHistoryEntry[] = [];
  private prefs: WorkspacePreferences | null = null;

  async loadDatabaseBinary(key: string): Promise<Uint8Array | null> {
    const data = this.binaries.get(key);
    return data ? new Uint8Array(data) : null;
  }

  async saveDatabaseBinary(key: string, data: Uint8Array): Promise<void> {
    this.binaries.set(key, new Uint8Array(data));
  }

  async deleteDatabaseBinary(key: string): Promise<void> {
    this.binaries.delete(key);
  }

  async loadDatabasesMeta(): Promise<DatabaseWorkspaceMeta[]> {
    return [...this.dbsMeta];
  }

  async saveDatabasesMeta(list: DatabaseWorkspaceMeta[]): Promise<void> {
    this.dbsMeta = [...list];
  }

  async loadTabs(): Promise<EditorTab[]> {
    return [...this.tabs];
  }

  async saveTabs(tabs: EditorTab[]): Promise<void> {
    this.tabs = [...tabs];
  }

  async loadHistory(): Promise<QueryHistoryEntry[]> {
    return [...this.history];
  }

  async saveHistory(entries: QueryHistoryEntry[]): Promise<void> {
    this.history = [...entries];
  }

  async loadPreferences(): Promise<WorkspacePreferences | null> {
    return this.prefs ? { ...this.prefs } : null;
  }

  async savePreferences(prefs: WorkspacePreferences): Promise<void> {
    this.prefs = { ...prefs };
  }
}
