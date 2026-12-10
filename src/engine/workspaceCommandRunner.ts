import type {
  DatabaseWorkspaceMeta,
  QueryExecutionResult,
  QueryStatementResult,
  SqlEngineAdapter,
  TableSummary,
} from './types';

export interface WorkspaceCommandCallbacks {
  getDatabases: () => DatabaseWorkspaceMeta[];
  getActiveDatabaseId: () => string;
  createDatabaseByName: (name: string, ifNotExists: boolean) => Promise<DatabaseWorkspaceMeta>;
  switchDatabaseByNameOrId: (nameOrId: string) => Promise<DatabaseWorkspaceMeta>;
  dropDatabaseByName: (name: string, ifExists: boolean) => Promise<void>;
}

/**
 * Splits a SQL script into top-level semicolon-delimited chunks while respecting
 * quotes, comments, and BEGIN...END blocks so workspace commands (CREATE DATABASE,
 * USE, DROP DATABASE, SHOW DATABASES, SHOW TABLES, DESCRIBE) can be interleaved
 * with standard SQLite statements in a single Run.
 */
export function splitTopLevelSqlChunks(sql: string): string[] {
  const chunks: string[] = [];
  let current = '';
  let inSingle = false;
  let inDouble = false;
  let inBacktick = false;
  let inLineComment = false;
  let inBlockComment = false;
  let beginDepth = 0;

  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    const next = sql[i + 1] ?? '';

    if (inLineComment) {
      current += ch;
      if (ch === '\n') inLineComment = false;
      continue;
    }

    if (inBlockComment) {
      current += ch;
      if (ch === '*' && next === '/') {
        current += '/';
        i++;
        inBlockComment = false;
      }
      continue;
    }

    if (!inSingle && !inDouble && !inBacktick) {
      if (ch === '-' && next === '-') {
        inLineComment = true;
        current += '--';
        i++;
        continue;
      }
      if (ch === '/' && next === '*') {
        inBlockComment = true;
        current += '/*';
        i++;
        continue;
      }
    }

    if (ch === "'" && !inDouble && !inBacktick) {
      if (inSingle && next === "'") {
        current += "''";
        i++;
        continue;
      }
      inSingle = !inSingle;
      current += ch;
      continue;
    }

    if (ch === '"' && !inSingle && !inBacktick) {
      inDouble = !inDouble;
      current += ch;
      continue;
    }

    if (ch === '`' && !inSingle && !inDouble) {
      inBacktick = !inBacktick;
      current += ch;
      continue;
    }

    if (!inSingle && !inDouble && !inBacktick) {
      // Track BEGIN ... END blocks for triggers
      const tail = sql.slice(i);
      if (/^BEGIN\b/i.test(tail) && (i === 0 || !/[a-zA-Z0-9_]/.test(sql[i - 1]))) {
        beginDepth++;
      } else if (
        beginDepth > 0 &&
        /^END\b/i.test(tail) &&
        (i === 0 || !/[a-zA-Z0-9_]/.test(sql[i - 1]))
      ) {
        beginDepth = Math.max(0, beginDepth - 1);
      }

      if (ch === ';' && beginDepth === 0) {
        if (current.trim().length > 0) {
          chunks.push(current.trim());
        }
        current = '';
        continue;
      }
    }

    current += ch;
  }

  if (current.trim().length > 0) {
    chunks.push(current.trim());
  }

  return chunks;
}

function stripLeadingComments(sql: string): string {
  let i = 0;
  while (i < sql.length) {
    while (i < sql.length && /\s/.test(sql[i])) i++;
    if (sql[i] === '-' && sql[i + 1] === '-') {
      i += 2;
      while (i < sql.length && sql[i] !== '\n') i++;
      continue;
    }
    if (sql[i] === '/' && sql[i + 1] === '*') {
      i += 2;
      while (i < sql.length && !(sql[i] === '*' && sql[i + 1] === '/')) i++;
      i += 2;
      continue;
    }
    break;
  }
  return sql.slice(i).trim();
}

