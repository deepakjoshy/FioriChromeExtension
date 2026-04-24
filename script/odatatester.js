/**
 * odatatester.js — Mini Postman for SAP OData services.
 */

import { STORAGE_KEYS, ODATA_HISTORY_LIMIT } from './constants.js';
import { Toast } from './notification.js';
import { FioriCrypto } from './crypto.js';

let rawResponseBody = '';
let prettyResponseBody = '';
let storeCache = { saved: [], history: [] };

export function initODataTester() {
  loadSystems();
  loadStore();
  setupMethodColor();
  setupRequestTabs();
  setupResponseTabs();
  setupFormatToggle();
  setupToolbar();
  setupSavePopover();
  setupLoadPopover();
  setupQueryHelper();
  setupBatch();
  setupGlobalDismissers();

  addKvRow('odataParamList');
  addKvRow('odataHeaderList');

  document.getElementById('odataMethod').addEventListener('change', setupMethodColor);
  document.getElementById('odataSystem').addEventListener('change', updateBaseUrlDisplay);

  document.getElementById('btnAddODataParam').addEventListener('click', () => addKvRow('odataParamList'));
  document.getElementById('btnAddODataHeader').addEventListener('click', () => addKvRow('odataHeaderList'));

  document.getElementById('btnODataSend').addEventListener('click', () => sendRequest());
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
      const origin = extractOrigin(sys.url);
      if (!origin) return;
      const opt = document.createElement('option');
      opt.value = origin;
      opt.textContent = sys.sys_id;
      select.appendChild(opt);
    });
  } catch {
    // storage unavailable or decryption failed
  }
}

function extractOrigin(rawUrl) {
  try {
    return new URL(rawUrl).origin;
  } catch {
    // Fallback for inputs that might be missing a scheme
    try { return new URL('https://' + rawUrl).origin; }
    catch { return ''; }
  }
}

