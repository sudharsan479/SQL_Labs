import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url';
import { IndexedDbStorageProvider } from '../persistence/indexedDbStorage';
import { formatSqliteError } from './sqlErrorParser';
import { SQLiteWasmAdapter } from './sqliteWasmAdapter';

export function createBrowserSqliteAdapter() {
  const storage = new IndexedDbStorageProvider();
  const adapter = new SQLiteWasmAdapter(
    {
      storage,
      locateFile: () => wasmUrl,
    },
    formatSqliteError,
  );
  return { adapter, storage };
}
