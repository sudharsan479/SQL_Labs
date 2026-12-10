import test from 'node:test';
import assert from 'node:assert/strict';
import { SQLiteWasmAdapter } from '../src/engine/sqliteWasmAdapter.ts';
import { formatSqliteError } from '../src/engine/sqlErrorParser.ts';
import { MemoryStorageProvider } from '../src/persistence/indexedDbStorage.ts';
import { serializeToCsv } from '../src/utils/csvExport.ts';

test('Step 2: SQL error diagnostics locate line/column accurately and CSV export escapes values cleanly', async () => {
  const storage = new MemoryStorageProvider();
  const adapter = new SQLiteWasmAdapter({ storage }, formatSqliteError);
  await adapter.init();

  // 1. Misspelled table name
  const typoRes = await adapter.execute('SELECT * FROM employes;');
  assert.equal(typoRes.status, 'error');
  assert.equal(typoRes.error?.category, 'Missing Table or View');
  assert.equal(typoRes.error?.line, 1);
  assert.equal(typoRes.error?.column, 15);
  assert.match(typoRes.error?.hint ?? '', /employees/i);

  // 2. Multi-line syntax error on statement 2
  const multiLineRes = await adapter.execute(
    'SELECT COUNT(*) FROM departments;\n\nSELECT FROM employees;',
  );
  assert.equal(multiLineRes.status, 'error');
  assert.equal(multiLineRes.error?.category, 'Syntax Error');
  assert.equal(multiLineRes.error?.line, 3);

  // 3. Missing column
  const missingColRes = await adapter.execute('SELECT unknown_col FROM employees;');
  assert.equal(missingColRes.status, 'error');
  assert.equal(missingColRes.error?.category, 'Missing Column');
  assert.equal(missingColRes.error?.line, 1);
  assert.equal(missingColRes.error?.column, 8);

  // 4. Constraint violation
  const fkRes = await adapter.execute(
    "INSERT INTO employees (emp_id, first_name, last_name, email, role, dept_id, salary, hire_date, manager_id) VALUES (999, 'Test', 'User', 'test@querylab.dev', 'Engineer', 999, 100000, '2026-01-01', NULL);",
  );
  assert.equal(fkRes.status, 'error');
  assert.equal(fkRes.error?.category, 'Constraint Violation');

  // 5. CSV Serialization with quotes, commas, and NULL
  const csv = serializeToCsv(
    ['emp_id', 'name', 'notes', 'manager_id'],
    [
      [101, 'Patel, Aarav', 'Quoted "VP"', null],
      [102, 'Chen, Sophia', 'Line1\nLine2', 101],
    ],
  );
  assert.equal(
    csv,
    'emp_id,name,notes,manager_id\r\n101,"Patel, Aarav","Quoted ""VP""",\r\n102,"Chen, Sophia","Line1\nLine2",101',
  );

  adapter.dispose();
});