function updateBaseUrlDisplay() {
  const select = document.getElementById('odataSystem');
  const display = document.getElementById('odataBaseUrl');
  const url = select.value;
  if (!url) {
    display.classList.add('hidden');
    display.textContent = '';
    display.title = '';
    return;
  }
  display.classList.remove('hidden');
  display.textContent = url;
  display.title = url;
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

function addKvRow(listId, key = '', val = '') {
  const list = document.getElementById(listId);
  const row = document.createElement('div');
  row.className = 'odata-kv-row';
  row.innerHTML =
    '<input type="text" class="field-input odata-kv-key" placeholder="Key" autocomplete="off" spellcheck="false" />' +
    '<input type="text" class="field-input odata-kv-val" placeholder="Value" autocomplete="off" spellcheck="false" />' +
    '<button type="button" class="btn btn-ghost btn-sm odata-kv-remove" title="Remove"><i class="fa-solid fa-xmark"></i></button>';
  row.querySelector('.odata-kv-key').value = key;
  row.querySelector('.odata-kv-val').value = val;
  row.querySelector('.odata-kv-remove').addEventListener('click', () => row.remove());
  list.appendChild(row);
  return row;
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

function clearKvList(listId) {
  document.getElementById(listId).innerHTML = '';
}

// ── Build URL ─────────────────────────────────────────

function buildUrl(overridePath) {
  const base = document.getElementById('odataSystem').value;
  const path = (overridePath !== undefined ? overridePath : document.getElementById('odataPath').value).trim();
  if (!base || !path) return null;

  try {
    const cleanPath = path.startsWith('/') ? path : '/' + path;
    const url = new URL(base + cleanPath);
    const params = collectKvRows('odataParamList');
    Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
    applyFormatToUrl(url);
    return url.toString();
  } catch {
    return null;
  }
}

function applyFormatToUrl(url) {
  const fmt = document.getElementById('odataFormat').value;
  if (fmt === 'json' && !url.searchParams.has('$format')) url.searchParams.set('$format', 'json');
  else if (fmt === 'xml' && !url.searchParams.has('$format')) url.searchParams.set('$format', 'xml');
  // 'auto' — leave as user wrote it
}

function acceptHeaderForFormat() {
  const fmt = document.getElementById('odataFormat').value;
  if (fmt === 'json') return 'application/json';
  if (fmt === 'xml') return 'application/xml';
  return null;
}

// ── Send (single request) ─────────────────────────────

async function sendRequest(opts = {}) {
  const url = opts.url || buildUrl();
  if (!url) { Toast.error('Select a system and enter a valid OData path'); return null; }

  const method = opts.method || document.getElementById('odataMethod').value;
  const customHeaders = { ...collectKvRows('odataHeaderList'), ...(opts.headers || {}) };

  const accept = acceptHeaderForFormat();
  if (accept && !Object.keys(customHeaders).some((k) => k.toLowerCase() === 'accept')) {
    customHeaders['Accept'] = accept;
  }

  const body = opts.body !== undefined
    ? opts.body
    : (method !== 'GET' && method !== 'DELETE' ? document.getElementById('odataBody').value.trim() : null);

  beforeSendUI(url);
  const btn = document.getElementById('btnODataSend');
  btn.disabled = true;

  let response;
  try {
    response = await chrome.runtime.sendMessage({
      message: 'ODataRequest', url, method, headers: customHeaders, body,
    });
    renderResult(response);
    if (!opts.skipHistory) recordHistory(snapshotRequest({ url, method, body, headers: customHeaders }), response);
  } catch (err) {
    response = { ok: false, error: err.message };
    renderResult(response);
  } finally {
    btn.disabled = false;
  }
  return response;
}

function beforeSendUI(url) {
  document.getElementById('odataFinalUrl').textContent = url;
  document.getElementById('odataResult').classList.remove('hidden');

  document.querySelectorAll('.odata-res-tab').forEach((b) => b.classList.remove('active'));
  document.querySelector('.odata-res-tab[data-panel="odataResBody"]').classList.add('active');
  document.getElementById('odataResBody').classList.remove('hidden');
  document.getElementById('odataResHeaders').classList.add('hidden');

  document.querySelectorAll('.odata-format-btn').forEach((b) => b.classList.remove('active'));
  document.querySelector('.odata-format-btn[data-fmt="pretty"]').classList.add('active');

  document.getElementById('odataStatusBadge').textContent = '…';
  document.getElementById('odataStatusBadge').className = 'odata-status-badge';
  document.getElementById('odataStatusText').textContent = '';
  document.getElementById('odataLatency').textContent = '';
  document.getElementById('odataSize').textContent = '';
  document.getElementById('odataResponseBody').textContent = 'Sending…';
  document.getElementById('odataResponseHeaders').innerHTML = '';
}

// ── Render result ─────────────────────────────────────

function renderResult(response) {
  const badge  = document.getElementById('odataStatusBadge');
  const stText = document.getElementById('odataStatusText');
  const latEl  = document.getElementById('odataLatency');
  const sizeEl = document.getElementById('odataSize');
  const bodyEl = document.getElementById('odataResponseBody');

  if (!response || typeof response !== 'object') {
    badge.textContent = 'Error';
    badge.className = 'odata-status-badge odata-status-error';
    stText.textContent = '';
    latEl.textContent = '';
    sizeEl.textContent = '';
    const dump = 'No response from background. Try reloading the extension at chrome://extensions.';
    rawResponseBody = dump;
    prettyResponseBody = dump;
    bodyEl.textContent = dump;
    return;
  }

  const { ok, status, statusText, latency, body, headers, error } = response;

  if (!status && error) {
    badge.textContent = 'Error';
    badge.className = 'odata-status-badge odata-status-error';
    stText.textContent = '';
    latEl.textContent = latency ? latency + ' ms' : '';
    sizeEl.textContent = '';
    rawResponseBody = error;
    prettyResponseBody = error;
    bodyEl.textContent = error;
    return;
  }

  badge.textContent = status != null ? status : '?';
  badge.className = 'odata-status-badge ' + (ok ? 'odata-status-ok' : 'odata-status-error');
  stText.textContent = statusText || '';
  latEl.textContent = latency != null ? latency + ' ms' : '';

  rawResponseBody = body || '';
  const sizeKb = (new TextEncoder().encode(rawResponseBody).length / 1024).toFixed(1);
  sizeEl.textContent = sizeKb + ' KB';

  prettyResponseBody = prettyPrint(rawResponseBody, headers);
  bodyEl.textContent = prettyResponseBody;

  const tbody = document.getElementById('odataResponseHeaders');
  tbody.innerHTML = '';
  if (headers) {
    Object.entries(headers).sort(([a], [b]) => a.localeCompare(b)).forEach(([key, val]) => {
      const tr = document.createElement('tr');
      tr.innerHTML =
        '<td class="odata-hdr-key">' + escapeHtml(key) + '</td>' +
        '<td class="odata-hdr-val">' + escapeHtml(val) + '</td>';
      tbody.appendChild(tr);
    });
  }
}

function prettyPrint(text, headers) {
  if (!text) return '';
  const ct = headers && (headers['content-type'] || headers['Content-Type']) || '';
  const looksJson = /json/i.test(ct) || text.trim().startsWith('{') || text.trim().startsWith('[');
  if (looksJson) {
    try { return JSON.stringify(JSON.parse(text), null, 2); } catch { /* fall through */ }
  }
  const looksXml = /xml/i.test(ct) || text.trim().startsWith('<');
  if (looksXml) {
    try { return prettyXml(text); } catch { /* fall through */ }
  }
  return text;
}

function prettyXml(xml) {
  const PADDING = '  ';
  const reg = /(>)(<)(\/*)/g;
  const cleaned = xml.replace(reg, '$1\n$2$3').replace(/^\s*\n/gm, '');
  let pad = 0;
  return cleaned.split('\n').map((line) => {
    let indent = 0;
    if (/^<\/[^>]+>/.test(line.trim())) { pad = Math.max(pad - 1, 0); }
    else if (/^<[^!?][^>]*[^/]>$/.test(line.trim())) { indent = 1; }
    const out = PADDING.repeat(pad) + line.trim();
    pad += indent;
    return out;
  }).join('\n');
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) =>
    ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
}

// ── Toolbar wiring ────────────────────────────────────

function setupToolbar() {
  document.getElementById('btnODataMetadata').addEventListener('click', () => quickAction('metadata'));
  document.getElementById('btnODataCsrf').addEventListener('click', () => quickAction('csrf'));
  document.getElementById('btnODataServiceRoot').addEventListener('click', () => quickAction('root'));
  document.getElementById('btnODataClear').addEventListener('click', clearAll);
}

function getServiceRoot() {
  const path = document.getElementById('odataPath').value.trim();
  if (!path) return null;
  const noQuery = path.split('?')[0];
  // Trim everything after /sap/opu/odata/<ns>/<SVC>
  const m = noQuery.match(/^(.*\/sap\/opu\/odata\/[^/]+\/[^/]+)(\/.*)?$/);
  if (m) return m[1];
  const idx = noQuery.replace(/\/$/, '').lastIndexOf('/');
  if (idx > 0) return noQuery.slice(0, idx);
  return noQuery;
}

async function quickAction(kind) {
  const base = document.getElementById('odataSystem').value;
  if (!base) { Toast.error('Select a system first'); return; }
  const root = getServiceRoot();
  if (!root) { Toast.error('Enter a service path first'); return; }

  if (kind === 'metadata') {
    const url = base + (root.startsWith('/') ? root : '/' + root) + '/$metadata';
    await sendRequest({ url, method: 'GET' });
    return;
  }
  if (kind === 'root') {
    const url = base + (root.startsWith('/') ? root : '/' + root) + '/';
    await sendRequest({ url, method: 'GET' });
    return;
  }
  if (kind === 'csrf') {
    const url = base + (root.startsWith('/') ? root : '/' + root) + '/';
    const response = await sendRequest({ url, method: 'GET', headers: { 'X-CSRF-Token': 'Fetch' }, skipHistory: true });
    const headers = response?.headers || {};
    const token = headers['x-csrf-token'] || headers['X-CSRF-Token'] || '';
    if (token && token.toLowerCase() !== 'unsafe') {
      Toast.success('CSRF token copied: ' + token, 6000);
      navigator.clipboard.writeText(token).catch(() => {});
    } else {
      Toast.warning('No CSRF token in response — server may not require one');
    }
  }
}

function clearAll() {
  document.getElementById('odataMethod').value = 'GET';
  setupMethodColor();
  document.getElementById('odataPath').value = '';
  document.getElementById('odataBody').value = '';
  document.getElementById('odataBatchInput').value = '';
  clearKvList('odataParamList');
  clearKvList('odataHeaderList');
  addKvRow('odataParamList');
  addKvRow('odataHeaderList');
  document.getElementById('odataFormat').value = 'auto';
  document.getElementById('odataResult').classList.add('hidden');
  rawResponseBody = '';
  prettyResponseBody = '';
  Toast.info('Cleared');
}

// ── Save / Load store ─────────────────────────────────

async function loadStore() {
  try {
    const r = await chrome.storage.local.get(STORAGE_KEYS.ODATA_TESTER);
    const data = r[STORAGE_KEYS.ODATA_TESTER];
    if (data && typeof data === 'object') {
      storeCache.saved = Array.isArray(data.saved) ? data.saved : [];
      storeCache.history = Array.isArray(data.history) ? data.history : [];
    }
  } catch { /* ignore */ }
}

async function persistStore() {
  try {
    await chrome.storage.local.set({ [STORAGE_KEYS.ODATA_TESTER]: storeCache });
  } catch (err) {
    Toast.error('Could not persist: ' + err.message);
  }
}

function snapshotRequest(extra) {
  const sysSel = document.getElementById('odataSystem');
  return {
    systemUrl: sysSel.value,
    systemLabel: sysSel.options[sysSel.selectedIndex]?.textContent || '',
    method: document.getElementById('odataMethod').value,
    path: document.getElementById('odataPath').value,
    params: collectKvRows('odataParamList'),
    headers: collectKvRows('odataHeaderList'),
    body: document.getElementById('odataBody').value,
    format: document.getElementById('odataFormat').value,
    batch: document.getElementById('odataBatchInput').value,
    ...(extra || {}),
  };
}

function applyRequest(req) {
  if (!req) return;

  const sysSel = document.getElementById('odataSystem');
  const targetOrigin = extractOrigin(req.systemUrl || '');
  let matched = false;
  Array.from(sysSel.options).forEach((opt) => {
    if (opt.value && opt.value === targetOrigin) { sysSel.value = opt.value; matched = true; }
  });
  if (!matched && req.systemUrl) {
    Toast.warning('System not found — pick a system to send');
    sysSel.value = '';
  }
  updateBaseUrlDisplay();

  document.getElementById('odataMethod').value = req.method || 'GET';
  setupMethodColor();
  document.getElementById('odataPath').value = req.path || '';
  document.getElementById('odataBody').value = req.body || '';
  document.getElementById('odataBatchInput').value = req.batch || '';
  document.getElementById('odataFormat').value = req.format || 'auto';

  clearKvList('odataParamList');
  Object.entries(req.params || {}).forEach(([k, v]) => addKvRow('odataParamList', k, v));
  if (Object.keys(req.params || {}).length === 0) addKvRow('odataParamList');

  clearKvList('odataHeaderList');
  Object.entries(req.headers || {}).forEach(([k, v]) => addKvRow('odataHeaderList', k, v));
  if (Object.keys(req.headers || {}).length === 0) addKvRow('odataHeaderList');
}

function recordHistory(req, response) {
  const entry = {
    ts: Date.now(),
    request: req,
    status: response?.status || null,
    ok: !!response?.ok,
  };
  storeCache.history.unshift(entry);
  if (storeCache.history.length > ODATA_HISTORY_LIMIT) {
    storeCache.history.length = ODATA_HISTORY_LIMIT;
  }
  persistStore();
  renderHistoryList();
}

// ── Save popover ──────────────────────────────────────

function setupSavePopover() {
  const popover = document.getElementById('odataSavePopover');
  const input = document.getElementById('odataSaveName');

  document.getElementById('btnODataSave').addEventListener('click', (e) => {
    e.stopPropagation();
    closeAllPopovers(popover);
    popover.classList.toggle('hidden');
    if (!popover.classList.contains('hidden')) {
      input.value = suggestSaveName();
      input.focus();
      input.select();
    }
  });

  document.getElementById('btnODataSaveCancel').addEventListener('click', () => popover.classList.add('hidden'));
  document.getElementById('btnODataSaveConfirm').addEventListener('click', confirmSave);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') confirmSave();
    if (e.key === 'Escape') popover.classList.add('hidden');
  });
}

