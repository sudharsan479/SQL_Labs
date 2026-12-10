import test from 'node:test';
import assert from 'node:assert/strict';
import { SQLiteWasmAdapter } from '../src/engine/sqliteWasmAdapter.ts';
import { MemoryStorageProvider } from '../src/persistence/indexedDbStorage.ts';

test('Step 1: SQLite WASM engine seeds starter dataset, runs full CRUD/JOIN/GROUP BY, preserves temp tables, and survives simulated refresh', async () => {
  const storage = new MemoryStorageProvider();
  const adapter = new SQLiteWasmAdapter({ storage });

  await adapter.init();

  // 1. Starter tables & 25 employee rows seeded
  const initialTables = await adapter.listTables();
  assert.deepEqual(
    initialTables.map((t) => [t.name, t.rowCount]),
    [
      ['departments', 5],
      ['employees', 25],
    ],
  );

  // 2. JOIN + GROUP BY query works on starter data
  const joinResult = await adapter.execute(`
    SELECT d.dept_name, COUNT(e.emp_id) AS cnt, SUM(e.salary) AS total
    FROM departments d
    JOIN employees e ON d.dept_id = e.dept_id
    GROUP BY d.dept_id, d.dept_name
    ORDER BY d.dept_id ASC;
  `);
  assert.equal(joinResult.status, 'success');
  assert.equal(joinResult.statements[0].rows.length, 5);
  assert.equal(joinResult.statements[0].rows[0][0], 'Engineering');
  assert.equal(joinResult.statements[0].rows[0][1], 7);

  // 3. CREATE TABLE + INSERT 25 records + UPDATE + DELETE
  const createRes = await adapter.execute(`
    CREATE TABLE test_projects (
      id INTEGER PRIMARY KEY,
      title TEXT NOT NULL,
      budget INTEGER NOT NULL
    );
  `);
  assert.equal(createRes.status, 'success');
  assert.equal(createRes.mutatedDatabase, true);

  const valuesSql = Array.from({ length: 25 }, (_, idx) => {
    const id = idx + 1;
    return `(${id}, 'Project ${id}', ${id * 1000})`;
  }).join(', ');
  const insertRes = await adapter.execute(
    `INSERT INTO test_projects (id, title, budget) VALUES ${valuesSql};`,
  );
  assert.equal(insertRes.status, 'success');
  assert.equal(insertRes.totalRowsAffected, 25);

  const updateRes = await adapter.execute(
    `UPDATE test_projects SET budget = budget + 500 WHERE id <= 5;`,
  );
  assert.equal(updateRes.status, 'success');
  assert.equal(updateRes.totalRowsAffected, 5);

  const deleteRes = await adapter.execute(
    `DELETE FROM test_projects WHERE id > 20;`,
  );
  assert.equal(deleteRes.status, 'success');
  assert.equal(deleteRes.totalRowsAffected, 5);

  const selectRes = await adapter.execute(`SELECT COUNT(*) FROM test_projects;`);
  assert.equal(selectRes.statements[0].rows[0][0], 20);

  // 4. TEMP TABLE across separate executions in same session
  const tempCreateRes = await adapter.execute(`
    CREATE TEMP TABLE session_notes AS
    SELECT id, title FROM test_projects WHERE id <= 3;
  `);
  assert.equal(tempCreateRes.status, 'success');

  const tempSelectRes = await adapter.execute(`SELECT * FROM session_notes ORDER BY id;`);
  assert.equal(tempSelectRes.status, 'success');
  assert.equal(tempSelectRes.statements[0].rows.length, 3);

  const tablesWithTemp = await adapter.listTables();
  assert.ok(tablesWithTemp.some((t) => t.name === 'session_notes' && t.schema === 'temp'));

  // 5. Simulate page refresh with a brand new adapter sharing the same storage
  adapter.dispose();
  const refreshedAdapter = new SQLiteWasmAdapter({ storage });
  await refreshedAdapter.init();

  const persistedRes = await refreshedAdapter.execute(`SELECT COUNT(*) FROM test_projects;`);
  assert.equal(persistedRes.status, 'success');
  assert.equal(persistedRes.statements[0].rows[0][0], 20);

  const afterRefreshTables = await refreshedAdapter.listTables();
  assert.ok(!afterRefreshTables.some((t) => t.name === 'session_notes'));

  // 6. Reset workspace restores starter schema only
  await refreshedAdapter.resetWorkspace();
  const resetTables = await refreshedAdapter.listTables();
  assert.deepEqual(
    resetTables.map((t) => t.name),
    ['departments', 'employees'],
  );
  refreshedAdapter.dispose();
});
