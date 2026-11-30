import { describe, test, expect } from 'vitest';
import { buildQueries, createDialect, dialectHelpers, registerDialect, BaseDialect } from '../src';
// Not part of the public API; used only to check that every built-in dialect is covered.
import { KNOWN_DIALECTS as KNOWN_DIALECTS_FOR_TEST } from '../src/types';

const BASE = `SELECT /*SELECT_COLUMNS*/ FROM users u /*WHERE_CLAUSE*/ /*ORDER_BY*/ /*LIMIT_CLAUSE*/`;

/** Collapses runs of whitespace left behind by the template markers. */
const norm = (sql: string) => sql.replace(/\s+/g, ' ').trim();

const MYSQL_CITY =
  "(CASE WHEN JSON_TYPE(JSON_EXTRACT(u.data, '$.address.city')) = 'NULL' THEN NULL " +
  "ELSE JSON_UNQUOTE(JSON_EXTRACT(u.data, '$.address.city')) END)";
const MYSQL_AGE =
  "CAST((CASE WHEN JSON_TYPE(JSON_EXTRACT(u.data, '$.age')) = 'NULL' THEN NULL " +
  "ELSE JSON_UNQUOTE(JSON_EXTRACT(u.data, '$.age')) END) AS DOUBLE)";

describe('dialectHelpers().jsonPath()', () => {
  describe('expression per dialect (nested key + array index)', () => {
    const PATH = ['address', 'lines', 0];
    const CASES: [string, string, string][] = [
      ['postgres', "(u.data #>> '{address,lines,0}')", "(u.data #>> '{address,lines,0}')::numeric"],
      ['cockroach', "(u.data #>> '{address,lines,0}')", "(u.data #>> '{address,lines,0}')::numeric"],
      [
        'mysql',
        "(CASE WHEN JSON_TYPE(JSON_EXTRACT(u.data, '$.address.lines[0]')) = 'NULL' THEN NULL " +
          "ELSE JSON_UNQUOTE(JSON_EXTRACT(u.data, '$.address.lines[0]')) END)",
        "CAST((CASE WHEN JSON_TYPE(JSON_EXTRACT(u.data, '$.address.lines[0]')) = 'NULL' THEN NULL " +
          "ELSE JSON_UNQUOTE(JSON_EXTRACT(u.data, '$.address.lines[0]')) END) AS DOUBLE)",
      ],
      [
        'sqlite',
        "CAST(json_extract(u.data, '$.address.lines[0]') AS TEXT)",
        "CAST(json_extract(u.data, '$.address.lines[0]') AS NUMERIC)",
      ],
      [
        'mssql',
        "JSON_VALUE(u.data, '$.address.lines[0]')",
        "CAST(JSON_VALUE(u.data, '$.address.lines[0]') AS FLOAT)",
      ],
      [
        'oracle',
        "JSON_VALUE(u.data, '$.address.lines[0]')",
        "JSON_VALUE(u.data, '$.address.lines[0]' RETURNING NUMBER)",
      ],
      [
        'snowflake',
        "GET_PATH(u.data, 'address.lines[0]')::STRING",
        "GET_PATH(u.data, 'address.lines[0]')::FLOAT",
      ],
    ];

    test('covers every built-in dialect', () => {
      expect(CASES.map(([name]) => name).sort()).toEqual([...KNOWN_DIALECTS_FOR_TEST].sort());
    });

    test.each(CASES)('%s', (dialect, text, number) => {
      const h = dialectHelpers(dialect);
      expect(h.jsonPath('u.data', PATH)).toBe(text);
      expect(h.jsonPath('u.data', PATH, { type: 'text' })).toBe(text);
      expect(h.jsonPath('u.data', PATH, { type: 'number' })).toBe(number);
    });
  });

  test('a path may start with an array index', () => {
    expect(dialectHelpers('postgres').jsonPath('d', [0, 'a'])).toBe("(d #>> '{0,a}')");
    expect(dialectHelpers('mssql').jsonPath('d', [0, 'a'])).toBe("JSON_VALUE(d, '$[0].a')");
    expect(dialectHelpers('snowflake').jsonPath('d', [0, 'a'])).toBe("GET_PATH(d, '[0].a')::STRING");
  });

  test('keys may use letters, digits and underscores', () => {
    expect(dialectHelpers('oracle').jsonPath('d', ['_a1', 'B_2', 10])).toBe("JSON_VALUE(d, '$._a1.B_2[10]')");
  });

  test('the column is inserted verbatim, not quoted', () => {
    expect(dialectHelpers('mssql').jsonPath('data', ['a'])).toBe("JSON_VALUE(data, '$.a')");
    expect(dialectHelpers('mssql').jsonPath('[u].[data]', ['a'])).toBe("JSON_VALUE([u].[data], '$.a')");
  });

  describe('validation (the path is written into the SQL text)', () => {
    const h = dialectHelpers('postgres');

    test.each([
      ['a dotted string instead of an array', 'address.city'],
      ['an empty array', []],
      ['undefined', undefined],
      ['null', null],
    ])('rejects %s', (_name, path) => {
      expect(() => h.jsonPath('d', path as any)).toThrow(/Invalid JSON path: expected a non-empty array/);
    });

    test.each([
      ['a quote', ["a'b"]],
      ['an injection attempt', ["x') OR 1=1 --"]],
      ['a dot', ['a.b']],
      ['a space', ['a b']],
      ['a hyphen', ['first-name']],
      ['a leading digit', ['1a']],
      ['a digit-only string', ['0']],
      ['an empty string', ['']],
      ['a bracket', ['a[0]']],
      ['a placeholder character', ['a?']],
      ['a negative index', [-1]],
      ['a fractional index', [1.5]],
      ['NaN', [NaN]],
      ['Infinity', [Infinity]],
      ['null', [null]],
      ['an object', [{ toString: () => 'a' }]],
      ['a nested array', [['a']]],
      ['a bad segment after a good one', ['a', "b'"]],
    ])('rejects a segment with %s', (_name, path) => {
      expect(() => h.jsonPath('d', path as any)).toThrow(/Invalid JSON path segment/);
    });

    test('rejects an unknown type', () => {
      expect(() => h.jsonPath('d', ['a'], { type: 'boolean' as any })).toThrow(/Invalid JSON value type/);
      expect(() => h.jsonPath('d', ['a'], { type: 'numeric; DROP TABLE x' as any })).toThrow(
        /Invalid JSON value type/,
      );
    });

    test('rejects a missing column', () => {
      expect(() => h.jsonPath('', ['a'])).toThrow(/Invalid JSON column/);
      expect(() => h.jsonPath('   ', ['a'])).toThrow(/Invalid JSON column/);
      expect(() => h.jsonPath(undefined as any, ['a'])).toThrow(/Invalid JSON column/);
    });

    test.each([...KNOWN_DIALECTS_FOR_TEST])('%s validates when the dialect is used directly', (name) => {
      const dialect = createDialect(name);
      expect(() => dialect.jsonExtract!('d', ["a'b"], 'text')).toThrow(/Invalid JSON path segment/);
      expect(() => dialect.jsonExtract!('d', [], 'text')).toThrow(/Invalid JSON path/);
      expect(() => dialect.jsonExtract!('d', ['a'], 'float' as any)).toThrow(/Invalid JSON value type/);
      expect(() => dialect.jsonExtract!('', ['a'], 'text')).toThrow(/Invalid JSON column/);
    });
  });

  describe('custom dialects', () => {
    class NoJsonDialect extends BaseDialect {
      name = 'json_test_nojson';
      placeholder(position: number) {
        return `:${position}`;
      }
      quoteIdentifier(identifier: string) {
        return `"${identifier}"`;
      }
    }

    class WithJsonDialect extends NoJsonDialect {
      name = 'json_test_withjson';
      jsonExtract(column: string, path: (string | number)[], type: string) {
        return `MY_JSON(${column}, '${path.join('/')}', '${type}')`;
      }
    }

    registerDialect('json_test_nojson', () => new NoJsonDialect());
    registerDialect('json_test_withjson', () => new WithJsonDialect());

    test('a dialect without jsonExtract throws a clear error', () => {
      expect(() => dialectHelpers('json_test_nojson').jsonPath('d', ['a'])).toThrow(
        'Dialect "json_test_nojson" does not support JSON path extraction. Implement jsonExtract().',
      );
    });

    test('a dialect with jsonExtract is used, and receives validated input', () => {
      const h = dialectHelpers('json_test_withjson');
      expect(h.jsonPath('d', ['a', 0])).toBe("MY_JSON(d, 'a/0', 'text')");
      expect(h.jsonPath('d', ['a'], { type: 'number' })).toBe("MY_JSON(d, 'a', 'number')");
      expect(() => h.jsonPath('d', ["a'b"])).toThrow(/Invalid JSON path segment/);
    });
  });
});

