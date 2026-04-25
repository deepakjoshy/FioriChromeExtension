/**
 * @jest-environment jsdom
 */
import { composeRequest, previewUrl, formatKey, buildKeyExpr } from '../odata/url-composer.js';

const seg = (overrides = {}) => ({ selected: new Set(), ...overrides });

describe('composeRequest', () => {
  test('returns null for empty path', () => {
    expect(composeRequest([])).toBeNull();
    expect(composeRequest(null)).toBeNull();
  });

  test('returns null when root has no setName', () => {
    expect(composeRequest([seg({ navName: 'foo' })])).toBeNull();
  });

  test('root only: no key, no select, no expand', () => {
    const out = composeRequest([seg({ setName: 'SalesOrderSet' })]);
    expect(out).toEqual({ path: '/SalesOrderSet', select: '', expand: '' });
  });

  test('root with string key: wraps in quotes', () => {
    const out = composeRequest([seg({ setName: 'SalesOrderSet', key: 'OR123' })]);
    expect(out.path).toBe("/SalesOrderSet('OR123')");
  });

  test('root with numeric key: bare', () => {
    const out = composeRequest([seg({ setName: 'Products', key: '42' })]);
    expect(out.path).toBe('/Products(42)');
  });

  test('root with composite key: passes through', () => {
    const out = composeRequest([seg({ setName: 'Set', key: "A='x',B=1" })]);
    expect(out.path).toBe("/Set(A='x',B=1)");
  });

  test('keyParts with one entry: bare formatted value', () => {
    const out = composeRequest([
      seg({ setName: 'SalesOrderSet', keyParts: { SalesOrderID: 'OR123' } }),
    ]);
    expect(out.path).toBe("/SalesOrderSet('OR123')");
  });

  test('keyParts with multiple entries: composite Field=value pairs', () => {
    const out = composeRequest([
      seg({
        setName: 'SalesOrderItemSet',
        keyParts: { SalesOrderID: 'OR123', ItemPosition: 'item-A' },
      }),
    ]);
    expect(out.path).toBe("/SalesOrderItemSet(SalesOrderID='OR123',ItemPosition='item-A')");
  });

  test('keyParts mixes string and numeric formatting per field', () => {
    const out = composeRequest([
      seg({
        setName: 'X',
        keyParts: { Code: 'A1', Year: '2026' },
      }),
    ]);
    expect(out.path).toBe("/X(Code='A1',Year=2026)");
  });

  test('keyParts skips empty values', () => {
    const out = composeRequest([
      seg({
        setName: 'X',
        keyParts: { A: 'x', B: '', C: '   ' },
      }),
    ]);
    // Only A remains → bare formatted (single-entry collapse)
    expect(out.path).toBe("/X('x')");
  });

  test('keyParts all empty: no parens', () => {
    const out = composeRequest([
      seg({
        setName: 'X',
        keyParts: { A: '', B: '' },
      }),
    ]);
    expect(out.path).toBe('/X');
  });

  test('keyParts wins over legacy key when both present', () => {
    const out = composeRequest([
      seg({
        setName: 'X',
        key: 'IGNORED',
        keyParts: { A: '1' },
      }),
    ]);
    expect(out.path).toBe('/X(1)');
  });
});

describe('composeRequest — drill-down vs $expand', () => {
  test('N-nav with key drills into child, no $expand', () => {
    const out = composeRequest([
      seg({ setName: 'SalesOrderSet', keyParts: { ID: 'OR123' } }),
      seg({ navName: 'to_Items', cardinality: 'N', keyParts: { Pos: 'A1' } }),
    ]);
    expect(out.path).toBe("/SalesOrderSet('OR123')/to_Items('A1')");
    expect(out.expand).toBe('');
  });

  test('drill then nav without key falls back to $expand', () => {
    const out = composeRequest([
      seg({ setName: 'SalesOrderSet', keyParts: { ID: 'OR123' } }),
      seg({ navName: 'to_Items', cardinality: 'N', keyParts: { Pos: 'A1' } }),
      seg({ navName: 'to_Material', cardinality: '1' }),
      seg({ navName: 'to_Plant', cardinality: 'N' }),
    ]);
    expect(out.path).toBe("/SalesOrderSet('OR123')/to_Items('A1')");
    expect(out.expand).toBe('to_Material/to_Plant');
  });

  test('1..1 nav cannot drill even with keys present', () => {
    const out = composeRequest([
      seg({ setName: 'SalesOrderSet', keyParts: { ID: 'OR123' } }),
      seg({ navName: 'to_Customer', cardinality: '1', keyParts: { ID: 'IGNORED' } }),
      seg({ navName: 'to_Address', cardinality: '1' }),
    ]);
    expect(out.path).toBe("/SalesOrderSet('OR123')");
    expect(out.expand).toBe('to_Customer/to_Address');
  });

  test('N-nav with empty keyParts: collection (no drill)', () => {
    const out = composeRequest([
      seg({ setName: 'SalesOrderSet', keyParts: { ID: 'OR123' } }),
      seg({ navName: 'to_Items', cardinality: 'N', keyParts: { Pos: '' } }),
    ]);
    expect(out.path).toBe("/SalesOrderSet('OR123')");
    expect(out.expand).toBe('to_Items');
  });

  test('select on deepest drilled segment: unqualified', () => {
    const out = composeRequest([
      seg({ setName: 'SalesOrderSet', keyParts: { ID: 'OR123' }, selected: ['CustomerName'] }),
      seg({
        navName: 'to_Items',
        cardinality: 'N',
        keyParts: { Pos: 'A1' },
        selected: ['Quantity', 'MaterialNo'],
      }),
    ]);
    // CustomerName lives on a drilled-past segment → dropped.
    // Quantity & MaterialNo live on the deepest drilled segment → unqualified.
    const sorted = out.select.split(',').sort();
    expect(sorted).toEqual(['MaterialNo', 'Quantity']);
  });

  test('select on $expand tail: qualified relative to drill end', () => {
    const out = composeRequest([
      seg({ setName: 'SalesOrderSet', keyParts: { ID: 'OR123' } }),
      seg({
        navName: 'to_Items',
        cardinality: 'N',
        keyParts: { Pos: 'A1' },
        selected: ['Quantity'],
      }),
      seg({ navName: 'to_Material', cardinality: '1', selected: ['Description'] }),
    ]);
    // to_Items is the drill end (unqualified), to_Material is $expand tail (qualified).
    const sorted = out.select.split(',').sort();
    expect(sorted).toEqual(['Quantity', 'to_Material/Description']);
    expect(out.expand).toBe('to_Material');
  });
});

