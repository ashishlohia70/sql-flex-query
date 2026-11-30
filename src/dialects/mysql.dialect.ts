import { DialectName, JsonPathSegment, JsonValueType } from '../types';
import { BaseDialect } from './base.dialect';
import { jsonColumn, toDollarPath, validateJsonType } from '../utils/json-path';

export class MySQLDialect extends BaseDialect {
  name: DialectName = 'mysql';

  placeholder(_position: number): string {
    return '?';
  }

  quoteIdentifier(identifier: string): string {
    return `\`${identifier}\``;
  }

  lowerFunction(column: string): string {
    return column;
  }

  lowerValue(value: string): string {
    return value;
  }

  // JSON_UNQUOTE(JSON_EXTRACT(...)) alone turns a JSON null into the string 'null'.
  // The JSON_TYPE check maps it to SQL NULL, so NULL / NOT_NULL match the other
  // dialects. A missing key is already SQL NULL (JSON_TYPE(NULL) is NULL).
  jsonExtract(column: string, path: JsonPathSegment[], type: JsonValueType = 'text'): string {
    const extract = `JSON_EXTRACT(${jsonColumn(column)}, '${toDollarPath(path)}')`;
    const text = `(CASE WHEN JSON_TYPE(${extract}) = 'NULL' THEN NULL ELSE JSON_UNQUOTE(${extract}) END)`;
    return validateJsonType(type) === 'number' ? `CAST(${text} AS DOUBLE)` : text;
  }
}
