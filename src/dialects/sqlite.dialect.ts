import { DialectName, JsonPathSegment, JsonValueType } from '../types';
import { BaseDialect } from './base.dialect';
import { jsonColumn, toDollarPath, validateJsonType } from '../utils/json-path';

export class SQLiteDialect extends BaseDialect {
  name: DialectName = 'sqlite';

  placeholder(_position: number): string {
    return '?';
  }

  quoteIdentifier(identifier: string): string {
    return `"${identifier}"`;
  }

  // json_extract() returns native types (a JSON number comes back as INTEGER/REAL),
  // and SQLite never treats 30 and '30' as equal. The cast makes 'text' really
  // text and 'number' really numeric, as on the other dialects.
  jsonExtract(column: string, path: JsonPathSegment[], type: JsonValueType = 'text'): string {
    const extract = `json_extract(${jsonColumn(column)}, '${toDollarPath(path)}')`;
    return `CAST(${extract} AS ${validateJsonType(type) === 'number' ? 'NUMERIC' : 'TEXT'})`;
  }
}
