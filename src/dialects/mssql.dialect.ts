import { DialectName, JsonPathSegment, JsonValueType } from '../types';
import { BaseDialect } from './base.dialect';
import { toPaginationNumber } from '../utils/helpers';
import { jsonColumn, toDollarPath, validateJsonType } from '../utils/json-path';

export class MSSQLDialect extends BaseDialect {
  name: DialectName = 'mssql';
  requiresOrderByForPagination: boolean = true;
  mergesPaginationWithOrderBy: boolean = true;

  placeholder(position: number): string {
    return `@p${position}`;
  }

  quoteIdentifier(identifier: string): string {
    return `[${identifier}]`;
  }

  paginationClause(page: number, size: number): string {
    page = toPaginationNumber(page, 'page');
    size = toPaginationNumber(size, 'size');
    if (!page || !size) {
      return '';
    }
    const offset = (page - 1) * size;
    return `OFFSET ${offset} ROWS FETCH NEXT ${size} ROWS ONLY`;
  }

  orderByWithPagination(orderClause: string, page: number, size: number): string {
    const pagination = this.paginationClause(page, size);
    if (!pagination) {
      return orderClause;
    }
    if (!orderClause) {
      return `ORDER BY (SELECT NULL) ${pagination}`;
    }
    return `${orderClause} ${pagination}`;
  }

  // JSON_VALUE (SQL Server 2016+) returns nvarchar(4000).
  jsonExtract(column: string, path: JsonPathSegment[], type: JsonValueType = 'text'): string {
    const text = `JSON_VALUE(${jsonColumn(column)}, '${toDollarPath(path)}')`;
    return validateJsonType(type) === 'number' ? `CAST(${text} AS FLOAT)` : text;
  }
}
