import type { DatabaseWorkspaceMeta, EditorTab, ThemeMode } from '../engine/types';
import { getSupabaseClient } from './supabaseClient';

export interface CloudDatabaseSnapshot {
  id: string;
  name: string;
  binary: Uint8Array;
  tableCount: number;
  updatedAtMs: number;
}

export interface CloudWorkspaceBundle {
  activeDatabaseId: string;
  activeTabId: string;
  theme: ThemeMode;
  databases: CloudDatabaseSnapshot[];
  tabs: EditorTab[];
  updatedAtMs: number;
}

function uint8ToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    parts.push(String.fromCharCode(...slice));
  }
  return btoa(parts.join(''));
}

function base64ToUint8(base64: string): Uint8Array {
  const binaryStr = atob(base64);
  const len = binaryStr.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryStr.charCodeAt(i);
  }
  return bytes;
}

export async function saveCloudProfile(
  userId: string,
  prefs: { activeDatabaseId: string; activeTabId: string; theme: ThemeMode },
): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) return;
  const { error } = await supabase.from('sqllabs_profiles').upsert(
    {
      user_id: userId,
      active_database_id: prefs.activeDatabaseId,
      active_tab_id: prefs.activeTabId,
      theme: prefs.theme,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id' },
  );
  if (error) throw error;
}

export async function fetchCloudWorkspace(userId: string): Promise<CloudWorkspaceBundle | null> {
  const supabase = getSupabaseClient();
  if (!supabase) return null;

  const [profileRes, dbsRes, tabsRes] = await Promise.all([
    supabase
      .from('sqllabs_profiles')
      .select('active_database_id, active_tab_id, theme, updated_at')
      .eq('user_id', userId)
      .maybeSingle(),
    supabase
      .from('sqllabs_databases')
      .select('id, name, binary_base64, table_count, updated_at')
      .eq('user_id', userId)
      .limit(50),
    supabase
      .from('sqllabs_tabs')
      .select('id, database_id, title, sql, sort_order, updated_at')
      .eq('user_id', userId)
      .order('sort_order', { ascending: true })
      .limit(100),
  ]);

  if (profileRes.error) throw profileRes.error;
  if (dbsRes.error) throw dbsRes.error;
  if (tabsRes.error) throw tabsRes.error;

  const databases: CloudDatabaseSnapshot[] = (dbsRes.data ?? []).map((row) => ({
    id: String(row.id),
    name: String(row.name),
    binary: base64ToUint8(String(row.binary_base64 ?? '')),
    tableCount: Number(row.table_count ?? 0),
    updatedAtMs: row.updated_at ? Date.parse(String(row.updated_at)) : Date.now(),
  }));

  const tabs: EditorTab[] = (tabsRes.data ?? []).map((row) => ({
    id: String(row.id),
    databaseId: String(row.database_id),
    title: String(row.title),
    sql: String(row.sql ?? ''),
    order: Number(row.sort_order ?? 0),
    updatedAt: row.updated_at ? Date.parse(String(row.updated_at)) : Date.now(),
  }));

  if (!profileRes.data && databases.length === 0 && tabs.length === 0) {
    return null;
  }

  return {
    activeDatabaseId:
      profileRes.data?.active_database_id || databases[0]?.id || 'default-sqlite-workspace',
    activeTabId: profileRes.data?.active_tab_id || tabs[0]?.id || 'tab-1',
    theme: profileRes.data?.theme === 'light' ? 'light' : 'dark',
    databases,
    tabs,
    updatedAtMs: profileRes.data?.updated_at
      ? Date.parse(String(profileRes.data.updated_at))
      : Date.now(),
  };
}

export async function pushDatabaseToCloud(
  userId: string,
  meta: DatabaseWorkspaceMeta,
  binary: Uint8Array,
  tableCount: number,
): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) return;
  const { error } = await supabase.from('sqllabs_databases').upsert(
    {
      id: meta.id,
      user_id: userId,
      name: meta.name,
      binary_base64: uint8ToBase64(binary),
      table_count: tableCount,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id,id' },
  );
  if (error) throw error;
}

export async function deleteCloudDatabase(userId: string, databaseId: string): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) return;
  const { error } = await supabase
    .from('sqllabs_databases')
    .delete()
    .eq('user_id', userId)
    .eq('id', databaseId);
  if (error) throw error;
}

export async function pushTabToCloud(userId: string, tab: EditorTab): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) return;
  const { error } = await supabase.from('sqllabs_tabs').upsert(
    {
      id: tab.id,
      user_id: userId,
      database_id: tab.databaseId,
      title: tab.title,
      sql: tab.sql,
      sort_order: tab.order,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id,id' },
  );
  if (error) throw error;
}

export async function deleteCloudTab(userId: string, tabId: string): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) return;
  const { error } = await supabase
    .from('sqllabs_tabs')
    .delete()
    .eq('user_id', userId)
    .eq('id', tabId);
  if (error) throw error;
}
