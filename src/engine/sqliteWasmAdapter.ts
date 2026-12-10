import initSqlJs, { type Database, type SqlJsStatic } from 'sql.js';
import { STARTER_SCHEMA_AND_SEED_SQL } from './starterDataset';
import type {
  ColumnInfo,
  ForeignKeyInfo,
  QueryExecutionResult,
  QueryStatementResult,
  SqlCellValue,
  SqlDiagnosticError,
  SqlEngineAdapter,
  StorageProvider,
  TableSummary,
} from './types';

export interface SQLiteAdapterOptions {
  storage: StorageProvider;
  databaseKey?: string;
  locateFile?: (file: string) => string;
}

const DEFAULT_DB_KEY = 'default-sqlite-workspace';

const MUTATION_VERB_REGEX =
  /^\s*(INSERT|UPDATE|DELETE|REPLACE|CREATE|ALTER|DROP|VACUUM|REINDEX|ATTACH|DETACH)\b/i;

const TEMP_CREATE_REGEX = /^\s*CREATE\s+(?:TEMP|TEMPORARY)\b/i;

function stripLeadingSqlComments(sql: string): string {
  let i = 0;
  const len = sql.length;

  while (i < len) {
    // Skip whitespace
    while (i < len && /\s/.test(sql[i])) i++;

    // Line comment --
    if (sql[i] === '-' && sql[i + 1] === '-') {
      i += 2;
      while (i < len && sql[i] !== '\n') i++;
      continue;
    }

    // Block comment /* ... */
    if (sql[i] === '/' && sql[i + 1] === '*') {
      i += 2;
      while (i < len && !(sql[i] === '*' && sql[i + 1] === '/')) i++;
      i += 2;
      continue;
    }

    break;
  }

  return sql.slice(i);
}

function escapeIdentifier(identifier: string): string {
  return `"${identifier.replace(/"/g, '""')}"`;
}

function computeLineNumber(fullSql: string, remainingSql: string): number {
  const leadingWs = remainingSql.length - remainingSql.trimStart().length;
  const consumedLength = Math.max(0, fullSql.length - remainingSql.length + leadingWs);
  const prefix = fullSql.slice(0, consumedLength);
  return prefix.split('\n').length;
}

export class SQLiteWasmAdapter implements SqlEngineAdapter {
  readonly dialect = 'sqlite' as const;
  readonly engineLabel = 'SQLite 3 WASM';

  private readonly storage: StorageProvider;
  private databaseKey: string;
  private readonly locateFile?: (file: string) => string;

  private sqlJs: SqlJsStatic | null = null;
  private db: Database | null = null;
  private errorFormatter?: (
    rawMessage: string,
    statementText: string,
    statementStartLine: number,
    knownTables: string[],
  ) => SqlDiagnosticError;

  constructor(
    options: SQLiteAdapterOptions,
    errorFormatter?: (
      rawMessage: string,
      statementText: string,
      statementStartLine: number,
      knownTables: string[],
    ) => SqlDiagnosticError,
  ) {
    this.storage = options.storage;
    this.databaseKey = options.databaseKey ?? DEFAULT_DB_KEY;
    this.locateFile = options.locateFile;
    this.errorFormatter = errorFormatter;
  }

  private ensureDb(): Database {
    if (!this.db) {
      throw new Error('SQLite engine has not been initialized yet.');
    }
    return this.db;
  }

  private async ensureSqlJs(): Promise<SqlJsStatic> {
    if (this.sqlJs) {
      return this.sqlJs;
    }

    const hasWasm =
      typeof WebAssembly === 'object' && typeof WebAssembly.instantiate === 'function';

    if (hasWasm) {
      try {
        this.sqlJs = await initSqlJs(
          this.locateFile ? { locateFile: this.locateFile } : undefined,
        );
        return this.sqlJs;
      } catch (wasmErr) {
        console.warn(
          'WebAssembly SQLite initialization failed, falling back to pure-JS SQLite:',
          wasmErr,
        );
      }
    }

    const asmModule = await import('sql.js/dist/sql-asm.js');
    const initAsm =
      typeof asmModule.default === 'function'
        ? asmModule.default
        : (asmModule as unknown as typeof initSqlJs);
    this.sqlJs = await initAsm();
    return this.sqlJs;
  }

  async init(options?: { seedStarter?: boolean }): Promise<void> {
    if (this.db) {
      return;
    }
    await this.openDatabase(this.databaseKey, options?.seedStarter ?? true);
  }

  async switchDatabase(
    databaseKey: string,
    options?: { seedStarter?: boolean },
  ): Promise<void> {
    if (this.db) {
      await this.persistDatabase();
      this.db.close();
      this.db = null;
    }
    this.databaseKey = databaseKey;
    await this.openDatabase(databaseKey, options?.seedStarter ?? false);
  }

