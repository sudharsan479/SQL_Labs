import test from 'node:test';
import assert from 'node:assert/strict';
import { SQLiteWasmAdapter } from '../src/engine/sqliteWasmAdapter.ts';
import { formatSqliteError } from '../src/engine/sqlErrorParser.ts';
import type { DatabaseWorkspaceMeta } from '../src/engine/types.ts';
import { runSqlWithWorkspaceCommands } from '../src/engine/workspaceCommandRunner.ts';
import { MemoryStorageProvider } from '../src/persistence/indexedDbStorage.ts';

test('SQL workspace commands (CREATE DATABASE, USE, SHOW, DESCRIBE, DROP DATABASE) work seamlessly with SQLite queries', async () => {
  const storage = new MemoryStorageProvider();
  const adapter = new SQLiteWasmAdapter({ storage }, formatSqliteError);
  await adapter.init({ seedStarter: true });

  let databases: DatabaseWorkspaceMeta[] = [
    {
      id: 'default-sqlite-workspace',
      name: 'main_db',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    },
  ];
  let activeDbId = 'default-sqlite-workspace';

  const callbacks = {
    getDatabases: () => databases,
    getActiveDatabaseId: () => activeDbId,
    createDatabaseByName: async (name: string, ifNotExists: boolean) => {
      const existing = databases.find((d) => d.name.toLowerCase() === name.toLowerCase());
      if (existing) {
        if (ifNotExists) return existing;
        throw new Error(`Database "${name}" already exists.`);
      }
      const created: DatabaseWorkspaceMeta = {
        id: `db-${name.toLowerCase()}`,
        name,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      databases = [...databases, created];
      return created;
    },
    switchDatabaseByNameOrId: async (nameOrId: string) => {
      const target = databases.find(
        (d) => d.name.toLowerCase() === nameOrId.toLowerCase() || d.id === nameOrId,
      );
      if (!target) throw new Error(`Database "${nameOrId}" does not exist.`);
      await adapter.switchDatabase(target.id, { seedStarter: false });
      activeDbId = target.id;
      return target;
    },
    dropDatabaseByName: async (name: string, ifExists: boolean) => {
      const target = databases.find(
        (d) => d.name.toLowerCase() === name.toLowerCase() || d.id === name,
      );
      if (!target) {
        if (ifExists) return;
        throw new Error(`Database "${name}" does not exist.`);
      }
      if (databases.length <= 1) {
        throw new Error('Cannot drop the only remaining database.');
      }
      databases = databases.filter((d) => d.id !== target.id);
      await storage.deleteDatabaseBinary(target.id);
      if (activeDbId === target.id) {
        await adapter.switchDatabase(databases[0].id, { seedStarter: false });
        activeDbId = databases[0].id;
      }
    },
  };

  // Single multi-statement script creating DB, switching into it, creating table, inserting, and selecting
  const scriptRes = await runSqlWithWorkspaceCommands(
    `
    CREATE DATABASE shop;
    USE shop;
    CREATE TABLE items (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
    INSERT INTO items VALUES (1, 'Pen'), (2, 'Notebook');
    SELECT * FROM items ORDER BY id;
    `,
    adapter,
    callbacks,
  );

  assert.equal(scriptRes.status, 'success');
  assert.equal(activeDbId, 'db-shop');
  assert.equal(databases.length, 2);
  const selectStmt = scriptRes.statements.find((s) => s.isResultSet);
  assert.ok(selectStmt);
  assert.deepEqual(selectStmt.columns, ['id', 'name']);
  assert.deepEqual(selectStmt.rows, [
    [1, 'Pen'],
    [2, 'Notebook'],
  ]);

  // Verify SHOW DATABASES, SHOW TABLES, DESCRIBE items
  const inspectRes = await runSqlWithWorkspaceCommands(
    `
    SHOW DATABASES;
    SHOW TABLES;
    DESCRIBE items;
    `,
    adapter,
    callbacks,
  );

  assert.equal(inspectRes.status, 'success');
  assert.equal(inspectRes.statements.length, 3);
  assert.deepEqual(inspectRes.statements[0].rows, [
    ['main_db', 'idle'],
    ['shop', 'active'],
  ]);
  assert.deepEqual(inspectRes.statements[1].rows, [['items', 'table', 'main', 2]]);
  assert.deepEqual(
    inspectRes.statements[2].rows.map((r) => [r[0], r[1], r[3]]),
    [
      ['id', 'INTEGER', 'PRI'],
      ['name', 'TEXT', ''],
    ],
  );

  // Drop shop database and confirm fallback back to main_db
  const dropRes = await runSqlWithWorkspaceCommands(`DROP DATABASE shop;`, adapter, callbacks);
  assert.equal(dropRes.status, 'success');
  assert.equal(databases.length, 1);
  assert.equal(activeDbId, 'default-sqlite-workspace');

  const mainTables = await adapter.listTables();
  assert.ok(mainTables.some((t) => t.name === 'employees'));
  assert.ok(!mainTables.some((t) => t.name === 'items'));

  adapter.dispose();
});
