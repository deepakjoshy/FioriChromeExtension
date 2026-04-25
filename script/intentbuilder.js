/**
 * intentbuilder.js — Fiori Intent URL Decoder & Builder.
 * Decode: paste a Fiori URL → semantic object, action, parameters table.
 * Build: compose semantic object + action + parameters → deep-link URL.
 */

import { esc } from './appinfo/html-utils.js';
import { Toast } from './notification.js';

let lastParsed = null;

export function initIntentBuilder() {
  document.getElementById('btnIntentModeDecode').addEventListener('click', () => setMode('decode'));
  document.getElementById('btnIntentModeBuild').addEventListener('click', () => setMode('build'));

  const decodeInput = document.getElementById('intentDecodeInput');
  const decodeResult = document.getElementById('intentDecodeResult');

  document.getElementById('btnIntentDecode').addEventListener('click', runDecode);
  document.getElementById('btnIntentCurrentTab').addEventListener('click', readCurrentTab);
  decodeInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      runDecode();
    }
  });

  decodeResult.addEventListener('click', (e) => {
    const copyBtn = e.target.closest('[data-copy]');
    if (copyBtn) {
      copyText(copyBtn.dataset.copy);
      return;
    }

    if (e.target.closest('#btnIntentEditInBuilder') && lastParsed) {
      loadIntoBuildMode(lastParsed);
      setMode('build');
    }
  });

  const paramList = document.getElementById('intentParamList');
  document.getElementById('btnAddParam').addEventListener('click', () => {
    addParamRow();
    regenerate();
  });

  paramList.addEventListener('input', regenerate);
  paramList.addEventListener('click', (e) => {
    if (e.target.closest('.btn-remove-param')) {
      e.target.closest('.intent-param-row').remove();
      regenerate();
    }
  });

  document.getElementById('intentBuildObject').addEventListener('input', regenerate);
  document.getElementById('intentBuildAction').addEventListener('input', regenerate);
  document.getElementById('intentBuildSystem').addEventListener('input', regenerate);

  document.getElementById('btnCopyBuiltUrl').addEventListener('click', () => {
    const val = document.getElementById('intentBuiltUrl').value;
    if (val) copyText(val);
  });

  document.getElementById('btnCopyHashOnly').addEventListener('click', () => {
    const obj = document.getElementById('intentBuildObject').value.trim();
    const act = document.getElementById('intentBuildAction').value.trim();
    if (obj) copyText(buildHash(obj, act, collectParams()));
  });

  document.getElementById('btnOpenBuiltUrl').addEventListener('click', () => {
    const val = document.getElementById('intentBuiltUrl').value;
    if (val) chrome.tabs.create({ url: val });
  });

  // Start with 2 empty param rows
  addParamRow();
  addParamRow();
}

// ── Mode ─────────────────────────────────────────────

function setMode(mode) {
  const decode = mode === 'decode';
  document.getElementById('btnIntentModeDecode').classList.toggle('intent-mode-active', decode);
  document.getElementById('btnIntentModeBuild').classList.toggle('intent-mode-active', !decode);
  document.getElementById('intentDecodePanel').classList.toggle('hidden', !decode);
  document.getElementById('intentBuildPanel').classList.toggle('hidden', decode);
}

// ── Decode ───────────────────────────────────────────

async function readCurrentTab() {
  const btn = document.getElementById('btnIntentCurrentTab');
  btn.disabled = true;
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.url) {
      document.getElementById('intentDecodeInput').value = tab.url;
      runDecode();
    }
  } finally {
    btn.disabled = false;
  }
}

function runDecode() {
  const input = document.getElementById('intentDecodeInput').value.trim();
  const container = document.getElementById('intentDecodeResult');
  if (!input) return;

  const parsed = parseIntentUrl(input);
  lastParsed = parsed;

  if (!parsed.semanticObject) {
    container.innerHTML =
      '<div class="inline-warning" role="status"><i class="fa-solid fa-triangle-exclamation"></i> ' +
      '<span>No Fiori intent found. The URL must contain a <strong>#SemanticObject-action</strong> hash.</span></div>';
    container.classList.remove('hidden');
    return;
  }

  renderDecodeResult(container, parsed);
}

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