  private async openDatabase(key: string, seedStarter: boolean): Promise<void> {
    const SQL = await this.ensureSqlJs();
    const savedBinary = await this.storage.loadDatabaseBinary(key);
    if (savedBinary && savedBinary.byteLength > 0) {
      this.db = new SQL.Database(savedBinary);
      this.db.run('PRAGMA foreign_keys = ON;');
    } else {
      this.db = new SQL.Database();
      this.db.run('PRAGMA foreign_keys = ON;');
      if (seedStarter) {
        this.db.exec(STARTER_SCHEMA_AND_SEED_SQL);
      }
      await this.persistDatabase();
    }
  }

  private async persistDatabase(): Promise<void> {
    if (!this.db) return;
    const binary = this.db.export();
    await this.storage.saveDatabaseBinary(this.databaseKey, binary);
  }

  async execute(sql: string): Promise<QueryExecutionResult> {
    const db = this.ensureDb();
    const strippedInput = stripLeadingSqlComments(sql).trim();

    if (!strippedInput) {
      return {
        status: 'error',
        statements: [],
        durationMs: 0,
        totalRowsReturned: 0,
        totalRowsAffected: 0,
        mutatedDatabase: false,
        error: {
          category: 'Syntax Error',
          message: 'No executable SQL statement found.',
          rawMessage: 'Empty SQL input',
          query: sql,
          line: 1,
          column: 1,
          hint: 'Write a SQL statement such as SELECT * FROM employees; and click Run.',
        },
      };
    }

    const startTime = performance.now();
    const results: QueryStatementResult[] = [];
    let totalRowsReturned = 0;
    let totalRowsAffected = 0;
    let mutatedPersistentDb = false;

    const iterator = db.iterateStatements(sql);
    let previousRemaining = sql;

    while (true) {
      let stepResult: IteratorResult<ReturnType<Database['prepare']>>;
      try {
        stepResult = iterator.next();
      } catch (err) {
        const rawMessage = err instanceof Error ? err.message : String(err);
        const durationMs = Number((performance.now() - startTime).toFixed(2));
        const failingChunk = previousRemaining.trim();
        const startLine = computeLineNumber(sql, previousRemaining);
        const knownTables = await this.getKnownTableNames();

        const diagnosticError: SqlDiagnosticError = this.errorFormatter
          ? this.errorFormatter(rawMessage, failingChunk, startLine, knownTables)
          : {
              category: 'Execution Error',
              message: rawMessage,
              rawMessage,
              query: failingChunk,
              line: startLine,
              column: 1,
              hint: 'Check your SQL syntax, table names, and column names.',
            };

        if (mutatedPersistentDb) {
          await this.persistDatabase();
        }

        return {
          status: 'error',
          statements: results,
          durationMs,
          totalRowsReturned,
          totalRowsAffected,
          mutatedDatabase: mutatedPersistentDb,
          error: diagnosticError,
        };
      }

      if (stepResult.done) {
        break;
      }

      const stmt = stepResult.value;
      const statementText = stmt.getSQL().trim();
      const startLine = computeLineNumber(sql, previousRemaining);
      previousRemaining = iterator.getRemainingSQL();

      try {
        const columns = stmt.getColumnNames();
        const rows: SqlCellValue[][] = [];

        while (stmt.step()) {
          rows.push(stmt.get() as SqlCellValue[]);
        }

        const isResultSet = columns.length > 0;
        const rowsAffected = isResultSet ? 0 : db.getRowsModified();

        results.push({
          statement: statementText,
          columns,
          rows,
          rowsAffected,
          isResultSet,
        });

        totalRowsReturned += rows.length;
        totalRowsAffected += rowsAffected;

        const cleanHead = stripLeadingSqlComments(statementText);
        if (MUTATION_VERB_REGEX.test(cleanHead) && !TEMP_CREATE_REGEX.test(cleanHead)) {
          mutatedPersistentDb = true;
        }
      } catch (err) {
        const rawMessage = err instanceof Error ? err.message : String(err);
        const durationMs = Number((performance.now() - startTime).toFixed(2));
        const knownTables = await this.getKnownTableNames();

        const diagnosticError: SqlDiagnosticError = this.errorFormatter
          ? this.errorFormatter(rawMessage, statementText, startLine, knownTables)
          : {
              category: 'Execution Error',
              message: rawMessage,
              rawMessage,
              query: statementText,
              line: startLine,
              column: 1,
              hint: 'Check your SQL syntax, table names, and column names.',
            };

        if (mutatedPersistentDb) {
          await this.persistDatabase();
        }

        return {
          status: 'error',
          statements: results,
          durationMs,
          totalRowsReturned,
          totalRowsAffected,
          mutatedDatabase: mutatedPersistentDb,
          error: diagnosticError,
        };
      } finally {
        stmt.free();
      }
    }

    if (mutatedPersistentDb) {
      await this.persistDatabase();
    }

    const durationMs = Number((performance.now() - startTime).toFixed(2));
    return {
      status: 'success',
      statements: results,
      durationMs,
      totalRowsReturned,
      totalRowsAffected,
      mutatedDatabase: mutatedPersistentDb,
    };
  }