function suggestSaveName() {
  const method = document.getElementById('odataMethod').value;
  const path = document.getElementById('odataPath').value.trim();
  if (!path) return method;
  const last = path.split('?')[0].split('/').filter(Boolean).pop() || path;
  return method + ' ' + last;
}

function confirmSave() {
  const input = document.getElementById('odataSaveName');
  const name = input.value.trim();
  if (!name) { Toast.error('Enter a name'); input.focus(); return; }

  const path = document.getElementById('odataPath').value.trim();
  if (!path) { Toast.error('Nothing to save — enter a path'); return; }

  // Replace if name already exists
  storeCache.saved = storeCache.saved.filter((s) => s.name !== name);
  storeCache.saved.unshift({
    id: Date.now().toString(36),
    name,
    createdAt: Date.now(),
    request: snapshotRequest(),
  });
  persistStore();
  renderSavedList();
  document.getElementById('odataSavePopover').classList.add('hidden');
  Toast.success('Saved "' + name + '"');
}

// ── Load popover ──────────────────────────────────────

function setupLoadPopover() {
  const popover = document.getElementById('odataLoadPopover');

  document.getElementById('btnODataLoad').addEventListener('click', (e) => {
    e.stopPropagation();
    closeAllPopovers(popover);
    popover.classList.toggle('hidden');
    if (!popover.classList.contains('hidden')) {
      renderSavedList();
      renderHistoryList();
    }
  });

  document.querySelectorAll('.odata-load-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.odata-load-tab').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.odata-load-panel').forEach((p) => p.classList.add('hidden'));
      btn.classList.add('active');
      document.getElementById(btn.dataset.panel).classList.remove('hidden');
    });
  });

  document.getElementById('btnODataClearHistory').addEventListener('click', () => {
    if (storeCache.history.length === 0) { Toast.info('History already empty'); return; }
    storeCache.history = [];
    persistStore();
    renderHistoryList();
    Toast.success('History cleared');
  });
}

