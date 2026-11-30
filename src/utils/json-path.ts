import { JsonPathSegment, JsonValueType } from '../types';

/**
 * JSON paths are written into the SQL text as string literals: Oracle (and
 * SQL Server 2016) do not accept a bind variable there. These validators are
 * what keeps that injection-safe, the same role `toPaginationNumber` has for
 * LIMIT/OFFSET. The path formatters below validate before they format, so a
 * dialect cannot produce a path literal from unchecked input.
 */

// Plain identifier-style keys only. Nothing in this set needs quoting or
// escaping in any dialect's path syntax, and none of it can end a string literal.
const KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

function describeSegment(segment: unknown): string {
  if (typeof segment === 'string') {
    return JSON.stringify(segment.length > 32 ? `${segment.slice(0, 32)}...` : segment);
  }
  if (typeof segment === 'number') {
    return String(segment);
  }
  return typeof segment;
}

/**
 * Validates a JSON path and returns a copy of it.
 *
 * - The path must be a non-empty array.
 * - A string segment is an object key: letters, digits and underscores, not
 *   starting with a digit.
 * - A number segment is an array index: a non-negative safe integer.
 *
 * Anything else throws. Only the returned array may be written into SQL.
 */
export function validateJsonPath(path: unknown): JsonPathSegment[] {
  if (!Array.isArray(path) || path.length === 0) {
    throw new Error(
      'Invalid JSON path: expected a non-empty array of keys (strings) and array indexes (numbers).'
    );
  }
  return path.map((segment) => {
    if (typeof segment === 'string' && KEY_PATTERN.test(segment)) {
      return segment;
    }
    if (typeof segment === 'number' && Number.isSafeInteger(segment) && segment >= 0) {
      return segment;
    }
    throw new Error(
      `Invalid JSON path segment ${describeSegment(segment)}: a key may contain only letters, ` +
        'digits and underscores and must not start with a digit; an array index must be a ' +
        'non-negative integer.'
    );
  });
}

/** Validates the requested SQL type of an extracted value. `undefined` means `'text'`. */
export function validateJsonType(type: unknown): JsonValueType {
  if (type === undefined || type === 'text') {
    return 'text';
  }
  if (type === 'number') {
    return 'number';
  }
  throw new Error(`Invalid JSON value type: expected 'text' or 'number'.`);
}

/**
 * Checks the JSON column expression. It is raw SQL written by the developer and is
 * inserted verbatim, like a `columnMapper` value, so it must never hold client input.
 */
export function jsonColumn(column: unknown): string {
  if (typeof column !== 'string' || column.trim() === '') {
    throw new Error('Invalid JSON column: expected a non-empty SQL expression string.');
  }
  return column;
}

/** SQL/JSON path, e.g. `$.address.lines[0]` (MySQL, SQLite, SQL Server, Oracle). */
export function toDollarPath(path: JsonPathSegment[]): string {
  return (
    '$' +
    validateJsonPath(path)
      .map((segment) => (typeof segment === 'number' ? `[${segment}]` : `.${segment}`))
      .join('')
  );
}

/** PostgreSQL text-array path for `#>>`, e.g. `{address,lines,0}`. */
export function toPgPath(path: JsonPathSegment[]): string {
  return `{${validateJsonPath(path).join(',')}}`;
}

/** Snowflake `GET_PATH` path, e.g. `address.lines[0]`. */
export function toSnowflakePath(path: JsonPathSegment[]): string {
  return validateJsonPath(path)
    .map((segment, i) =>
      typeof segment === 'number' ? `[${segment}]` : i === 0 ? segment : `.${segment}`
    )
    .join('');
}
