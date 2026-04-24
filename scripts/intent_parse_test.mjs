#!/usr/bin/env node

function parseIntentUrl(input) {
  let baseUrl = '';
  let hash = '';

  const hashIdx = input.indexOf('#');
  if (hashIdx !== -1) {
    baseUrl = input.slice(0, hashIdx);
    hash = input.slice(hashIdx + 1);
  } else if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(input)) {
    // Looks like a full URL (has a scheme) but no hash — not a Fiori intent.
    baseUrl = input;
    hash = '';
  } else {
    // Treat the input as a raw hash (allow leading '#')
    hash = input.replace(/^#/, '');
  }

  const qIdx = hash.indexOf('?');
  const intentPart = qIdx !== -1 ? hash.slice(0, qIdx) : hash;
  const queryPart = qIdx !== -1 ? hash.slice(qIdx + 1) : '';

  const dashIdx = intentPart.indexOf('-');
  const semanticObject = dashIdx > 0 ? intentPart.slice(0, dashIdx) : intentPart;
  const action = dashIdx > 0 ? intentPart.slice(dashIdx + 1) : '';

  const params = [];
  if (queryPart) {
    try {
      new URLSearchParams(queryPart).forEach((value, key) => params.push({ key, value }));
    } catch {
      // malformed query string — skip
    }
  }

  return { baseUrl, semanticObject, action, params };
}

function deepEqualParams(actual, expected) {
  if (!Array.isArray(actual) || !Array.isArray(expected)) return false;
  if (actual.length !== expected.length) return false;
  for (let i = 0; i < expected.length; i++) {
    if (actual[i].key !== expected[i].key || actual[i].value !== expected[i].value) return false;
  }
  return true;
}

const tests = [
  {
    name: 'Full URL with hash and encoded params',
    input: 'https://example.com#SemanticObject-action?param1=hello+world&sap-client=100',
    expected: {
      baseUrl: 'https://example.com',
      semanticObject: 'SemanticObject',
      action: 'action',
      params: [
        { key: 'param1', value: 'hello world' },
        { key: 'sap-client', value: '100' }
      ]
    }
  },
  {
    name: 'Full URL without hash (non-Fiori)',
    input: 'https://example.com/path?x=1',
    expected: {
      baseUrl: 'https://example.com/path?x=1',
      semanticObject: '',
      action: '',
      params: []
    }
  },
  {
    name: 'Raw hash with spaces and pluses',
    input: '#SemanticObject-action?P=val%20with%20spaces+and+plus',
    expected: {
      baseUrl: '',
      semanticObject: 'SemanticObject',
      action: 'action',
      params: [{ key: 'P', value: 'val with spaces and plus' }]
    }
  },
  {
    name: 'Raw intent without leading #',
    input: 'SemanticObject-action?param=1',
    expected: {
      baseUrl: '',
      semanticObject: 'SemanticObject',
      action: 'action',
      params: [{ key: 'param', value: '1' }]
    }
  },
  {
    name: 'Encoded plus sign vs plus-as-space',
    input: 'http://fiori.example.com#SO-ACT?%2Bmy=plus%2Bvalue&raw=one+two',
    expected: {
      baseUrl: 'http://fiori.example.com',
      semanticObject: 'SO',
      action: 'ACT',
      params: [
        { key: '+my', value: 'plus+value' },
        { key: 'raw', value: 'one two' }
      ]
    }
  }
];

let failed = 0;
for (const t of tests) {
  const parsed = parseIntentUrl(t.input);
  const ok =
    parsed.baseUrl === t.expected.baseUrl &&
    parsed.semanticObject === t.expected.semanticObject &&
    parsed.action === t.expected.action &&
    deepEqualParams(parsed.params, t.expected.params);
  if (ok) {
    console.log(`PASS: ${t.name}`);
  } else {
    failed++;
    console.log(`FAIL: ${t.name}`);
    console.log(' Input:', t.input);
    console.log(' Expected:', JSON.stringify(t.expected));
    console.log(' Actual:  ', JSON.stringify(parsed));
  }
}
console.log(`${tests.length - failed}/${tests.length} tests passed`);
process.exit(failed ? 1 : 0);
