import { DialectName, JsonPathSegment, JsonValueType } from '../types';
import { BaseDialect } from './base.dialect';
import { jsonColumn, toPgPath, validateJsonType } from '../utils/json-path';

/**
 * CockroachDB dialect
 *
 * CockroachDB is PostgreSQL-compatible and uses the same SQL syntax:
 * - Placeholders: $1, $2 (positional parameters)
 * - Identifier quoting: "double quotes"
 * - Pagination: LIMIT/OFFSET
 * - Case-insensitive LIKE: Uses LOWER(column) function
 *
 * This dialect is identical to PostgresDialect but provided as a separate
 * named dialect for clarity and potential future CockroachDB-specific optimizations.
 */
export class CockroachDialect extends BaseDialect {
  name: DialectName = 'cockroach';

  placeholder(position: number): string {
    return `$${position}`;
  }

  quoteIdentifier(identifier: string): string {
    return `"${identifier}"`;
  }

  // Uses standard LIMIT/OFFSET, no special requirements
  requiresOrderByForPagination: boolean = false;
  mergesPaginationWithOrderBy: boolean = false;

  // Inherits default paginationClause from BaseDialect (LIMIT size OFFSET offset)
  // Inherits default orderByWithPagination from BaseDialect

  // Same operator as PostgreSQL: `#>>` returns the value at the path as text.
  jsonExtract(column: string, path: JsonPathSegment[], type: JsonValueType = 'text'): string {
    const text = `(${jsonColumn(column)} #>> '${toPgPath(path)}')`;
    return validateJsonType(type) === 'number' ? `${text}::numeric` : text;
  }
}