function renderDecodeResult(container, parsed) {
  const { baseUrl, semanticObject, action, params } = parsed;

  const sapParams = params.filter((p) => p.key.startsWith('sap-'));
  const bizParams = params.filter((p) => !p.key.startsWith('sap-'));

  const hashOnly = buildHash(semanticObject, action, params);

  const paramRows = (list) =>
    list
      .map(
        (p) =>
          '<div class="intent-param-display-row">' +
          '<span class="intent-param-key-label">' +
          esc(p.key) +
          '</span>' +
          '<span class="intent-param-val-label">' +
          esc(p.value) +
          '</span>' +
          '<button class="btn btn-ghost btn-sm intent-copy-icon" data-copy="' +
          esc(p.value) +
          '" title="Copy value">' +
          '<i class="fa-solid fa-copy"></i></button>' +
          '</div>'
      )
      .join('');

  container.innerHTML =
    '<div class="card intent-result-card">' +
    '<div class="intent-result-intent">' +
    '<div class="intent-result-field">' +
    '<span class="intent-result-label">Semantic Object</span>' +
    '<span class="intent-result-value">' +
    esc(semanticObject) +
    '</span>' +
    '</div>' +
    '<span class="intent-result-dash">-</span>' +
    '<div class="intent-result-field">' +
    '<span class="intent-result-label">Action</span>' +
    '<span class="intent-result-value">' +
    (esc(action) || '<em>none</em>') +
    '</span>' +
    '</div>' +
    '</div>' +
    (bizParams.length
      ? '<div class="intent-result-section"><p class="section-label">Parameters</p>' +
        '<div class="intent-params-display">' +
        paramRows(bizParams) +
        '</div></div>'
      : '') +
    (sapParams.length
      ? '<div class="intent-result-section"><p class="section-label">SAP System Parameters</p>' +
        '<div class="intent-params-display">' +
        paramRows(sapParams) +
        '</div></div>'
      : '') +
    (baseUrl
      ? '<div class="intent-result-section"><p class="section-label">Base URL</p>' +
        '<div class="intent-base-url-row">' +
        '<span class="intent-base-url-text">' +
        esc(baseUrl) +
        '</span>' +
        '<button class="btn btn-ghost btn-sm intent-copy-icon" data-copy="' +
        esc(baseUrl) +
        '" title="Copy base URL">' +
        '<i class="fa-solid fa-copy"></i></button></div></div>'
      : '') +
    '<div class="intent-result-section"><p class="section-label">Hash URL</p>' +
    '<div class="intent-base-url-row">' +
    '<span class="intent-base-url-text">' +
    esc('#' + hashOnly) +
    '</span>' +
    '<button class="btn btn-ghost btn-sm intent-copy-icon" data-copy="' +
    esc('#' + hashOnly) +
    '" title="Copy hash URL">' +
    '<i class="fa-solid fa-copy"></i></button></div></div>' +
    '<div class="intent-result-actions">' +
    '<button id="btnIntentEditInBuilder" class="btn btn-primary btn-sm" title="Load into Build mode">' +
    '<i class="fa-solid fa-pen-to-square"></i> Edit in Builder</button>' +
    '</div>' +
    '</div>';

  container.classList.remove('hidden');
}

// ── Build ────────────────────────────────────────────

function addParamRow(key = '', value = '') {
  const list = document.getElementById('intentParamList');

  const row = document.createElement('div');
  row.className = 'intent-param-row';
  row.innerHTML =
    '<input type="text" class="field-input intent-param-key-input" placeholder="Key" value="' +
    esc(key) +
    '" autocomplete="off" spellcheck="false" aria-label="Parameter key"/>' +
    '<input type="text" class="field-input intent-param-val-input" placeholder="Value" value="' +
    esc(value) +
    '" autocomplete="off" spellcheck="false" aria-label="Parameter value"/>' +
    '<button type="button" class="btn btn-ghost btn-sm btn-remove-param" title="Remove row"><i class="fa-solid fa-xmark"></i></button>';
  list.appendChild(row);
}

function collectParams() {
  const params = [];
  document.querySelectorAll('#intentParamList .intent-param-row').forEach((row) => {
    const key = row.querySelector('.intent-param-key-input').value.trim();
    const value = row.querySelector('.intent-param-val-input').value.trim();
    if (key) params.push({ key, value });
  });
  return params;
}

function buildHash(semanticObject, action, params) {
  let hash = semanticObject;
  if (action) hash += '-' + action;
  const valid = params.filter((p) => p.key);
  if (valid.length) {
    hash +=
      '?' +
      valid.map((p) => encodeURIComponent(p.key) + '=' + encodeURIComponent(p.value)).join('&');
  }
  return hash;
}

function regenerate() {
  const obj = document.getElementById('intentBuildObject').value.trim();
  const act = document.getElementById('intentBuildAction').value.trim();
  const base = document.getElementById('intentBuildSystem').value.trim().replace(/\/$/, '');
  const resultCard = document.getElementById('intentBuildResult');
  const output = document.getElementById('intentBuiltUrl');

  if (!obj) {
    resultCard.classList.add('hidden');
    return;
  }

  const hash = buildHash(obj, act, collectParams());
  output.value = base ? base + '#' + hash : '#' + hash;
  resultCard.classList.remove('hidden');
}

function loadIntoBuildMode({ semanticObject, action, params, baseUrl }) {
  document.getElementById('intentBuildObject').value = semanticObject;
  document.getElementById('intentBuildAction').value = action;

  const list = document.getElementById('intentParamList');
  list.innerHTML = '';

  if (params.length) {
    params.forEach((p) => addParamRow(p.key, p.value));
  } else {
    addParamRow();
    addParamRow();
  }

  document.getElementById('intentBuildSystem').value = baseUrl || '';

  regenerate();
}

// ── Clipboard ─────────────────────────────────────────

function copyText(text) {
  navigator.clipboard
    .writeText(text)
    .then(() => {
      Toast.success('Copied to clipboard');
    })
    .catch(() => {
      const ta = Object.assign(document.createElement('textarea'), {
        value: text,
        style: 'position:fixed;opacity:0',
      });
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      Toast.success('Copied to clipboard');
    });
}
