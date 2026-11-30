import { DialectName, JsonPathSegment, JsonValueType } from '../types';
import { BaseDialect } from './base.dialect';
import { jsonColumn, toSnowflakePath, validateJsonType } from '../utils/json-path';

/**
 * Snowflake dialect
 *
 * Features:
 * - Placeholders: ? (positional parameters)
 * - Identifier quoting: "double quotes"
 * - Pagination: LIMIT/OFFSET
 * - Case-insensitive LIKE: Uses LOWER(column) function (Snowflake LIKE is case-sensitive by default)
 */
export class SnowflakeDialect extends BaseDialect {
  name: DialectName = 'snowflake';

  placeholder(_position: number): string {
    return '?';
  }

  quoteIdentifier(identifier: string): string {
    return `"${identifier}"`;
  }

  // Uses standard LIMIT/OFFSET, no special requirements
  requiresOrderByForPagination: boolean = false;
  mergesPaginationWithOrderBy: boolean = false;

  // Inherits default paginationClause from BaseDialect (LIMIT size OFFSET offset)
  // Inherits default orderByWithPagination from BaseDialect

  // GET_PATH returns a VARIANT; the cast turns it into a plain SQL value
  // (and a JSON null into SQL NULL).
  jsonExtract(column: string, path: JsonPathSegment[], type: JsonValueType = 'text'): string {
    const variant = `GET_PATH(${jsonColumn(column)}, '${toSnowflakePath(path)}')`;
    return `${variant}::${validateJsonType(type) === 'number' ? 'FLOAT' : 'STRING'}`;
  }
}
