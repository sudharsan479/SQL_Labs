/// <reference types="vite/client" />

declare module 'sql.js/dist/sql-asm.js' {
  import type { Config, SqlJsStatic } from 'sql.js';
  const initSqlJsAsm: (config?: Config) => Promise<SqlJsStatic>;
  export default initSqlJsAsm;
}