function renderSavedList() {
  const list = document.getElementById('odataSavedList');
  const empty = document.getElementById('odataSavedEmpty');
  list.innerHTML = '';
  if (storeCache.saved.length === 0) {
    empty.classList.remove('hidden');
    return;
  }
  empty.classList.add('hidden');
  storeCache.saved.forEach((entry) => {
    const row = document.createElement('div');
    row.className = 'odata-load-row';
    row.innerHTML =
      '<span class="odata-load-method odata-load-method-' + (entry.request.method || 'GET') + '">' +
        escapeHtml(entry.request.method || 'GET') + '</span>' +
      '<span class="odata-load-name" title="' + escapeHtml(entry.request.path || '') + '">' +
        escapeHtml(entry.name) + '</span>' +
      '<button class="btn btn-ghost btn-xs odata-load-rename" title="Rename"><i class="fa-solid fa-pen"></i></button>' +
      '<button class="btn btn-ghost btn-xs odata-load-delete" title="Delete"><i class="fa-solid fa-trash"></i></button>';

    row.querySelector('.odata-load-name').addEventListener('click', () => {
      applyRequest(entry.request);
      document.getElementById('odataLoadPopover').classList.add('hidden');
      Toast.success('Loaded "' + entry.name + '"');
    });
    row.querySelector('.odata-load-rename').addEventListener('click', (e) => {
      e.stopPropagation();
      const next = prompt('Rename request', entry.name);
      if (next && next.trim()) {
        entry.name = next.trim();
        persistStore();
        renderSavedList();
      }
    });
    row.querySelector('.odata-load-delete').addEventListener('click', (e) => {
      e.stopPropagation();
      if (!confirm('Delete "' + entry.name + '"?')) return;
      storeCache.saved = storeCache.saved.filter((s) => s.id !== entry.id);
      persistStore();
      renderSavedList();
    });

    list.appendChild(row);
  });
}