function unquoteName(raw: string): string {
  return raw.trim().replace(/^[`"'[]|[`"'\]]$/g, '');
}

export async function runSqlWithWorkspaceCommands(
  sql: string,
  adapter: SqlEngineAdapter,
  callbacks: WorkspaceCommandCallbacks,
): Promise<QueryExecutionResult> {
  const chunks = splitTopLevelSqlChunks(sql);
  const startTime = performance.now();

  if (chunks.length === 0) {
    return adapter.execute(sql);
  }

  const allStatements: QueryStatementResult[] = [];
  let totalRowsReturned = 0;
  let totalRowsAffected = 0;
  let mutatedAnyDb = false;

  const sqliteBuffer: string[] = [];

  const flushSqliteBuffer = async (): Promise<QueryExecutionResult | null> => {
    if (sqliteBuffer.length === 0) return null;
    const combined = sqliteBuffer.join(';\n') + ';';
    sqliteBuffer.length = 0;
    const res = await adapter.execute(combined);
    allStatements.push(...res.statements);
    totalRowsReturned += res.totalRowsReturned;
    totalRowsAffected += res.totalRowsAffected;
    if (res.mutatedDatabase) mutatedAnyDb = true;
    return res;
  };

  for (const chunk of chunks) {
    const clean = stripLeadingComments(chunk);
    if (!clean) continue;

    // 1. CREATE DATABASE [IF NOT EXISTS] name
    const createDbMatch = /^CREATE\s+(?:DATABASE|SCHEMA)\s+(IF\s+NOT\s+EXISTS\s+)?([^\s;]+)\s*$/i.exec(clean);
    if (createDbMatch) {
      const flushed = await flushSqliteBuffer();
      if (flushed?.status === 'error') return flushed;

      try {
        const ifNotExists = Boolean(createDbMatch[1]);
        const dbName = unquoteName(createDbMatch[2]);
        await callbacks.createDatabaseByName(dbName, ifNotExists);
        allStatements.push({
          statement: clean,
          columns: [],
          rows: [],
          rowsAffected: 1,
          isResultSet: false,
        });
        totalRowsAffected += 1;
        mutatedAnyDb = true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return {
          status: 'error',
          statements: allStatements,
          durationMs: Number((performance.now() - startTime).toFixed(2)),
          totalRowsReturned,
          totalRowsAffected,
          mutatedDatabase: mutatedAnyDb,
          error: {
            category: 'Execution Error',
            message: msg,
            rawMessage: msg,
            query: clean,
            line: 1,
            column: 1,
            hint: 'Check existing databases in the Explorer or use CREATE DATABASE IF NOT EXISTS.',
          },
        };
      }
      continue;
    }

    // 2. USE name
    const useMatch = /^USE\s+([^\s;]+)\s*$/i.exec(clean);
    if (useMatch) {
      const flushed = await flushSqliteBuffer();
      if (flushed?.status === 'error') return flushed;

      try {
        const dbName = unquoteName(useMatch[1]);
        await callbacks.switchDatabaseByNameOrId(dbName);
        allStatements.push({
          statement: clean,
          columns: [],
          rows: [],
          rowsAffected: 0,
          isResultSet: false,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return {
          status: 'error',
          statements: allStatements,
          durationMs: Number((performance.now() - startTime).toFixed(2)),
          totalRowsReturned,
          totalRowsAffected,
          mutatedDatabase: mutatedAnyDb,
          error: {
            category: 'Execution Error',
            message: msg,
            rawMessage: msg,
            query: clean,
            line: 1,
            column: 1,
            hint: 'Verify the database name in the Explorer or create it with CREATE DATABASE.',
          },
        };
      }
      continue;
    }

    // 3. DROP DATABASE [IF EXISTS] name
    const dropDbMatch = /^DROP\s+(?:DATABASE|SCHEMA)\s+(IF\s+EXISTS\s+)?([^\s;]+)\s*$/i.exec(clean);
    if (dropDbMatch) {
      const flushed = await flushSqliteBuffer();
      if (flushed?.status === 'error') return flushed;

      try {
        const ifExists = Boolean(dropDbMatch[1]);
        const dbName = unquoteName(dropDbMatch[2]);
        await callbacks.dropDatabaseByName(dbName, ifExists);
        allStatements.push({
          statement: clean,
          columns: [],
          rows: [],
          rowsAffected: 1,
          isResultSet: false,
        });
        totalRowsAffected += 1;
        mutatedAnyDb = true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return {
          status: 'error',
          statements: allStatements,
          durationMs: Number((performance.now() - startTime).toFixed(2)),
          totalRowsReturned,
          totalRowsAffected,
          mutatedDatabase: mutatedAnyDb,
          error: {
            category: 'Execution Error',
            message: msg,
            rawMessage: msg,
            query: clean,
            line: 1,
            column: 1,
            hint: 'At least one database must remain active.',
          },
        };
      }
      continue;
    }

    // 4. SHOW DATABASES
    if (/^SHOW\s+(?:DATABASES|SCHEMAS)\s*$/i.test(clean)) {
      const flushed = await flushSqliteBuffer();
      if (flushed?.status === 'error') return flushed;

      const dbs = callbacks.getDatabases();
      const activeId = callbacks.getActiveDatabaseId();
      const rows = dbs.map((d) => [d.name, d.id === activeId ? 'active' : 'idle']);
      allStatements.push({
        statement: clean,
        columns: ['database_name', 'status'],
        rows,
        rowsAffected: 0,
        isResultSet: true,
      });
      totalRowsReturned += rows.length;
      continue;
    }

    // 5. SHOW TABLES
    if (/^SHOW\s+TABLES\s*$/i.test(clean)) {
      const flushed = await flushSqliteBuffer();
      if (flushed?.status === 'error') return flushed;

      const tables: TableSummary[] = await adapter.listTables();
      const rows = tables.map((t) => [t.name, t.type, t.schema, t.rowCount]);
      allStatements.push({
        statement: clean,
        columns: ['table_name', 'type', 'schema', 'row_count'],
        rows,
        rowsAffected: 0,
        isResultSet: true,
      });
      totalRowsReturned += rows.length;
      continue;
    }

    // 6. DESCRIBE table / DESC table
    const describeMatch = /^(?:DESCRIBE|DESC)\s+([^\s;]+)\s*$/i.exec(clean);
    if (describeMatch) {
      const flushed = await flushSqliteBuffer();
      if (flushed?.status === 'error') return flushed;

      const tableName = unquoteName(describeMatch[1]);
      const cols = await adapter.describeTable(tableName, 'main');
      if (cols.length === 0) {
        return {
          status: 'error',
          statements: allStatements,
          durationMs: Number((performance.now() - startTime).toFixed(2)),
          totalRowsReturned,
          totalRowsAffected,
          mutatedDatabase: mutatedAnyDb,
          error: {
            category: 'Missing Table or View',
            message: `Table "${tableName}" does not exist.`,
            rawMessage: `no such table: ${tableName}`,
            query: clean,
            line: 1,
            column: 1,
            hint: 'Check the table name in the Explorer.',
          },
        };
      }
      const rows = cols.map((c) => [
        c.name,
        c.type,
        c.notnull ? 'NO' : 'YES',
        c.primaryKey ? 'PRI' : '',
        c.defaultValue,
      ]);
      allStatements.push({
        statement: clean,
        columns: ['Field', 'Type', 'Null', 'Key', 'Default'],
        rows,
        rowsAffected: 0,
        isResultSet: true,
      });
      totalRowsReturned += rows.length;
      continue;
    }

    // Otherwise queue for genuine SQLite execution
    sqliteBuffer.push(chunk);
  }

  const finalFlush = await flushSqliteBuffer();
  if (finalFlush?.status === 'error') {
    return {
      ...finalFlush,
      statements: allStatements,
      totalRowsReturned,
      totalRowsAffected,
      mutatedDatabase: mutatedAnyDb,
      durationMs: Number((performance.now() - startTime).toFixed(2)),
    };
  }

  return {
    status: 'success',
    statements: allStatements,
    durationMs: Number((performance.now() - startTime).toFixed(2)),
    totalRowsReturned,
    totalRowsAffected,
    mutatedDatabase: mutatedAnyDb,
  };
}
