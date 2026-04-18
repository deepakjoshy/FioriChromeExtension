/**
 * odatatester.js — Mini Postman for SAP OData services.
 */

import { STORAGE_KEYS } from './constants.js';
import { Toast } from './notification.js';
import { FioriCrypto } from './crypto.js';

let rawResponseBody = '';
let prettyResponseBody = '';

export function initODataTester() {
  loadSystems();
  setupMethodColor();
  setupRequestTabs();
  setupResponseTabs();
  setupFormatToggle();

  addKvRow('odataParamList');
  addKvRow('odataHeaderList');

  document.getElementById('odataMethod').addEventListener('change', setupMethodColor);

  document.getElementById('btnAddODataParam').addEventListener('click', () => addKvRow('odataParamList'));
  document.getElementById('btnAddODataHeader').addEventListener('click', () => addKvRow('odataHeaderList'));

  document.getElementById('btnODataSend').addEventListener('click', sendRequest);
  document.getElementById('odataPath').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') sendRequest();
  });

  document.getElementById('btnODataCopy').addEventListener('click', () => {
    const text = document.getElementById('odataResponseBody').textContent;
    navigator.clipboard.writeText(text).then(() => Toast.success('Copied to clipboard')).catch(() => {});
  });

  document.getElementById('btnODataCopyUrl').addEventListener('click', () => {
    const url = document.getElementById('odataFinalUrl').textContent;
    if (url) navigator.clipboard.writeText(url).then(() => Toast.success('Copied to clipboard')).catch(() => {});
  });
}

// ── Systems ───────────────────────────────────────────

async function loadSystems() {
  const select = document.getElementById('odataSystem');
  try {
    const result = await chrome.storage.local.get(STORAGE_KEYS.SETTINGS);
    const raw = result[STORAGE_KEYS.SETTINGS];
    if (!raw) return;
    const jsonStr = await FioriCrypto.decryptSettings(raw);
    const settings = JSON.parse(jsonStr);
    if (!Array.isArray(settings?.system)) return;
    settings.system.forEach((sys) => {
      if (!sys?.sys_id || !sys?.url) return;
      const opt = document.createElement('option');
      opt.value = sys.url.replace(/\/$/, '');
      opt.textContent = sys.sys_id;
      select.appendChild(opt);
    });
  } catch {
    // storage unavailable or decryption failed
  }
}

// ── Method colour ─────────────────────────────────────

function setupMethodColor() {
  const sel = document.getElementById('odataMethod');
  sel.dataset.method = sel.value;
}

// ── Request tabs ──────────────────────────────────────

function setupRequestTabs() {
  document.querySelectorAll('.odata-req-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.odata-req-tab').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.odata-req-panel').forEach((p) => p.classList.add('hidden'));
      btn.classList.add('active');
      document.getElementById(btn.dataset.panel).classList.remove('hidden');
    });
  });
}

// ── Response tabs ─────────────────────────────────────

function setupResponseTabs() {
  document.querySelectorAll('.odata-res-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.odata-res-tab').forEach((b) => b.classList.remove('active'));
      document.getElementById('odataResBody').classList.add('hidden');
      document.getElementById('odataResHeaders').classList.add('hidden');
      btn.classList.add('active');
      document.getElementById(btn.dataset.panel).classList.remove('hidden');
    });
  });
}

// ── Pretty / Raw toggle ───────────────────────────────

function setupFormatToggle() {
  document.querySelectorAll('.odata-format-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.odata-format-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById('odataResponseBody').textContent =
        btn.dataset.fmt === 'pretty' ? prettyResponseBody : rawResponseBody;
    });
  });
}

// ── Key-value rows ────────────────────────────────────

function addKvRow(listId) {
  const list = document.getElementById(listId);
  const row = document.createElement('div');
  row.className = 'odata-kv-row';
  row.innerHTML =
    '<input type="text" class="field-input odata-kv-key" placeholder="Key" autocomplete="off" spellcheck="false" />' +
    '<input type="text" class="field-input odata-kv-val" placeholder="Value" autocomplete="off" spellcheck="false" />' +
    '<button type="button" class="btn btn-ghost btn-sm odata-kv-remove" title="Remove"><i class="fa-solid fa-xmark"></i></button>';
  row.querySelector('.odata-kv-remove').addEventListener('click', () => row.remove());
  list.appendChild(row);
}

