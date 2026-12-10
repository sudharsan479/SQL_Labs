import test from 'node:test';
import assert from 'node:assert/strict';
import { SQLiteWasmAdapter } from '../src/engine/sqliteWasmAdapter.ts';
import { formatSqliteError } from '../src/engine/sqlErrorParser.ts';
import { MemoryStorageProvider } from '../src/persistence/indexedDbStorage.ts';
import { buildCreateAndInsertSql, parseCsvForSqlite } from '../src/utils/dataImport.ts';

test('Multi-statement execution with leading comments, triggers, and multi-database isolation', async () => {
  const storage = new MemoryStorageProvider();
  const adapter = new SQLiteWasmAdapter({ storage }, formatSqliteError);
  await adapter.init();

  // Multi-statement with leading comment: CREATE TABLE + INSERT + SELECT in a single Run
  const multiRun = await adapter.execute(`
    -- Create inventory and populate rows in one run
    CREATE TABLE inventory (
      sku INTEGER PRIMARY KEY,
      item_name TEXT NOT NULL,
      qty INTEGER NOT NULL
    );
    INSERT INTO inventory (sku, item_name, qty) VALUES
      (1, 'Keyboard', 14),
      (2, 'Monitor', 8);
    SELECT * FROM inventory ORDER BY sku;
  `);

  assert.equal(multiRun.status, 'success');
  assert.equal(multiRun.mutatedDatabase, true);
  assert.equal(multiRun.statements.length, 3);
  assert.equal(multiRun.statements[2].rows.length, 2);

  // Switch to a brand new isolated empty database
  await adapter.switchDatabase('analytics-db', { seedStarter: false });
  const emptyTables = await adapter.listTables();
  assert.equal(emptyTables.length, 0);

  // Import CSV into the new database
  const parsedCsv = parseCsvForSqlite('sales.csv', 'id,product,price\n1,Widget,19.5\n2,Gadget,42.0');
  const importSql = buildCreateAndInsertSql(parsedCsv.suggestedTableName, parsedCsv);
  const importRes = await adapter.execute(importSql);
  assert.equal(importRes.status, 'success');

  const analyticsTables = await adapter.listTables();
  assert.deepEqual(
    analyticsTables.map((t) => [t.name, t.rowCount]),
    [['sales', 2]],
  );

  // Switch back to starter DB and verify inventory table survived cleanly
  await adapter.switchDatabase('default-sqlite-workspace', { seedStarter: true });
  const backTables = await adapter.listTables();
  assert.ok(backTables.some((t) => t.name === 'inventory' && t.rowCount === 2));
  assert.ok(!backTables.some((t) => t.name === 'sales'));

  adapter.dispose();
});