function renderHistoryList() {
  const list = document.getElementById('odataHistoryList');
  const empty = document.getElementById('odataHistoryEmpty');
  list.innerHTML = '';
  if (storeCache.history.length === 0) {
    empty.classList.remove('hidden');
    return;
  }
  empty.classList.add('hidden');
  storeCache.history.forEach((entry, idx) => {
    const r = entry.request || {};
    const row = document.createElement('div');
    row.className = 'odata-load-row';
    const time = new Date(entry.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const statusClass = entry.ok ? 'odata-load-status-ok' : 'odata-load-status-err';
    row.innerHTML =
      '<span class="odata-load-method odata-load-method-' + (r.method || 'GET') + '">' +
        escapeHtml(r.method || 'GET') + '</span>' +
      '<span class="odata-load-name" title="' + escapeHtml(r.path || '') + '">' +
        escapeHtml(r.path || '(no path)') + '</span>' +
      '<span class="odata-load-status ' + statusClass + '">' + (entry.status || '—') + '</span>' +
      '<span class="odata-load-time">' + time + '</span>' +
      '<button class="btn btn-ghost btn-xs odata-load-delete" title="Remove"><i class="fa-solid fa-xmark"></i></button>';

    row.querySelector('.odata-load-name').addEventListener('click', () => {
      applyRequest(r);
      document.getElementById('odataLoadPopover').classList.add('hidden');
    });
    row.querySelector('.odata-load-delete').addEventListener('click', (e) => {
      e.stopPropagation();
      storeCache.history.splice(idx, 1);
      persistStore();
      renderHistoryList();
    });
    list.appendChild(row);
  });
}

// ── Query helper ──────────────────────────────────────

function setupQueryHelper() {
  const popover = document.getElementById('odataQueryPopover');

  document.getElementById('btnODataQueryHelper').addEventListener('click', (e) => {
    e.stopPropagation();
    closeAllPopovers(popover);
    popover.classList.toggle('hidden');
    if (!popover.classList.contains('hidden')) {
      // Pre-fill from existing params
      const params = collectKvRows('odataParamList');
      popover.querySelectorAll('[data-query]').forEach((el) => {
        const k = el.dataset.query;
        el.value = params[k] || '';
      });
    }
  });

  document.getElementById('btnODataQueryCancel').addEventListener('click', () => popover.classList.add('hidden'));
  document.getElementById('btnODataQueryApply').addEventListener('click', () => {
    const updates = {};
    popover.querySelectorAll('[data-query]').forEach((el) => {
      const v = el.value.trim();
      if (v) updates[el.dataset.query] = v;
    });

    // Merge with existing params: replace any matching $-keys, add new
    const existing = collectKvRows('odataParamList');
    const queryKeys = ['$top','$skip','$select','$expand','$filter','$orderby','$search','$inlinecount','$count'];
    queryKeys.forEach((k) => { delete existing[k]; });
    const merged = { ...existing, ...updates };

    clearKvList('odataParamList');
    Object.entries(merged).forEach(([k, v]) => addKvRow('odataParamList', k, v));
    if (Object.keys(merged).length === 0) addKvRow('odataParamList');

    popover.classList.add('hidden');
    Toast.success('Applied query options');
  });
}

// ── Batch ─────────────────────────────────────────────

function setupBatch() {
  document.getElementById('btnODataBatchSend').addEventListener('click', sendBatch);
}

function parseBatchInput(text) {
  const blocks = text.split(/^\s*---\s*$/m).map((b) => b.trim()).filter(Boolean);
  const ops = [];
  for (const block of blocks) {
    const lines = block.split(/\r?\n/);
    const first = (lines.shift() || '').trim();
    const m = first.match(/^(GET|POST|PUT|PATCH|DELETE|MERGE)\s+(\S+)$/i);
    if (!m) throw new Error('Bad operation line: "' + first + '"');
    const method = m[1].toUpperCase();
    const path = m[2];

    // Header lines until blank line; everything after blank = body
    const headers = {};
    let i = 0;
    for (; i < lines.length; i++) {
      const ln = lines[i];
      if (!ln.trim()) { i++; break; }
      const hm = ln.match(/^([^:]+):\s*(.*)$/);
      if (!hm) throw new Error('Bad header line: "' + ln + '"');
      headers[hm[1].trim()] = hm[2].trim();
    }
    const body = lines.slice(i).join('\n').trim();
    ops.push({ method, path, headers, body });
  }
  return ops;
}

function buildBatchPayload(ops, boundary) {
  const parts = [];
  let csIdx = 1;
  for (const op of ops) {
    if (op.method === 'GET') {
      parts.push(
        '--' + boundary + '\r\n' +
        'Content-Type: application/http\r\n' +
        'Content-Transfer-Encoding: binary\r\n\r\n' +
        op.method + ' ' + op.path + ' HTTP/1.1\r\n' +
        Object.entries(op.headers).map(([k, v]) => k + ': ' + v).join('\r\n') +
        (Object.keys(op.headers).length ? '\r\n' : '') +
        '\r\n'
      );
    } else {
      const csBoundary = 'changeset_' + Math.random().toString(36).slice(2);
      let inner =
        '--' + csBoundary + '\r\n' +
        'Content-Type: application/http\r\n' +
        'Content-Transfer-Encoding: binary\r\n' +
        'Content-ID: ' + (csIdx++) + '\r\n\r\n' +
        op.method + ' ' + op.path + ' HTTP/1.1\r\n';
      const hdrs = { 'Content-Type': 'application/json', ...op.headers };
      inner += Object.entries(hdrs).map(([k, v]) => k + ': ' + v).join('\r\n') + '\r\n\r\n';
      if (op.body) inner += op.body + '\r\n';
      inner += '--' + csBoundary + '--\r\n';

      parts.push(
        '--' + boundary + '\r\n' +
        'Content-Type: multipart/mixed; boundary=' + csBoundary + '\r\n\r\n' +
        inner
      );
    }
  }
  parts.push('--' + boundary + '--\r\n');
  return parts.join('');
}

async function sendBatch() {
  const base = document.getElementById('odataSystem').value;
  if (!base) { Toast.error('Select a system first'); return; }
  const root = getServiceRoot();
  if (!root) { Toast.error('Enter a service path first'); return; }

  const text = document.getElementById('odataBatchInput').value.trim();
  if (!text) { Toast.error('Enter at least one batch operation'); return; }

  let ops;
  try { ops = parseBatchInput(text); }
  catch (err) { Toast.error('Batch parse error: ' + err.message); return; }
  if (ops.length === 0) { Toast.error('No operations parsed'); return; }

  const boundary = 'batch_' + Math.random().toString(36).slice(2);
  const body = buildBatchPayload(ops, boundary);
  const url = base + (root.startsWith('/') ? root : '/' + root) + '/$batch';
  const headers = {
    'Content-Type': 'multipart/mixed; boundary=' + boundary,
    'Accept': 'multipart/mixed',
  };

  await sendRequest({ url, method: 'POST', body, headers });
}

// ── Popover dismissal ─────────────────────────────────

function setupGlobalDismissers() {
  document.addEventListener('click', (e) => {
    document.querySelectorAll('.odata-popover').forEach((pop) => {
      if (pop.classList.contains('hidden')) return;
      if (pop.contains(e.target)) return;
      // Don't close if clicking the toggle button itself
      const toggles = ['btnODataSave', 'btnODataLoad', 'btnODataQueryHelper'];
      if (toggles.some((id) => document.getElementById(id)?.contains(e.target))) return;
      pop.classList.add('hidden');
    });
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    document.querySelectorAll('.odata-popover').forEach((pop) => pop.classList.add('hidden'));
  });
}

function closeAllPopovers(except) {
  document.querySelectorAll('.odata-popover').forEach((pop) => {
    if (pop !== except) pop.classList.add('hidden');
  });
}