function collectKvRows(listId) {
  const pairs = {};
  document.querySelectorAll(`#${listId} .odata-kv-row`).forEach((row) => {
    const key = row.querySelector('.odata-kv-key').value.trim();
    const val = row.querySelector('.odata-kv-val').value.trim();
    if (key) pairs[key] = val;
  });
  return pairs;
}

// ── Build URL ─────────────────────────────────────────

function buildUrl() {
  const base = document.getElementById('odataSystem').value;
  const path = document.getElementById('odataPath').value.trim();
  if (!base || !path) return null;

  try {
    const cleanPath = path.startsWith('/') ? path : '/' + path;
    const url = new URL(base + cleanPath);
    const params = collectKvRows('odataParamList');
    Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
    if (!url.searchParams.has('$format')) url.searchParams.set('$format', 'json');
    return url.toString();
  } catch {
    return null;
  }
}

// ── Send ──────────────────────────────────────────────

async function sendRequest() {
  const url = buildUrl();
  if (!url) { Toast.error('Select a system and enter a valid OData path'); return; }

  const method = document.getElementById('odataMethod').value;
  const customHeaders = collectKvRows('odataHeaderList');
  const body = method !== 'GET' && method !== 'DELETE'
    ? document.getElementById('odataBody').value.trim()
    : null;

  document.getElementById('odataFinalUrl').textContent = url;
  document.getElementById('odataResult').classList.remove('hidden');

  // Reset response panels to Body tab
  document.querySelectorAll('.odata-res-tab').forEach((b) => b.classList.remove('active'));
  document.querySelector('.odata-res-tab[data-panel="odataResBody"]').classList.add('active');
  document.getElementById('odataResBody').classList.remove('hidden');
  document.getElementById('odataResHeaders').classList.add('hidden');

  // Reset format toggle to Pretty
  document.querySelectorAll('.odata-format-btn').forEach((b) => b.classList.remove('active'));
  document.querySelector('.odata-format-btn[data-fmt="pretty"]').classList.add('active');

  document.getElementById('odataStatusBadge').textContent = '…';
  document.getElementById('odataStatusBadge').className = 'odata-status-badge';
  document.getElementById('odataStatusText').textContent = '';
  document.getElementById('odataLatency').textContent = '';
  document.getElementById('odataSize').textContent = '';
  document.getElementById('odataResponseBody').textContent = 'Sending…';
  document.getElementById('odataResponseHeaders').innerHTML = '';

  const btn = document.getElementById('btnODataSend');
  btn.disabled = true;

  try {
    const response = await chrome.runtime.sendMessage({
      message: 'ODataRequest', url, method, headers: customHeaders, body,
    });
    renderResult(response);
  } catch (err) {
    renderResult({ ok: false, error: err.message });
  } finally {
    btn.disabled = false;
  }
}

// ── Render result ─────────────────────────────────────

function renderResult({ ok, status, statusText, latency, body, headers, error }) {
  const badge  = document.getElementById('odataStatusBadge');
  const stText = document.getElementById('odataStatusText');
  const latEl  = document.getElementById('odataLatency');
  const sizeEl = document.getElementById('odataSize');
  const bodyEl = document.getElementById('odataResponseBody');

  if (!status && error) {
    badge.textContent = 'Error';
    badge.className = 'odata-status-badge odata-status-error';
    stText.textContent = '';
    latEl.textContent = latency ? latency + ' ms' : '';
    rawResponseBody = error;
    prettyResponseBody = error;
    bodyEl.textContent = error;
    return;
  }

  badge.textContent = status;
  badge.className = 'odata-status-badge ' + (ok ? 'odata-status-ok' : 'odata-status-error');
  stText.textContent = statusText || '';
  latEl.textContent = latency + ' ms';

  rawResponseBody = body || '';
  const sizeKb = (new TextEncoder().encode(rawResponseBody).length / 1024).toFixed(1);
  sizeEl.textContent = sizeKb + ' KB';

  try {
    prettyResponseBody = JSON.stringify(JSON.parse(rawResponseBody), null, 2);
  } catch {
    prettyResponseBody = rawResponseBody;
  }
  bodyEl.textContent = prettyResponseBody;

  // Response headers table
  const tbody = document.getElementById('odataResponseHeaders');
  tbody.innerHTML = '';
  if (headers) {
    Object.entries(headers).sort(([a], [b]) => a.localeCompare(b)).forEach(([key, val]) => {
      const tr = document.createElement('tr');
      tr.innerHTML =
        '<td class="odata-hdr-key">' + key + '</td>' +
        '<td class="odata-hdr-val">' + val + '</td>';
      tbody.appendChild(tr);
    });
  }
}