  private async getKnownTableNames(): Promise<string[]> {
    try {
      const tables = await this.listTables();
      return tables.map((t) => t.name);
    } catch {
      return [];
    }
  }

  async listTables(): Promise<TableSummary[]> {
    const db = this.ensureDb();
    const summaries: TableSummary[] = [];

    const mainRows = db.exec(
      `SELECT name, type FROM sqlite_master
       WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite_%'
       ORDER BY CASE type WHEN 'table' THEN 0 ELSE 1 END, name ASC;`,
    );

    if (mainRows.length > 0) {
      for (const row of mainRows[0].values) {
        const name = String(row[0]);
        const rawType = String(row[1]) === 'view' ? 'view' : 'table';
        const columns = await this.describeTable(name, 'main');
        const rowCount = this.countTableRows(name, 'main');
        summaries.push({
          name,
          type: rawType,
          schema: 'main',
          rowCount,
          columns,
        });
      }
    }

    const tempRows = db.exec(
      `SELECT name FROM sqlite_temp_master
       WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite_%'
       ORDER BY name ASC;`,
    );

    if (tempRows.length > 0) {
      for (const row of tempRows[0].values) {
        const name = String(row[0]);
        const columns = await this.describeTable(name, 'temp');
        const rowCount = this.countTableRows(name, 'temp');
        summaries.push({
          name,
          type: 'temp',
          schema: 'temp',
          rowCount,
          columns,
        });
      }
    }

    return summaries;
  }

  private countTableRows(tableName: string, schema: 'main' | 'temp'): number {
    const db = this.ensureDb();
    try {
      const qualified = `${escapeIdentifier(schema)}.${escapeIdentifier(tableName)}`;
      const res = db.exec(`SELECT COUNT(*) FROM ${qualified};`);
      if (res.length > 0 && res[0].values.length > 0) {
        return Number(res[0].values[0][0] ?? 0);
      }
    } catch {
      return 0;
    }
    return 0;
  }

  async describeTable(tableName: string, schema: 'main' | 'temp' = 'main'): Promise<ColumnInfo[]> {
    const db = this.ensureDb();
    const fkMap = new Map<string, ForeignKeyInfo>();

    try {
      const fkRes = db.exec(
        `PRAGMA ${escapeIdentifier(schema)}.foreign_key_list(${escapeIdentifier(tableName)});`,
      );
      if (fkRes.length > 0) {
        for (const row of fkRes[0].values) {
          const fromCol = String(row[3]);
          fkMap.set(fromCol, {
            column: fromCol,
            targetTable: String(row[2]),
            targetColumn: String(row[4]),
          });
        }
      }
    } catch {
      // Views or temp tables may not expose foreign keys
    }

    const infoRes = db.exec(
      `PRAGMA ${escapeIdentifier(schema)}.table_info(${escapeIdentifier(tableName)});`,
    );

    if (infoRes.length === 0) {
      return [];
    }

    return infoRes[0].values.map((row) => {
      const colName = String(row[1]);
      return {
        cid: Number(row[0]),
        name: colName,
        type: String(row[2] || 'ANY').toUpperCase(),
        notnull: Number(row[3]) === 1,
        defaultValue: row[4] === null ? null : String(row[4]),
        primaryKey: Number(row[5]) > 0,
        foreignKey: fkMap.get(colName),
      };
    });
  }

  async getTablePreview(
    tableName: string,
    schema: 'main' | 'temp' = 'main',
    limit = 100,
  ): Promise<QueryExecutionResult> {
    const qualified = `${escapeIdentifier(schema)}.${escapeIdentifier(tableName)}`;
    return this.execute(`SELECT * FROM ${qualified} LIMIT ${Math.max(1, Math.floor(limit))};`);
  }

  async dropTable(
    tableName: string,
    schema: 'main' | 'temp' = 'main',
  ): Promise<QueryExecutionResult> {
    const qualified = `${escapeIdentifier(schema)}.${escapeIdentifier(tableName)}`;
    return this.execute(`DROP TABLE IF EXISTS ${qualified};`);
  }

  async exportBinary(): Promise<Uint8Array> {
    const db = this.ensureDb();
    return db.export();
  }

  async importBinary(binary: Uint8Array): Promise<void> {
    const SQL = await this.ensureSqlJs();
    if (this.db) {
      this.db.close();
    }
    this.db = new SQL.Database(binary);
    this.db.run('PRAGMA foreign_keys = ON;');
    await this.persistDatabase();
  }

  async resetWorkspace(options?: { seedStarter?: boolean }): Promise<void> {
    const SQL = await this.ensureSqlJs();
    if (this.db) {
      this.db.close();
    }
    await this.storage.deleteDatabaseBinary(this.databaseKey);
    this.db = new SQL.Database();
    this.db.run('PRAGMA foreign_keys = ON;');
    if (options?.seedStarter ?? true) {
      this.db.exec(STARTER_SCHEMA_AND_SEED_SQL);
    }
    await this.persistDatabase();
  }

  dispose(): void {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
  }
}