describe('JSON paths in buildQueries (through columnMapper)', () => {
  const options = (dialect: string) => {
    const h = dialectHelpers(dialect);
    return {
      baseQueryTemplate: BASE,
      dialect,
      columnMapper: {
        id: 'u.id',
        status: 'u.status',
        city: h.jsonPath('u.data', ['address', 'city']),
        age: h.jsonPath('u.data', ['age'], { type: 'number' }),
      },
      selectColumns: ['id', 'city', 'age'],
      textSearchParams: [{ key: 'city', operation: 'LIKE' as const, value: '%PUNE%', ignoreCase: true }],
      whereParams: [
        { key: 'status', operation: 'EQ' as const, value: 'ACTIVE' },
        { key: 'age', operation: 'GT' as const, value: 30 },
      ],
      sortBy: [
        { key: 'age', direction: 'DESC' as const },
        { key: 'id', direction: 'ASC' as const },
      ],
      page: 2,
      size: 10,
    };
  };

  test('postgres: select, text search, where, order by; no extra params', () => {
    const result = buildQueries(options('postgres'));

    expect(norm(result.searchQuery)).toBe(
      `SELECT u.id AS "id", (u.data #>> '{address,city}') AS "city", (u.data #>> '{age}')::numeric AS "age" ` +
        `FROM users u WHERE (LOWER((u.data #>> '{address,city}')) LIKE $1) AND u.status = $2 ` +
        `AND (u.data #>> '{age}')::numeric > $3 ` +
        `ORDER BY (u.data #>> '{age}')::numeric DESC, u.id ASC LIMIT 10 OFFSET 10`,
    );
    expect(norm(result.countQuery)).toBe(
      `SELECT COUNT(1) AS count FROM users u WHERE (LOWER((u.data #>> '{address,city}')) LIKE $1) ` +
        `AND u.status = $2 AND (u.data #>> '{age}')::numeric > $3`,
    );
    expect(result.params).toEqual(['%pune%', 'ACTIVE', 30]);
    expect(result.countParams).toEqual(['%pune%', 'ACTIVE', 30]);
  });

  test('mysql: ? placeholders, no LOWER()', () => {
    const result = buildQueries(options('mysql'));

    expect(norm(result.searchQuery)).toBe(
      `SELECT u.id AS \`id\`, ${MYSQL_CITY} AS \`city\`, ${MYSQL_AGE} AS \`age\` ` +
        `FROM users u WHERE (${MYSQL_CITY} LIKE ?) AND u.status = ? AND ${MYSQL_AGE} > ? ` +
        `ORDER BY ${MYSQL_AGE} DESC, u.id ASC LIMIT 10 OFFSET 10`,
    );
    expect(result.params).toEqual(['%PUNE%', 'ACTIVE', 30]);
  });

  test('mssql: @p placeholders, pagination merged into ORDER BY', () => {
    const result = buildQueries(options('mssql'));

    expect(norm(result.searchQuery)).toBe(
      `SELECT u.id AS [id], JSON_VALUE(u.data, '$.address.city') AS [city], ` +
        `CAST(JSON_VALUE(u.data, '$.age') AS FLOAT) AS [age] ` +
        `FROM users u WHERE (LOWER(JSON_VALUE(u.data, '$.address.city')) LIKE @p1) AND u.status = @p2 ` +
        `AND CAST(JSON_VALUE(u.data, '$.age') AS FLOAT) > @p3 ` +
        `ORDER BY CAST(JSON_VALUE(u.data, '$.age') AS FLOAT) DESC, u.id ASC ` +
        `OFFSET 10 ROWS FETCH NEXT 10 ROWS ONLY`,
    );
    expect(result.params).toEqual(['%pune%', 'ACTIVE', 30]);
  });

  test('oracle: :n placeholders, RETURNING NUMBER', () => {
    const result = buildQueries(options('oracle'));

    expect(norm(result.searchQuery)).toBe(
      `SELECT u.id AS "id", JSON_VALUE(u.data, '$.address.city') AS "city", ` +
        `JSON_VALUE(u.data, '$.age' RETURNING NUMBER) AS "age" ` +
        `FROM users u WHERE (LOWER(JSON_VALUE(u.data, '$.address.city')) LIKE :1) AND u.status = :2 ` +
        `AND JSON_VALUE(u.data, '$.age' RETURNING NUMBER) > :3 ` +
        `ORDER BY JSON_VALUE(u.data, '$.age' RETURNING NUMBER) DESC, u.id ASC ` +
        `OFFSET 10 ROWS FETCH NEXT 10 ROWS ONLY`,
    );
    expect(result.params).toEqual(['%pune%', 'ACTIVE', 30]);
  });

  test('snowflake and sqlite: ? placeholders', () => {
    const snowflake = buildQueries({ ...options('snowflake'), textSearchParams: [], selectColumns: [] });
    expect(norm(snowflake.searchQuery)).toBe(
      `SELECT * FROM users u WHERE u.status = ? AND GET_PATH(u.data, 'age')::FLOAT > ? ` +
        `ORDER BY GET_PATH(u.data, 'age')::FLOAT DESC, u.id ASC LIMIT 10 OFFSET 10`,
    );
    expect(snowflake.params).toEqual(['ACTIVE', 30]);

    const sqlite = buildQueries({ ...options('sqlite'), textSearchParams: [], selectColumns: [] });
    expect(norm(sqlite.searchQuery)).toBe(
      `SELECT * FROM users u WHERE u.status = ? AND CAST(json_extract(u.data, '$.age') AS NUMERIC) > ? ` +
        `ORDER BY CAST(json_extract(u.data, '$.age') AS NUMERIC) DESC, u.id ASC LIMIT 10 OFFSET 10`,
    );
    expect(sqlite.params).toEqual(['ACTIVE', 30]);
  });

  test('NULL, IN and BETWEEN on a JSON key', () => {
    const h = dialectHelpers('postgres');
    const result = buildQueries({
      baseQueryTemplate: BASE,
      dialect: 'postgres',
      columnMapper: {
        city: h.jsonPath('u.data', ['address', 'city']),
        age: h.jsonPath('u.data', ['age'], { type: 'number' }),
        nickname: h.jsonPath('u.data', ['nickname']),
      },
      whereParams: [
        { key: 'nickname', operation: 'NULL' },
        { key: 'city', operation: 'IN', value: ['Pune', 'Delhi'] },
        { key: 'age', operation: 'BETWEEN', value: [18, 65] },
      ],
    });

    expect(norm(result.searchQuery)).toBe(
      `SELECT * FROM users u WHERE (u.data #>> '{nickname}') IS NULL ` +
        `AND (u.data #>> '{address,city}') IN ($1, $2) ` +
        `AND ((u.data #>> '{age}')::numeric >= $3 AND (u.data #>> '{age}')::numeric < $4)`,
    );
    expect(result.params).toEqual(['Pune', 'Delhi', 18, 65]);
  });

  test('cursor pagination on a JSON sort key: params ordered where, cursor', () => {
    const result = buildQueries({
      ...options('postgres'),
      textSearchParams: [],
      selectColumns: ['id', 'age'],
      page: 0,
      cursor: { after: { age: 30.5, id: 5 } },
    });

    expect(norm(result.searchQuery)).toBe(
      `SELECT u.id AS "id", (u.data #>> '{age}')::numeric AS "age" FROM users u ` +
        `WHERE u.status = $1 AND (u.data #>> '{age}')::numeric > $2 ` +
        `AND ((u.data #>> '{age}')::numeric < $3 OR ((u.data #>> '{age}')::numeric = $4 AND u.id > $5)) ` +
        `ORDER BY (u.data #>> '{age}')::numeric DESC, u.id ASC LIMIT 11 OFFSET 0`,
    );
    expect(result.params).toEqual(['ACTIVE', 30, 30.5, 30.5, 5]);
    expect(result.countParams).toEqual(['ACTIVE', 30]);
  });
});
