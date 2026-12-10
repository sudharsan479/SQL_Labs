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

export interface SqlStatementSpan {
  sql: string;
  startOffset: number;
  endOffset: number;
}

/**
 * Splits a SQL script into top-level semicolon-delimited statement spans while
 * respecting quotes, comments, and BEGIN...END blocks.
 */
export function splitSqlStatementSpans(sql: string): SqlStatementSpan[] {
  const spans: SqlStatementSpan[] = [];
  let chunkStart = 0;
  let inSingle = false;
  let inDouble = false;
  let inBacktick = false;
  let inLineComment = false;
  let inBlockComment = false;
  let beginDepth = 0;

  const pushChunk = (rawEnd: number, endWithSemicolon: number) => {
    const raw = sql.slice(chunkStart, rawEnd);
    const trimmed = raw.trim();
    if (trimmed.length === 0) return;
    if (stripLeadingComments(trimmed).length === 0) return;

    const leadWs = raw.length - raw.trimStart().length;
    const trailWs = raw.length - raw.trimEnd().length;
    spans.push({
      sql: trimmed,
      startOffset: chunkStart + leadWs,
      endOffset: Math.max(endWithSemicolon, rawEnd - trailWs),
    });
  };

  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    const next = sql[i + 1] ?? '';

    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      continue;
    }

    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        i++;
        inBlockComment = false;
      }
      continue;
    }

    if (!inSingle && !inDouble && !inBacktick) {
      if (ch === '-' && next === '-') {
        inLineComment = true;
        i++;
        continue;
      }
      if (ch === '/' && next === '*') {
        inBlockComment = true;
        i++;
        continue;
      }
    }

    if (ch === "'" && !inDouble && !inBacktick) {
      if (inSingle && next === "'") {
        i++;
        continue;
      }
      inSingle = !inSingle;
      continue;
    }

    if (ch === '"' && !inSingle && !inBacktick) {
      inDouble = !inDouble;
      continue;
    }

    if (ch === '`' && !inSingle && !inDouble) {
      inBacktick = !inBacktick;
      continue;
    }

    if (!inSingle && !inDouble && !inBacktick) {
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
        pushChunk(i, i + 1);
        chunkStart = i + 1;
      }
    }
  }

  pushChunk(sql.length, sql.length);
  return spans;
}

/**
 * Returns the single SQL statement at or nearest to the given cursor offset.
 */
export function findSqlStatementAtOffset(
  sql: string,
  offset: number,
): { span: SqlStatementSpan; index: number; total: number } | null {
  const spans = splitSqlStatementSpans(sql);
  if (spans.length === 0) return null;
  if (spans.length === 1) return { span: spans[0], index: 0, total: 1 };

  for (let i = 0; i < spans.length; i++) {
    if (offset >= spans[i].startOffset && offset <= spans[i].endOffset) {
      return { span: spans[i], index: i, total: spans.length };
    }
  }

  // If cursor is on whitespace between statements, pick the next statement;
  // if past the final statement, pick the final statement.
  for (let i = 0; i < spans.length; i++) {
    if (offset < spans[i].startOffset) {
      return { span: spans[i], index: i, total: spans.length };
    }
  }

  const lastIdx = spans.length - 1;
  return { span: spans[lastIdx], index: lastIdx, total: spans.length };
}

export function splitTopLevelSqlChunks(sql: string): string[] {
  return splitSqlStatementSpans(sql).map((s) => s.sql);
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
