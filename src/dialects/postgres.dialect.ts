import { DialectName, JsonPathSegment, JsonValueType } from '../types';
import { BaseDialect } from './base.dialect';
import { jsonColumn, toPgPath, validateJsonType } from '../utils/json-path';

export class PostgresDialect extends BaseDialect {
  name: DialectName = 'postgres';

  placeholder(position: number): string {
    return `$${position}`;
  }

  quoteIdentifier(identifier: string): string {
    return `"${identifier}"`;
  }

  // `#>>` returns text for both json and jsonb columns.
  jsonExtract(column: string, path: JsonPathSegment[], type: JsonValueType = 'text'): string {
    const text = `(${jsonColumn(column)} #>> '${toPgPath(path)}')`;
    return validateJsonType(type) === 'number' ? `${text}::numeric` : text;
  }
}
