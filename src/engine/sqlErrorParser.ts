import type { SqlDiagnosticError, SqlErrorCategory } from './types';

function levenshtein(a: string, b: string): number {
  const s1 = a.toLowerCase();
  const s2 = b.toLowerCase();
  const matrix: number[][] = Array.from({ length: s1.length + 1 }, () =>
    Array<number>(s2.length + 1).fill(0),
  );

  for (let i = 0; i <= s1.length; i++) matrix[i][0] = i;
  for (let j = 0; j <= s2.length; j++) matrix[0][j] = j;

  for (let i = 1; i <= s1.length; i++) {
    for (let j = 1; j <= s2.length; j++) {
      const cost = s1[i - 1] === s2[j - 1] ? 0 : 1;
      matrix[i][j] = Math.min(
        matrix[i - 1][j] + 1,
        matrix[i][j - 1] + 1,
        matrix[i - 1][j - 1] + cost,
      );
    }
  }
  return matrix[s1.length][s2.length];
}

function findClosestTableMatch(target: string, knownTables: string[]): string | null {
  let bestMatch: string | null = null;
  let bestDistance = Infinity;

  for (const candidate of knownTables) {
    const dist = levenshtein(target, candidate);
    const maxAllowed = Math.max(2, Math.floor(candidate.length * 0.4));
    if (dist <= maxAllowed && dist < bestDistance) {
      bestDistance = dist;
      bestMatch = candidate;
    }
  }
  return bestMatch;
}

function findTokenLocation(
  statement: string,
  token: string,
  statementStartLine: number,
): { line: number; column: number } {
  if (!token) {
    return { line: statementStartLine, column: 1 };
  }

  const escapedToken = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`\\b${escapedToken}\\b`, 'i');
  const match = regex.exec(statement);
  const index = match ? match.index : statement.toLowerCase().indexOf(token.toLowerCase());

  if (index === -1) {
    return { line: statementStartLine, column: 1 };
  }

  const before = statement.slice(0, index);
  const lines = before.split('\n');
  const lineOffset = lines.length - 1;
  const column = lines[lines.length - 1].length + 1;

  return {
    line: statementStartLine + lineOffset,
    column,
  };
}

function getEndLocation(
  statement: string,
  statementStartLine: number,
): { line: number; column: number } {
  const lines = statement.split('\n');
  return {
    line: statementStartLine + lines.length - 1,
    column: Math.max(1, lines[lines.length - 1].length),
  };
}

export function formatSqliteError(
  rawMessage: string,
  statementText: string,
  statementStartLine: number,
  knownTables: string[],
): SqlDiagnosticError {
  const missingTableMatch = /no such table:\s*([^\s;]+)/i.exec(rawMessage);
  if (missingTableMatch) {
    const missingName = missingTableMatch[1].replace(/^["'`]|["'`]$/g, '');
    const tableOnly = missingName.includes('.') ? missingName.split('.').pop()! : missingName;
    const loc = findTokenLocation(statementText, tableOnly, statementStartLine);
    const closest = findClosestTableMatch(tableOnly, knownTables);

    return {
      category: 'Missing Table or View',
      message: `Table or view "${missingName}" does not exist.`,
      rawMessage,
      query: statementText,
      line: loc.line,
      column: loc.column,
      hint: closest
        ? `The table name may be misspelled. Check your schema explorer (similar table: "${closest}").`
        : 'Verify the table name in the Schema Explorer or create the table before querying it.',
    };
  }

  const tableExistsMatch = /table\s+([^\s;]+)\s+already exists/i.exec(rawMessage);
  if (tableExistsMatch) {
    const existingName = tableExistsMatch[1].replace(/^["'`]|["'`]$/g, '');
    const loc = findTokenLocation(statementText, existingName, statementStartLine);

    return {
      category: 'Execution Error',
      message: `Table "${existingName}" already exists.`,
      rawMessage,
      query: statementText,
      line: loc.line,
      column: loc.column,
      hint: 'Click Run Statement (Ctrl/Cmd+Enter) to run only the query at your cursor, or use CREATE TABLE IF NOT EXISTS.',
    };
  }

  const missingColumnMatch = /no such column:\s*([^\s;]+)/i.exec(rawMessage);
  if (missingColumnMatch) {
    const missingCol = missingColumnMatch[1].replace(/^["'`]|["'`]$/g, '');
    const colOnly = missingCol.includes('.') ? missingCol.split('.').pop()! : missingCol;
    const loc = findTokenLocation(statementText, colOnly, statementStartLine);

    return {
      category: 'Missing Column',
      message: `Column "${missingCol}" could not be found.`,
      rawMessage,
      query: statementText,
      line: loc.line,
      column: loc.column,
      hint: 'Check column spelling in the Schema Explorer, or make sure string literals use single quotes (\'text\') rather than double quotes.',
    };
  }

  const syntaxNearMatch = /near\s+"([^"]+)":\s*syntax error/i.exec(rawMessage);
  if (syntaxNearMatch) {
    const token = syntaxNearMatch[1];
    const loc = findTokenLocation(statementText, token, statementStartLine);
    const isAutoIncrement = token.toUpperCase() === 'AUTO_INCREMENT';

    return {
      category: 'Syntax Error',
      message: `Syntax error near "${token}".`,
      rawMessage,
      query: statementText,
      line: loc.line,
      column: loc.column,
      hint: isAutoIncrement
        ? 'SQLite uses INTEGER PRIMARY KEY AUTOINCREMENT instead of AUTO_INCREMENT.'
        : `Review SQL keywords, missing commas, or unclosed quotes/parentheses around "${token}".`,
    };
  }

  if (/incomplete input/i.test(rawMessage)) {
    const loc = getEndLocation(statementText, statementStartLine);
    return {
      category: 'Syntax Error',
      message: 'SQL statement appears incomplete.',
      rawMessage,
      query: statementText,
      line: loc.line,
      column: loc.column,
      hint: 'Check for an unclosed string quote, parenthesis, or unfinished clause at the end of your query.',
    };
  }

  if (/constraint failed/i.test(rawMessage)) {
    const category: SqlErrorCategory = 'Constraint Violation';
    return {
      category,
      message: rawMessage,
      rawMessage,
      query: statementText,
      line: statementStartLine,
      column: 1,
      hint: 'A table rule (PRIMARY KEY, UNIQUE, NOT NULL, CHECK, or FOREIGN KEY) prevented this change.',
    };
  }

  if (/no such function|wrong number of arguments|datatype mismatch/i.test(rawMessage)) {
    const category: SqlErrorCategory = 'Type or Function Error';
    return {
      category,
      message: rawMessage,
      rawMessage,
      query: statementText,
      line: statementStartLine,
      column: 1,
      hint: 'Verify the SQLite function name, argument count, and column value types.',
    };
  }

  return {
    category: 'Execution Error',
    message: rawMessage,
    rawMessage,
    query: statementText,
    line: statementStartLine,
    column: 1,
    hint: 'Review the query syntax and database state, then run again.',
  };
}