describe('buildKeyExpr', () => {
  test('returns empty for missing input', () => {
    expect(buildKeyExpr(null)).toBe('');
    expect(buildKeyExpr({})).toBe('');
    expect(buildKeyExpr({ keyParts: {} })).toBe('');
  });

  test('escapes single quotes inside composite key values', () => {
    const out = buildKeyExpr({ keyParts: { Name: "O'Brien", ID: '7' } });
    expect(out).toBe("Name='O''Brien',ID=7");
  });

  test('expand chain: nav names joined with /', () => {
    const out = composeRequest([
      seg({ setName: 'SalesOrderSet' }),
      seg({ navName: 'to_Item' }),
      seg({ navName: 'to_Material' }),
    ]);
    expect(out.expand).toBe('to_Item/to_Material');
    expect(out.path).toBe('/SalesOrderSet');
  });

  test('select on root: bare property names', () => {
    const out = composeRequest([
      seg({ setName: 'SalesOrderSet', selected: new Set(['SalesOrderID', 'CustomerName']) }),
    ]);
    expect(out.select.split(',').sort()).toEqual(['CustomerName', 'SalesOrderID']);
  });

  test('select on nav segment: qualified by nav path prefix', () => {
    const out = composeRequest([
      seg({ setName: 'SalesOrderSet', selected: new Set(['SalesOrderID']) }),
      seg({ navName: 'to_Item', selected: new Set(['MaterialNo']) }),
      seg({ navName: 'to_Material', selected: new Set(['Description']) }),
    ]);
    const parts = out.select.split(',').sort();
    expect(parts).toEqual([
      'SalesOrderID',
      'to_Item/MaterialNo',
      'to_Item/to_Material/Description',
    ]);
    expect(out.expand).toBe('to_Item/to_Material');
  });

  test('accepts arrays as well as Sets for selected', () => {
    const out = composeRequest([seg({ setName: 'X', selected: ['a', 'b'] })]);
    expect(out.select.split(',').sort()).toEqual(['a', 'b']);
  });
});

describe('previewUrl', () => {
  test('returns empty string for null', () => {
    expect(previewUrl(null)).toBe('');
    expect(previewUrl({ path: '' })).toBe('');
  });

  test('joins $select and $expand with URI encoding', () => {
    const url = previewUrl({ path: '/A', select: 'x,y/z', expand: 'y' });
    expect(url).toBe('/A?$select=x%2Cy%2Fz&$expand=y');
  });

  test('omits query string when no select/expand', () => {
    expect(previewUrl({ path: '/A', select: '', expand: '' })).toBe('/A');
  });
});

describe('formatKey', () => {
  test('numeric: bare', () => {
    expect(formatKey('42')).toBe('42');
    expect(formatKey('-3.14')).toBe('-3.14');
  });

  test('string: wrapped in single quotes', () => {
    expect(formatKey('OR123')).toBe("'OR123'");
  });

  test('escapes embedded single quotes by doubling', () => {
    expect(formatKey("O'Brien")).toBe("'O''Brien'");
  });

  test('passes through pre-quoted or composite', () => {
    expect(formatKey("'X'")).toBe("'X'");
    expect(formatKey("A='x',B=1")).toBe("A='x',B=1");
  });

  test('empty / null → empty string', () => {
    expect(formatKey('')).toBe('');
    expect(formatKey(null)).toBe('');
  });
});
