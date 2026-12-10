import test from 'node:test';
import assert from 'node:assert/strict';
import { format as formatSql } from 'sql-formatter';
import { SQLiteWasmAdapter } from '../src/engine/sqliteWasmAdapter.ts';
import { formatSqliteError } from '../src/engine/sqlErrorParser.ts';
import { DEFAULT_STARTER_SQL, QUICK_SNIPPETS } from '../src/engine/starterDataset.ts';
import { MemoryStorageProvider } from '../src/persistence/indexedDbStorage.ts';
import { serializeToCsv } from '../src/utils/csvExport.ts';

test('Phase 1 Definition of Done: Complete PRD acceptance suite', async () => {
  const storage = new MemoryStorageProvider();
  const adapter = new SQLiteWasmAdapter({ storage }, formatSqliteError);
  await adapter.init();

  // Verify default starter SQL runs cleanly
  const starterRes = await adapter.execute(DEFAULT_STARTER_SQL);
  assert.equal(starterRes.status, 'success');
  assert.equal(starterRes.statements[0].rows.length, 5);

  // Verify all quick snippets execute cleanly
  for (const snippet of QUICK_SNIPPETS) {
    const res = await adapter.execute(snippet.sql);
    assert.equal(res.status, 'success', `Snippet ${snippet.id} failed: ${res.error?.message}`);
  }

  // Verify SQL formatter works on starter query
  const formatted = formatSql(DEFAULT_STARTER_SQL, { language: 'sqlite', keywordCase: 'upper' });
  assert.ok(formatted.includes('SELECT'));

  // 1. CREATE TABLE
  const createRes = await adapter.execute(`
    CREATE TABLE orders (
      order_id INTEGER PRIMARY KEY,
      emp_id INTEGER NOT NULL,
      amount INTEGER NOT NULL,
      notes TEXT
    );
  `);
  assert.equal(createRes.status, 'success');

  // 2. INSERT 25 records
  const rowsSql = Array.from({ length: 25 }, (_, i) => {
    const id = i + 1;
    const empId = 101 + (i % 5);
    const notes = i % 3 === 0 ? 'NULL' : `'Order note #${id}'`;
    return `(${id}, ${empId}, ${id * 150}, ${notes})`;
  }).join(', ');
  const insertRes = await adapter.execute(
    `INSERT INTO orders (order_id, emp_id, amount, notes) VALUES ${rowsSql};`,
  );
  assert.equal(insertRes.status, 'success');
  assert.equal(insertRes.totalRowsAffected, 25);

  // 3. SELECT
  const selectRes = await adapter.execute('SELECT * FROM orders ORDER BY order_id ASC;');
  assert.equal(selectRes.status, 'success');
  assert.equal(selectRes.statements[0].rows.length, 25);

  // 4. UPDATE
  const updateRes = await adapter.execute('UPDATE orders SET amount = amount + 100 WHERE emp_id = 101;');
  assert.equal(updateRes.status, 'success');
  assert.equal(updateRes.totalRowsAffected, 5);

  // 5. DELETE
  const deleteRes = await adapter.execute('DELETE FROM orders WHERE order_id > 22;');
  assert.equal(deleteRes.status, 'success');
  assert.equal(deleteRes.totalRowsAffected, 3);

  // 6. JOIN + 7. GROUP BY
  const joinGroupRes = await adapter.execute(`
    SELECT e.first_name, COUNT(o.order_id) AS order_count, SUM(o.amount) AS total_amount
    FROM employees e
    JOIN orders o ON e.emp_id = o.emp_id
    GROUP BY e.emp_id, e.first_name
    ORDER BY total_amount DESC;
  `);
  assert.equal(joinGroupRes.status, 'success');
  assert.equal(joinGroupRes.statements[0].rows.length, 5);

  // 8 & 9. Separate executions + TEMP TABLE in same session
  const tempRes1 = await adapter.execute(
    'CREATE TEMP TABLE top_orders AS SELECT order_id, amount FROM orders WHERE amount >= 2500;',
  );
  assert.equal(tempRes1.status, 'success');

  const tempRes2 = await adapter.execute('SELECT COUNT(*) FROM top_orders;');
  assert.equal(tempRes2.status, 'success');
  assert.ok(Number(tempRes2.statements[0].rows[0][0]) > 0);

  // 10. Simulate page refresh -> persistent table survives
  adapter.dispose();
  const afterRefresh = new SQLiteWasmAdapter({ storage }, formatSqliteError);
  await afterRefresh.init();
  const refreshCount = await afterRefresh.execute('SELECT COUNT(*) FROM orders;');
  assert.equal(refreshCount.status, 'success');
  assert.equal(refreshCount.statements[0].rows[0][0], 22);

  // 11. Invalid SQL -> readable error
  const badRes = await afterRefresh.execute('SELECT * FROM ordrs;');
  assert.equal(badRes.status, 'error');
  assert.equal(badRes.error?.category, 'Missing Table or View');
  assert.match(badRes.error?.hint ?? '', /orders/i);

  // 12. CSV export preserves NULLs & escaping
  const exportQuery = await afterRefresh.execute(
    'SELECT order_id, notes FROM orders WHERE order_id <= 3 ORDER BY order_id;',
  );
  const csv = serializeToCsv(
    exportQuery.statements[0].columns,
    exportQuery.statements[0].rows,
  );
  assert.equal(csv, 'order_id,notes\r\n1,\r\n2,Order note #2\r\n3,Order note #3');

  afterRefresh.dispose();
});
