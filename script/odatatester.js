/**
 * odatatester.js — Mini Postman for SAP OData services.
 */

import { STORAGE_KEYS, ODATA_HISTORY_LIMIT } from './constants.js';
import { Toast } from './notification.js';
import { FioriCrypto } from './crypto.js';
import { AutoLoginModule } from './autologin.js';
import { openModal, closeModal } from './modal.js';
import { getOrFetchMetadata, getCachedEntitySetNames } from './odata/metadata-cache.js';
import { initEntityNavigator, openEntityNavigator } from './odata/entity-navigator.js';

let rawResponseBody = '';
let prettyResponseBody = '';
let prettyResponseHtml = '';
let rawResponseHtml = '';
const storeCache = { saved: [], history: [] };
let draftTimer = null;

// Env vars: { "<origin>": { var: val }, "__global": { var: val } }
let envVars = { __global: {} };
// Monotonic request ID + the one currently in flight (for Cancel)
let nextRequestId = 1;
let activeRequestId = null;
export function initODataTester() {
  initializeODataTesterData();
  setupDirectUrlToggle();
  setupMethodColor();
  setupRequestTabs();
  setupResponseTabs();
  setupFormatToggle();
  setupToolbar();
  setupSavePopover();
  setupLoadPopover();
  setupQueryHelper();
  setupGlobalDismissers();
  setupTabBadges();
  setupKeyboardShortcuts();
  setupTemplates();
  setupExportImport();
  setupCancelButton();
  setupEnvModal();
  setupResponseSearch();
  setupCopyAs();
  setupMetadataAutocomplete();
  setupImportModal();
  setupAuthTab();
  setupPrettifyBody();
  setupFilterBuilder();
  initEntityNavigator({ onApply: applyNavigatorResult });

  addKvRow('odataParamList');
  addKvRow('odataHeaderList');

  document.getElementById('odataMethod').addEventListener('change', () => {
    setupMethodColor();
    autoSwitchBodyTab();
    updateUrlPreview();
    scheduleDraftSave();
  });
  document.getElementById('odataSystem').addEventListener('change', () => {
    updateBaseUrlDisplay();
    updateUrlPreview();
    scheduleDraftSave();
    refreshPathSuggestions();
  });
  document.getElementById('odataFullUrl').addEventListener('input', () => {
    updateUrlPreview();
    scheduleDraftSave();
  });
  document.getElementById('odataPath').addEventListener('input', updateUrlPreview);
  document.getElementById('odataParamList').addEventListener('input', updateUrlPreview);
  document.getElementById('odataBody').addEventListener('input', updateBodyCount);

  document
    .getElementById('btnAddODataParam')
    .addEventListener('click', () => addKvRow('odataParamList'));
  document
    .getElementById('btnAddODataHeader')
    .addEventListener('click', () => addKvRow('odataHeaderList'));

  document.getElementById('btnODataSend').addEventListener('click', () => sendRequest());
  document.getElementById('odataPath').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') sendRequest();
  });

  document.getElementById('btnODataCopy').addEventListener('click', () => {
    const text = document.getElementById('odataResponseBody').textContent;
    const btn = document.getElementById('btnODataCopy');
    navigator.clipboard
      .writeText(text)
      .then(() => {
        btn.innerHTML = '<i class="fa-solid fa-check"></i> Copied';
        setTimeout(() => {
          btn.innerHTML = '<i class="fa-solid fa-copy"></i> Copy';
        }, 2000);
      })
      .catch(() => {});
  });

  document.getElementById('btnODataCopyUrl').addEventListener('click', () => {
    const url = document.getElementById('odataFinalUrl').textContent;
    if (url)
      navigator.clipboard
        .writeText(url)
        .then(() => Toast.success('Copied to clipboard'))
        .catch(() => {});
  });

  // Auto-save draft on path/body/method changes
  setupAutosaveDraft();
}

async function initializeODataTesterData() {
  // Load systems first so draft restore can reliably match a saved system origin.
  await loadSystems();
  await Promise.all([loadStore(), loadEnvVars()]);
  await loadDraft();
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
    try {
      return new URL('https://' + rawUrl).origin;
    } catch {
      return '';
    }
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

function updateUrlPreview() {
  const preview = document.getElementById('odataUrlPreview');
  if (!preview) return;
  const url = buildUrl();
  if (!url) {
    preview.classList.add('hidden');
    preview.textContent = '';
  } else {
    preview.classList.remove('hidden');
    preview.textContent = url;
    preview.title = url;
  }
}

function isDirectUrlEnabled() {
  const row = document.getElementById('odataDirectUrlRow');
  return !!row && !row.classList.contains('hidden');
}

function setDirectUrlEnabled(enabled) {
  const row = document.getElementById('odataDirectUrlRow');
  const btn = document.getElementById('btnODataToggleFullUrl');
  const systemSel = document.getElementById('odataSystem');
  const pathInput = document.getElementById('odataPath');
  if (!row || !btn) return;
  row.classList.toggle('hidden', !enabled);
  btn.classList.toggle('active', enabled);
  btn.setAttribute('aria-expanded', enabled ? 'true' : 'false');
  btn.setAttribute('aria-pressed', enabled ? 'true' : 'false');
  if (systemSel) systemSel.disabled = enabled;
  if (pathInput) pathInput.disabled = enabled;
  if (enabled) {
    setTimeout(() => document.getElementById('odataFullUrl')?.focus(), 0);
  }
  updateUrlPreview();
}

function setupDirectUrlToggle() {
  const btn = document.getElementById('btnODataToggleFullUrl');
  if (!btn) return;
  btn.addEventListener('click', () => {
    setDirectUrlEnabled(!isDirectUrlEnabled());
    scheduleDraftSave();
  });
  setDirectUrlEnabled(false);
}

function getDirectUrlInput() {
  if (!isDirectUrlEnabled()) return '';
  return document.getElementById('odataFullUrl')?.value.trim() || '';
}

function currentContextOrigin() {
  if (isDirectUrlEnabled()) {
    return extractOrigin(getDirectUrlInput()) || '';
  }
  return document.getElementById('odataSystem').value || '';
}

function autoSwitchBodyTab() {
  const method = document.getElementById('odataMethod').value;
  if (['POST', 'PUT', 'PATCH'].includes(method)) {
    autoInsertContentType();
    document.querySelectorAll('.odata-req-tab').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('.odata-req-panel').forEach((p) => p.classList.add('hidden'));
    const bodyTab = document.querySelector('.odata-req-tab[data-panel="odataReqBody"]');
    if (bodyTab) bodyTab.classList.add('active');
    document.getElementById('odataReqBody').classList.remove('hidden');
  } else if (method === 'GET' || method === 'DELETE') {
    // Only auto-switch back to Params if Body was auto-selected (body is empty)
    const bodyActive = document
      .querySelector('.odata-req-tab[data-panel="odataReqBody"]')
      ?.classList.contains('active');
    const bodyEmpty = !document.getElementById('odataBody').value.trim();
    if (bodyActive && bodyEmpty) {
      document.querySelectorAll('.odata-req-tab').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.odata-req-panel').forEach((p) => p.classList.add('hidden'));
      const paramsTab = document.querySelector('.odata-req-tab[data-panel="odataReqParams"]');
      if (paramsTab) paramsTab.classList.add('active');
      document.getElementById('odataReqParams').classList.remove('hidden');
    }
  }
}

function updateBodyCount() {
  const body = document.getElementById('odataBody').value;
  const countEl = document.getElementById('odataBodyCount');
  if (!countEl) return;
  const bytes = new TextEncoder().encode(body).length;
  if (bytes === 0) {
    countEl.textContent = '0 chars';
  } else {
    countEl.textContent =
      body.length + ' chars · ' + (bytes < 1024 ? bytes + ' B' : (bytes / 1024).toFixed(1) + ' KB');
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

function switchReqTab(panelId) {
  document.querySelectorAll('.odata-req-tab').forEach((b) => b.classList.remove('active'));
  document.querySelectorAll('.odata-req-panel').forEach((p) => p.classList.add('hidden'));
  const tab = document.querySelector(`.odata-req-tab[data-panel="${panelId}"]`);
  if (tab) tab.classList.add('active');
  document.getElementById(panelId)?.classList.remove('hidden');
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
  // Request area format toggle (Auto / JSON / XML)
  document.querySelectorAll('.odata-format-btn-request').forEach((btn) => {
    btn.addEventListener('click', () => {
      document
        .querySelectorAll('.odata-format-btn-request')
        .forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
    });
  });

  // Response area format toggle (Pretty / Raw)
  document.querySelectorAll('.odata-format-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.odata-format-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      const bodyEl = document.getElementById('odataResponseBody');
      bodyEl.innerHTML = btn.dataset.fmt === 'pretty' ? prettyResponseHtml : rawResponseHtml;
      const searchInput = document.getElementById('odataResSearch');
      if (searchInput && searchInput.value) runResponseSearch(searchInput.value);
    });
  });
}

// ── Key-value rows ────────────────────────────────────

/** Insert or update a header row by key, then switch to the Headers tab. */
function upsertHeaderRow(key, value) {
  const list = document.getElementById('odataHeaderList');
  const rows = list.querySelectorAll('.odata-kv-row');
  for (const row of rows) {
    const keyInput = row.querySelector('.odata-kv-key');
    if (keyInput && keyInput.value.trim().toLowerCase() === key.toLowerCase()) {
      row.querySelector('.odata-kv-val').value = value;
      const check = row.querySelector('.odata-kv-check');
      if (check && !check.checked) {
        check.checked = true;
        row.classList.remove('odata-kv-disabled');
      }
      switchReqTab('odataReqHeaders');
      updateTabBadges();
      scheduleDraftSave();
      return;
    }
  }
  addKvRow('odataHeaderList', key, value, true);
  switchReqTab('odataReqHeaders');
  updateTabBadges();
  scheduleDraftSave();
}

function addKvRow(listId, key = '', val = '', enabled = true) {
  const list = document.getElementById(listId);
  const row = document.createElement('div');
  row.className = 'odata-kv-row';
  if (!enabled) row.classList.add('odata-kv-disabled');
  row.innerHTML =
    '<input type="checkbox" class="odata-kv-check" title="Enable / disable this row" />' +
    '<input type="text" class="field-input odata-kv-key" placeholder="Key" autocomplete="off" spellcheck="false" />' +
    '<input type="text" class="field-input odata-kv-val" placeholder="Value" autocomplete="off" spellcheck="false" />' +
    '<button type="button" class="btn btn-ghost btn-sm odata-kv-remove" title="Remove"><i class="fa-solid fa-xmark"></i></button>';
  const check = row.querySelector('.odata-kv-check');
  check.checked = enabled;
  check.addEventListener('change', () => {
    row.classList.toggle('odata-kv-disabled', !check.checked);
    updateTabBadges();
    updateUrlPreview();
    scheduleDraftSave();
  });
  row.querySelector('.odata-kv-key').value = key;
  row.querySelector('.odata-kv-val').value = val;
  row.querySelector('.odata-kv-remove').addEventListener('click', () => {
    row.remove();
    updateTabBadges();
    updateUrlPreview();
    scheduleDraftSave();
  });
  list.appendChild(row);
  return row;
}

function collectKvRows(listId) {
  const pairs = {};
  document.querySelectorAll(`#${listId} .odata-kv-row`).forEach((row) => {
    const check = row.querySelector('.odata-kv-check');
    if (check && !check.checked) return; // row is disabled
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
  if (isDirectUrlEnabled()) {
    const directUrl = getDirectUrlInput();
    if (!directUrl) return null;
    try {
      const url = new URL(directUrl);
      const params = collectKvRows('odataParamList');
      Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
      applyFormatToUrl(url);
      return url.toString();
    } catch {
      return null;
    }
  }

  const base = document.getElementById('odataSystem').value;
  const path = (
    overridePath !== undefined ? overridePath : document.getElementById('odataPath').value
  ).trim();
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
  const fmt = document.querySelector('.odata-format-btn-request.active')?.dataset.fmt || 'auto';
  if (fmt === 'json' && !url.searchParams.has('$format')) url.searchParams.set('$format', 'json');
  else if (fmt === 'xml' && !url.searchParams.has('$format'))
    url.searchParams.set('$format', 'xml');
  // 'auto' — leave as user wrote it
}

function acceptHeaderForFormat() {
  const fmt = document.querySelector('.odata-format-btn-request.active')?.dataset.fmt || 'auto';
  if (fmt === 'json') return 'application/json';
  if (fmt === 'xml') return 'application/xml';
  return null;
}

// ── Send (single request) ─────────────────────────────

async function sendRequest(opts = {}) {
  const sysEl = document.getElementById('odataSystem');
  const fullUrlEl = document.getElementById('odataFullUrl');
  const directUrl = getDirectUrlInput();
  const directMode = isDirectUrlEnabled();
  const contextOrigin = currentContextOrigin();

  let url = opts.url || buildUrl();
  if (!url) {
    if (directMode) {
      fullUrlEl.closest('.field-group').classList.add('odata-system-warn');
      setTimeout(
        () => fullUrlEl.closest('.field-group').classList.remove('odata-system-warn'),
        2000
      );
      Toast.error(
        directUrl ? 'Enter a valid full URL' : 'Full URL mode is enabled. Enter a full URL'
      );
      return null;
    }

    // Highlight system selector if it's the problem
    if (!sysEl.value) {
      sysEl.closest('.field-group').classList.add('odata-system-warn');
      setTimeout(() => sysEl.closest('.field-group').classList.remove('odata-system-warn'), 2000);
    }
    Toast.error('Select a system and enter a valid OData path, or provide a full URL');
    return null;
  }
  url = resolveVars(url, contextOrigin);

  const method = opts.method || document.getElementById('odataMethod').value;
  let customHeaders = { ...collectKvRows('odataHeaderList'), ...(opts.headers || {}) };
  customHeaders = resolveHeaderVars(customHeaders, contextOrigin);

  const accept = acceptHeaderForFormat();
  if (accept && !Object.keys(customHeaders).some((k) => k.toLowerCase() === 'accept')) {
    customHeaders['Accept'] = accept;
  }

  let body =
    opts.body !== undefined
      ? opts.body
      : method !== 'GET' && method !== 'DELETE'
        ? document.getElementById('odataBody').value.trim()
        : null;
  if (body) body = resolveVars(body, contextOrigin);

  const unresolved =
    findUnresolvedVars(url) ||
    findUnresolvedVars(body || '') ||
    Object.values(customHeaders).map(findUnresolvedVars).find(Boolean);
  if (unresolved) {
    Toast.warning('Unresolved variable: {{' + unresolved + '}} — open Env to define it');
  }

  beforeSendUI(url);
  const btn = document.getElementById('btnODataSend');
  const cancelBtn = document.getElementById('btnODataCancel');
  btn.disabled = true;
  btn.classList.add('loading');
  if (cancelBtn) cancelBtn.classList.remove('hidden');

  const requestId = nextRequestId++;
  activeRequestId = requestId;

  let response;
  try {
    response = await chrome.runtime.sendMessage({
      message: 'ODataRequest',
      id: requestId,
      url,
      method,
      headers: customHeaders,
      body,
    });
    renderResult(response, customHeaders);
    if (!opts.skipHistory && !response?.cancelled) {
      recordHistory(snapshotRequest({ url, method, body, headers: customHeaders }), response);
    }
  } catch (err) {
    response = { ok: false, error: err.message };
    renderResult(response, customHeaders);
  } finally {
    if (activeRequestId === requestId) activeRequestId = null;
    btn.disabled = false;
    btn.classList.remove('loading');
    if (cancelBtn) cancelBtn.classList.add('hidden');
  }
  return response;
}

function setupCancelButton() {
  const cancelBtn = document.getElementById('btnODataCancel');
  if (!cancelBtn) return;
  cancelBtn.addEventListener('click', async () => {
    if (activeRequestId === null) return;
    cancelBtn.disabled = true;
    try {
      await chrome.runtime.sendMessage({ message: 'ODataCancel', id: activeRequestId });
      Toast.info('Request cancelled');
    } catch {
      /* ignore */
    } finally {
      cancelBtn.disabled = false;
    }
  });
}

function beforeSendUI(url) {
  document.getElementById('odataFinalUrl').textContent = url;
  const resultEl = document.getElementById('odataResult');
  resultEl.classList.remove('hidden');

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
  document.getElementById('odataErrSummary').textContent = '';
  document.getElementById('odataErrSummary').classList.add('hidden');
  document.getElementById('odataResponseBody').innerHTML =
    '<span class="sending-muted">Sending…</span>';
  document.getElementById('odataResponseHeaders').innerHTML = '';

  // Scroll response into view
  setTimeout(() => resultEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 50);
}

// ── Render result ─────────────────────────────────────

function statusBadgeClass(status, ok) {
  if (!status) return 'odata-status-err';
  if (status >= 200 && status < 300) return 'odata-status-2xx';
  if (status >= 300 && status < 400) return 'odata-status-3xx';
  if (status >= 400 && status < 500) return 'odata-status-4xx';
  if (status >= 500) return 'odata-status-5xx';
  return ok ? 'odata-status-2xx' : 'odata-status-err';
}

function renderResult(response, _reqHeaders) {
  const badge = document.getElementById('odataStatusBadge');
  const stText = document.getElementById('odataStatusText');
  const latEl = document.getElementById('odataLatency');
  const sizeEl = document.getElementById('odataSize');
  const bodyEl = document.getElementById('odataResponseBody');
  const errEl = document.getElementById('odataErrSummary');

  if (!response || typeof response !== 'object') {
    badge.textContent = 'Error';
    badge.className = 'odata-status-badge odata-status-err';
    stText.textContent = '';
    latEl.textContent = '';
    sizeEl.textContent = '';
    const dump = 'No response from background. Try reloading the extension at chrome://extensions.';
    rawResponseBody = dump;
    prettyResponseBody = dump;
    rawResponseHtml = prettyResponseHtml = escapeHtml(dump);
    bodyEl.innerHTML = prettyResponseHtml;
    return;
  }

  const { ok, status, statusText, latency, body, headers, error } = response;

  if (!status && error) {
    badge.textContent = 'Error';
    badge.className = 'odata-status-badge odata-status-err';
    stText.textContent = '';
    latEl.textContent = latency ? latency + ' ms' : '';
    sizeEl.textContent = '';
    rawResponseBody = error;
    prettyResponseBody = error;
    rawResponseHtml = prettyResponseHtml = escapeHtml(error);
    bodyEl.innerHTML = prettyResponseHtml;
    errEl.textContent = error.length > 60 ? error.slice(0, 60) + '…' : error;
    errEl.classList.remove('hidden');
    return;
  }

  badge.textContent = status !== null && status !== undefined ? status : '?';
  badge.className = 'odata-status-badge ' + statusBadgeClass(status, ok);
  stText.textContent = statusText || '';
  latEl.textContent = latency !== null && latency !== undefined ? latency + ' ms' : '';

  // Show inline error summary for 4xx/5xx
  errEl.classList.add('hidden');
  errEl.textContent = '';
  if (status >= 400) {
    errEl.textContent = statusText || 'HTTP ' + status;
    errEl.classList.remove('hidden');
  }

  rawResponseBody = body || '';
  const sizeKb = (new TextEncoder().encode(rawResponseBody).length / 1024).toFixed(1);
  sizeEl.textContent = sizeKb + ' KB';

  prettyResponseBody = prettyPrint(rawResponseBody, headers);

  // Build syntax-highlighted versions (uses prettyResponseBody for pretty, raw for raw)
  prettyResponseHtml = syntaxHighlight(prettyResponseBody, headers);
  rawResponseHtml = escapeHtml(rawResponseBody);

  bodyEl.innerHTML = prettyResponseHtml;

  // Re-run active search against the new body
  const searchInput = document.getElementById('odataResSearch');
  if (searchInput && searchInput.value) runResponseSearch(searchInput.value);

  const tbody = document.getElementById('odataResponseHeaders');
  tbody.innerHTML = '';
  const hdrCount = document.getElementById('odataHeaderCount');
  const headerEntries = headers
    ? Object.entries(headers).sort(([a], [b]) => a.localeCompare(b))
    : [];
  if (hdrCount)
    hdrCount.textContent = headerEntries.length > 0 ? '(' + headerEntries.length + ')' : '';
  headerEntries.forEach(([key, val]) => {
    const tr = document.createElement('tr');
    tr.innerHTML =
      '<td class="odata-hdr-key">' +
      escapeHtml(key) +
      '</td>' +
      '<td class="odata-hdr-val">' +
      escapeHtml(val) +
      '</td>';
    tbody.appendChild(tr);
  });
}

function prettyPrint(text, headers) {
  if (!text) return '';
  const ct = (headers && (headers['content-type'] || headers['Content-Type'])) || '';
  const looksJson = /json/i.test(ct) || text.trim().startsWith('{') || text.trim().startsWith('[');
  if (looksJson) {
    try {
      return JSON.stringify(JSON.parse(text), null, 2);
    } catch {
      /* fall through */
    }
  }
  const looksXml = /xml/i.test(ct) || text.trim().startsWith('<');
  if (looksXml) {
    try {
      return prettyXml(text);
    } catch {
      /* fall through */
    }
  }
  return text;
}

function prettyXml(xml) {
  const PADDING = '  ';
  const reg = /(>)(<)(\/*)/g;
  const cleaned = xml.replace(reg, '$1\n$2$3').replace(/^\s*\n/gm, '');
  let pad = 0;
  return cleaned
    .split('\n')
    .map((line) => {
      let indent = 0;
      if (/^<\/[^>]+>/.test(line.trim())) {
        pad = Math.max(pad - 1, 0);
      } else if (/^<[^!?][^>]*[^/]>$/.test(line.trim())) {
        indent = 1;
      }
      const out = PADDING.repeat(pad) + line.trim();
      pad += indent;
      return out;
    })
    .join('\n');
}

function escapeHtml(s) {
  return String(s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
}

// ── Syntax Highlighting ───────────────────────────────

function syntaxHighlightJson(json) {
  // Tokenise the already-pretty-printed JSON and wrap tokens in spans.
  // Each token's text is individually HTML-escaped to prevent XSS.
  return json.replace(
    /("(?:[^"\\]|\\.)*")(\s*:)?|(\btrue\b|\bfalse\b|\bnull\b)|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|([[\]{},])|(:)|(\s+)|(.)/g,
    (_, str, colon, kw, num, brace, colon2, ws, other) => {
      if (ws) return ws;
      if (str !== undefined) {
        const safe = escapeHtml(str);
        if (colon) return '<span class="hl-key">' + safe + '</span>' + escapeHtml(colon);
        return '<span class="hl-string">' + safe + '</span>';
      }
      if (kw === 'true' || kw === 'false') return '<span class="hl-boolean">' + kw + '</span>';
      if (kw === 'null') return '<span class="hl-null">null</span>';
      if (num !== undefined) return '<span class="hl-number">' + escapeHtml(num) + '</span>';
      if (brace) return '<span class="hl-punct">' + escapeHtml(brace) + '</span>';
      if (colon2) return '<span class="hl-punct">:</span>';
      return escapeHtml(other || '');
    }
  );
}

function formatXmlTag(tag) {
  // tag is raw (unescaped). We parse it and build HTML with individually escaped pieces.
  let i = 1; // skip '<'
  const isClose = tag[i] === '/';
  if (isClose) i++;

  // Tag name
  const nameStart = i;
  while (i < tag.length - 1 && /[\w:-]/.test(tag[i])) i++;
  const tagName = tag.slice(nameStart, i);
  if (!tagName) return escapeHtml(tag);

  let result = '<span class="hl-xml-bracket">&lt;' + (isClose ? '/' : '') + '</span>';
  result += '<span class="hl-xml-tag">' + escapeHtml(tagName) + '</span>';

  if (!isClose) {
    const selfClose = tag.endsWith('/>');
    const attrStr = tag.slice(i, selfClose ? -2 : -1);
    const attrRe = /\s+([\w:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]*)))?/g;
    let lastIdx = 0;
    let am;
    while ((am = attrRe.exec(attrStr)) !== null) {
      if (am.index > lastIdx) result += escapeHtml(attrStr.slice(lastIdx, am.index));
      result += ' <span class="hl-xml-attr">' + escapeHtml(am[1]) + '</span>';
      const dq = am[2],
        sq = am[3],
        nq = am[4];
      if (dq !== undefined)
        result += '=<span class="hl-xml-string">' + escapeHtml('"' + dq + '"') + '</span>';
      else if (sq !== undefined)
        result += '=<span class="hl-xml-string">' + escapeHtml("'" + sq + "'") + '</span>';
      else if (nq !== undefined) result += '=' + escapeHtml(nq);
      lastIdx = am.index + am[0].length;
    }
    if (lastIdx < attrStr.length) result += escapeHtml(attrStr.slice(lastIdx));
    if (selfClose) result += '<span class="hl-xml-bracket">/</span>';
  }
  result += '<span class="hl-xml-bracket">&gt;</span>';
  return result;
}

function syntaxHighlightXml(text) {
  const parts = [];
  // Match XML tags (simplified: <...> blocks)
  const tagRe =
    /<(!--[\s\S]*?--|!\[CDATA\[[\s\S]*?\]\]|!DOCTYPE[^>]*|\?[\s\S]*?\?|\/?\s*[\w:]+[^>]*)>/g;
  let last = 0;
  let m;
  while ((m = tagRe.exec(text)) !== null) {
    if (m.index > last) parts.push(escapeHtml(text.slice(last, m.index)));
    const tag = m[0];
    const inner = m[1];
    if (inner.startsWith('--')) {
      parts.push('<span class="hl-xml-comment">' + escapeHtml(tag) + '</span>');
    } else if (inner.startsWith('![CDATA[')) {
      parts.push('<span class="hl-xml-cdata">' + escapeHtml(tag) + '</span>');
    } else if (inner.startsWith('?')) {
      parts.push('<span class="hl-xml-pi">' + escapeHtml(tag) + '</span>');
    } else if (inner.startsWith('!DOCTYPE')) {
      parts.push('<span class="hl-xml-doctype">' + escapeHtml(tag) + '</span>');
    } else {
      parts.push(formatXmlTag(tag));
    }
    last = m.index + tag.length;
  }
  if (last < text.length) parts.push(escapeHtml(text.slice(last)));
  return parts.join('');
}

function syntaxHighlight(text, headers) {
  if (!text) return '';
  const ct = (headers && (headers['content-type'] || headers['Content-Type'])) || '';
  const looksJson = /json/i.test(ct) || text.trim().startsWith('{') || text.trim().startsWith('[');
  if (looksJson) {
    // Only highlight if it's valid JSON (prettyPrint already verified this)
    try {
      JSON.parse(text);
      return syntaxHighlightJson(text);
    } catch {
      /* fall through */
    }
  }
  const looksXml = /xml/i.test(ct) || text.trim().startsWith('<');
  if (looksXml) return syntaxHighlightXml(text);
  return escapeHtml(text);
}

function setupToolbar() {
  document
    .getElementById('btnODataMetadata')
    .addEventListener('click', () => quickAction('metadata'));
  document.getElementById('btnODataCsrf').addEventListener('click', () => quickAction('csrf'));
  document.getElementById('btnODataNavigator').addEventListener('click', openNavigator);
  document.getElementById('btnODataClear').addEventListener('click', clearAll);
}

function openNavigator() {
  const base = currentContextOrigin();
  if (!base) {
    Toast.error('Select a system or provide a full URL first');
    return;
  }
  const root = getServiceRoot();
  if (!root) {
    Toast.error('Enter a service path first');
    return;
  }
  const absolute = base + (root.startsWith('/') ? root : '/' + root);
  openEntityNavigator(absolute);
}

/**
 * Called by entity-navigator when the user clicks "Apply to Request".
 * Replaces the path and merges $select / $expand into the params list.
 */
function applyNavigatorResult({ path, select, expand }) {
  if (!path) return;

  const serviceRoot = getServiceRoot();
  const fullPath = serviceRoot ? serviceRoot.replace(/\/$/, '') + path : path;

  const pathInput = document.getElementById('odataPath');
  pathInput.value = fullPath;

  // Merge $select / $expand into the existing param list (replace if present)
  const existing = collectKvRows('odataParamList');
  delete existing.$select;
  delete existing.$expand;
  const merged = { ...existing };
  if (select) merged.$select = select;
  if (expand) merged.$expand = expand;

  clearKvList('odataParamList');
  Object.entries(merged).forEach(([k, v]) => addKvRow('odataParamList', k, v));
  if (Object.keys(merged).length === 0) addKvRow('odataParamList');

  updateUrlPreview();
  scheduleDraftSave();
  Toast.success('Applied to request');
}

function getServiceRoot() {
  const directUrl = getDirectUrlInput();
  let noQuery = '';
  if (directUrl) {
    try {
      noQuery = new URL(directUrl).pathname;
    } catch {
      // Ignore invalid direct URL here; validation happens on Send.
    }
  }

  if (!noQuery) {
    const path = document.getElementById('odataPath').value.trim();
    if (!path) return null;
    noQuery = path.split('?')[0];
  }

  // Trim everything after /sap/opu/odata/<ns>/<SVC>
  const m = noQuery.match(/^(.*\/sap\/opu\/odata\/[^/]+\/[^/]+)(\/.*)?$/);
  if (m) return m[1];
  const idx = noQuery.replace(/\/$/, '').lastIndexOf('/');
  if (idx > 0) return noQuery.slice(0, idx);
  return noQuery;
}

async function quickAction(kind) {
  const base = currentContextOrigin();
  if (!base) {
    Toast.error('Select a system or provide a full URL first');
    return;
  }
  const root = getServiceRoot();
  if (!root) {
    Toast.error('Enter a service path first');
    return;
  }

  if (kind === 'metadata') {
    const url = base + (root.startsWith('/') ? root : '/' + root) + '/$metadata';
    await sendRequest({
      url,
      method: 'GET',
      headers: { Accept: 'application/xml, text/xml, */*' },
    });
    return;
  }
  if (kind === 'csrf') {
    const url = base + (root.startsWith('/') ? root : '/' + root) + '/';
    const response = await sendRequest({
      url,
      method: 'GET',
      headers: { 'X-CSRF-Token': 'Fetch' },
      skipHistory: true,
    });
    const headers = response?.headers || {};
    const token = headers['x-csrf-token'] || headers['X-CSRF-Token'] || '';
    if (token && token.toLowerCase() !== 'unsafe') {
      upsertHeaderRow('X-CSRF-Token', token);
      navigator.clipboard.writeText(token).catch(() => {});
      Toast.success('CSRF token added to Headers & copied to clipboard', 6000);
    } else {
      Toast.warning('No CSRF token in response — server may not require one');
    }
  }
}

function clearAll() {
  document.getElementById('odataMethod').value = 'GET';
  setupMethodColor();
  setDirectUrlEnabled(false);
  document.getElementById('odataFullUrl').value = '';
  document.getElementById('odataPath').value = '';
  document.getElementById('odataBody').value = '';
  clearKvList('odataParamList');
  clearKvList('odataHeaderList');
  addKvRow('odataParamList');
  addKvRow('odataHeaderList');
  // Reset format to 'auto'
  document
    .querySelectorAll('.odata-format-btn-request')
    .forEach((b) => b.classList.remove('active'));
  document.querySelector('.odata-format-btn-request[data-fmt="auto"]').classList.add('active');
  document.getElementById('odataResult').classList.add('hidden');
  rawResponseBody = '';
  prettyResponseBody = '';
  prettyResponseHtml = '';
  rawResponseHtml = '';
  clearAuthState();
  updateTabBadges();
  clearDraft();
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
  } catch {
    /* ignore */
  }
}

async function persistStore() {
  try {
    await chrome.storage.local.set({ [STORAGE_KEYS.ODATA_TESTER]: storeCache });
  } catch (err) {
    Toast.error('Could not persist: ' + err.message);
  }
}

function collectKvRowsAll(listId) {
  // Collect all rows including disabled ones, with enabled flag
  const pairs = {};
  const enabled = {};
  document.querySelectorAll(`#${listId} .odata-kv-row`).forEach((row) => {
    const key = row.querySelector('.odata-kv-key').value.trim();
    const val = row.querySelector('.odata-kv-val').value.trim();
    const check = row.querySelector('.odata-kv-check');
    if (key) {
      pairs[key] = val;
      enabled[key] = check ? check.checked : true;
    }
  });
  return { pairs, enabled };
}

function snapshotRequest(extra) {
  const sysSel = document.getElementById('odataSystem');
  const { pairs: params, enabled: paramsEnabled } = collectKvRowsAll('odataParamList');
  const { pairs: headers, enabled: headersEnabled } = collectKvRowsAll('odataHeaderList');
  return {
    systemUrl: sysSel.value,
    systemLabel: sysSel.options[sysSel.selectedIndex]?.textContent || '',
    fullUrl: getDirectUrlInput(),
    method: document.getElementById('odataMethod').value,
    path: document.getElementById('odataPath').value,
    params,
    paramsEnabled,
    headers,
    headersEnabled,
    body: document.getElementById('odataBody').value,
    format: document.querySelector('.odata-format-btn-request.active')?.dataset.fmt || 'auto',
    ...snapshotAuthState(),
    ...(extra || {}),
  };
}

function applyRequest(req) {
  if (!req) return;

  const sysSel = document.getElementById('odataSystem');
  const fullUrlEl = document.getElementById('odataFullUrl');
  fullUrlEl.value = req.fullUrl || '';
  setDirectUrlEnabled(!!req.fullUrl);

  const targetOrigin = extractOrigin(req.systemUrl || req.fullUrl || '');
  let matched = false;
  Array.from(sysSel.options).forEach((opt) => {
    if (opt.value && opt.value === targetOrigin) {
      sysSel.value = opt.value;
      matched = true;
    }
  });
  if (!matched && req.systemUrl && !req.fullUrl) {
    Toast.warning('System not found — pick a system to send');
    sysSel.value = '';
  }
  updateBaseUrlDisplay();

  document.getElementById('odataMethod').value = req.method || 'GET';
  setupMethodColor();
  document.getElementById('odataPath').value = req.path || '';
  document.getElementById('odataBody').value = req.body || '';
  restoreAuthState(req);

  // Set format toggle
  const fmt = req.format || 'auto';
  document
    .querySelectorAll('.odata-format-btn-request')
    .forEach((b) => b.classList.remove('active'));
  const btnToActivate = document.querySelector(`.odata-format-btn-request[data-fmt="${fmt}"]`);
  if (btnToActivate) btnToActivate.classList.add('active');

  clearKvList('odataParamList');
  const savedParams = req.params || {};
  const savedParamsEnabled = req.paramsEnabled || {};
  Object.entries(savedParams).forEach(([k, v]) =>
    addKvRow('odataParamList', k, v, savedParamsEnabled[k] !== false)
  );
  if (Object.keys(savedParams).length === 0) addKvRow('odataParamList');

  clearKvList('odataHeaderList');
  const savedHeaders = req.headers || {};
  const savedHeadersEnabled = req.headersEnabled || {};
  Object.entries(savedHeaders).forEach(([k, v]) =>
    addKvRow('odataHeaderList', k, v, savedHeadersEnabled[k] !== false)
  );
  if (Object.keys(savedHeaders).length === 0) addKvRow('odataHeaderList');

  updateTabBadges();
  updateUrlPreview();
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
  const warn = document.getElementById('odataSaveOverwriteWarn');
  const confirmBtn = document.getElementById('btnODataSaveConfirm');

  const refreshOverwriteState = () => {
    const name = input.value.trim();
    const exists = !!name && storeCache.saved.some((s) => s.name === name);
    if (warn) warn.classList.toggle('hidden', !exists);
    if (confirmBtn) {
      confirmBtn.innerHTML = exists ? 'Replace' : 'Save';
      confirmBtn.classList.toggle('btn-warn', exists);
    }
  };

  document.getElementById('btnODataSave').addEventListener('click', (e) => {
    e.stopPropagation();
    closeAllPopovers(popover);
    popover.classList.toggle('hidden');
    if (!popover.classList.contains('hidden')) {
      input.value = suggestSaveName();
      refreshOverwriteState();
      input.focus();
      input.select();
    }
  });

  document
    .getElementById('btnODataSaveCancel')
    .addEventListener('click', () => popover.classList.add('hidden'));
  confirmBtn.addEventListener('click', confirmSave);
  input.addEventListener('input', refreshOverwriteState);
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
  if (!name) {
    Toast.error('Enter a name');
    input.focus();
    return;
  }

  const path = document.getElementById('odataPath').value.trim();
  if (!path) {
    Toast.error('Nothing to save — enter a path');
    return;
  }

  const existing = storeCache.saved.find((s) => s.name === name);
  if (existing) {
    // Two-click confirmation: first Save shows warning + relabels button "Replace";
    // second click (button now has data-confirm="1") actually overwrites.
    const confirmBtn = document.getElementById('btnODataSaveConfirm');
    if (confirmBtn.dataset.confirm !== '1') {
      confirmBtn.dataset.confirm = '1';
      const warn = document.getElementById('odataSaveOverwriteWarn');
      if (warn) warn.classList.remove('hidden');
      Toast.warning('Click "Replace" again to overwrite "' + name + '"');
      setTimeout(() => {
        delete confirmBtn.dataset.confirm;
      }, 4000);
      return;
    }
    delete confirmBtn.dataset.confirm;
  }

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
  Toast.success(existing ? 'Replaced "' + name + '"' : 'Saved "' + name + '"');
}

// ── Load modal ────────────────────────────────────────

let loadSearchQuery = '';

function openLoadModal(activeTab = 'odataLoadSavedPanel') {
  const modal = document.getElementById('odataLoadModal');
  openModal(modal);
  document.getElementById('odataLoadSearch').value = '';
  loadSearchQuery = '';
  document.getElementById('btnODataLoadSearchClear').classList.add('hidden');
  switchLoadTab(activeTab);
  renderSavedList();
  renderHistoryList();
  document.getElementById('odataLoadSearch').focus();
}

function closeLoadModal() {
  closeModal(document.getElementById('odataLoadModal'));
}

function switchLoadTab(panelId) {
  document.querySelectorAll('.odata-load-modal-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.panel === panelId);
  });
  document
    .getElementById('odataLoadSavedPanel')
    .classList.toggle('hidden', panelId !== 'odataLoadSavedPanel');
  document
    .getElementById('odataLoadHistoryPanel')
    .classList.toggle('hidden', panelId !== 'odataLoadHistoryPanel');
  document
    .getElementById('odataLoadFooterSaved')
    .classList.toggle('hidden', panelId !== 'odataLoadSavedPanel');
  document
    .getElementById('odataLoadFooterHistory')
    .classList.toggle('hidden', panelId !== 'odataLoadHistoryPanel');
}

function setupLoadPopover() {
  document.getElementById('btnODataLoad').addEventListener('click', () => openLoadModal());

  document.getElementById('btnCloseLoadModal').addEventListener('click', closeLoadModal);

  document.getElementById('odataLoadModal').addEventListener('click', (e) => {
    if (e.target === document.getElementById('odataLoadModal')) closeLoadModal();
  });

  document.querySelectorAll('.odata-load-modal-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchLoadTab(btn.dataset.panel));
  });

  // Search
  document.getElementById('odataLoadSearch').addEventListener('input', (e) => {
    loadSearchQuery = e.target.value.trim().toLowerCase();
    document.getElementById('btnODataLoadSearchClear').classList.toggle('hidden', !loadSearchQuery);
    renderSavedList();
    renderHistoryList();
  });
  document.getElementById('btnODataLoadSearchClear').addEventListener('click', () => {
    document.getElementById('odataLoadSearch').value = '';
    loadSearchQuery = '';
    document.getElementById('btnODataLoadSearchClear').classList.add('hidden');
    renderSavedList();
    renderHistoryList();
    document.getElementById('odataLoadSearch').focus();
  });

  document.getElementById('btnODataClearHistory').addEventListener('click', () => {
    if (storeCache.history.length === 0) {
      Toast.info('History already empty');
      return;
    }
    storeCache.history = [];
    persistStore();
    renderHistoryList();
    Toast.success('History cleared');
  });

  // Close on Escape
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeLoadModal();
  });
}

function renderSavedList() {
  const list = document.getElementById('odataSavedList');
  const empty = document.getElementById('odataSavedEmpty');
  const countEl = document.getElementById('odataLoadSavedCount');
  list.innerHTML = '';

  let items = storeCache.saved;
  if (loadSearchQuery) {
    items = items.filter(
      (entry) =>
        entry.name.toLowerCase().includes(loadSearchQuery) ||
        (entry.request?.path || '').toLowerCase().includes(loadSearchQuery)
    );
  }

  countEl.textContent = storeCache.saved.length > 0 ? storeCache.saved.length : '';
  if (items.length === 0) {
    empty.classList.remove('hidden');
    return;
  }
  empty.classList.add('hidden');

  items.forEach((entry) => {
    const req = entry.request || {};
    const method = req.method || 'GET';
    const card = document.createElement('div');
    card.className = 'odata-load-card';
    card.innerHTML =
      '<div class="odata-load-card-main">' +
      '<span class="odata-load-card-method odata-load-method-' +
      method +
      '">' +
      escapeHtml(method) +
      '</span>' +
      '<div class="odata-load-card-info">' +
      '<span class="odata-load-card-name">' +
      escapeHtml(entry.name) +
      '</span>' +
      '<span class="odata-load-card-path" title="' +
      escapeHtml(req.path || '') +
      '">' +
      escapeHtml(req.path || '—') +
      '</span>' +
      '</div>' +
      '</div>' +
      '<div class="odata-load-card-actions">' +
      '<button class="btn btn-primary btn-sm odata-load-card-load" title="Load this request"><i class="fa-solid fa-arrow-right"></i> Load</button>' +
      '<button class="btn btn-ghost btn-sm odata-load-card-rename" title="Rename"><i class="fa-solid fa-pen"></i></button>' +
      '<button class="btn btn-ghost btn-sm odata-load-card-delete" title="Delete"><i class="fa-solid fa-trash"></i></button>' +
      '</div>';

    card.querySelector('.odata-load-card-load').addEventListener('click', () => {
      applyRequest(req);
      closeLoadModal();
      Toast.success('Loaded "' + entry.name + '"');
    });

    const nameEl = card.querySelector('.odata-load-card-name');
    card.querySelector('.odata-load-card-rename').addEventListener('click', (e) => {
      e.stopPropagation();
      // Inline rename
      const currentName = entry.name;
      const input = document.createElement('input');
      input.type = 'text';
      input.value = currentName;
      input.className = 'field-input odata-load-card-name-input';
      nameEl.replaceWith(input);
      input.focus();
      input.select();
      const commit = () => {
        const next = input.value.trim();
        if (next && next !== currentName) {
          entry.name = next;
          persistStore();
        }
        renderSavedList();
      };
      input.addEventListener('blur', commit);
      input.addEventListener('keydown', (ke) => {
        if (ke.key === 'Enter') {
          input.blur();
        }
        if (ke.key === 'Escape') {
          input.value = currentName;
          input.blur();
        }
      });
    });

    card.querySelector('.odata-load-card-delete').addEventListener('click', (e) => {
      e.stopPropagation();
      // Inline confirmation
      const actionsEl = card.querySelector('.odata-load-card-actions');
      actionsEl.innerHTML =
        '<span class="odata-load-card-confirm-text">Delete?</span>' +
        '<button class="btn btn-sm odata-load-card-confirm-yes">Yes</button>' +
        '<button class="btn btn-ghost btn-sm odata-load-card-confirm-no">No</button>';
      card.classList.add('odata-load-card-danger');
      actionsEl.querySelector('.odata-load-card-confirm-yes').addEventListener('click', () => {
        storeCache.saved = storeCache.saved.filter((s) => s.id !== entry.id);
        persistStore();
        renderSavedList();
      });
      actionsEl.querySelector('.odata-load-card-confirm-no').addEventListener('click', () => {
        card.classList.remove('odata-load-card-danger');
        renderSavedList();
      });
    });

    list.appendChild(card);
  });
}

function renderHistoryList() {
  const list = document.getElementById('odataHistoryList');
  const empty = document.getElementById('odataHistoryEmpty');
  const countEl = document.getElementById('odataLoadHistoryCount');
  list.innerHTML = '';

  let items = storeCache.history.map((entry, idx) => ({ ...entry, _idx: idx }));
  if (loadSearchQuery) {
    items = items.filter(
      (entry) =>
        (entry.request?.path || '').toLowerCase().includes(loadSearchQuery) ||
        (entry.request?.systemLabel || '').toLowerCase().includes(loadSearchQuery)
    );
  }

  countEl.textContent = storeCache.history.length > 0 ? storeCache.history.length : '';
  if (items.length === 0) {
    empty.classList.remove('hidden');
    return;
  }
  empty.classList.add('hidden');

  items.forEach((entry) => {
    const r = entry.request || {};
    const method = r.method || 'GET';
    const entryDate = new Date(entry.ts);
    const now = new Date();
    const isToday = entryDate.toDateString() === now.toDateString();
    const isYesterday = entryDate.toDateString() === new Date(now - 864e5).toDateString();
    const timeStr = entryDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const time = isToday
      ? timeStr
      : isYesterday
        ? 'Yesterday ' + timeStr
        : entryDate.toLocaleDateString([], { month: 'short', day: 'numeric' }) + ' ' + timeStr;
    const statusClass = entry.ok ? 'odata-load-status-ok' : 'odata-load-status-err';

    const card = document.createElement('div');
    card.className = 'odata-load-card odata-load-card-history';
    card.innerHTML =
      '<div class="odata-load-card-main">' +
      '<span class="odata-load-card-method odata-load-method-' +
      method +
      '">' +
      escapeHtml(method) +
      '</span>' +
      '<div class="odata-load-card-info">' +
      '<span class="odata-load-card-name odata-load-card-path-mono" title="' +
      escapeHtml(r.path || '') +
      '">' +
      escapeHtml(r.path || '(no path)') +
      '</span>' +
      '<div class="odata-load-card-meta">' +
      (r.systemLabel
        ? '<span class="odata-load-card-system">' + escapeHtml(r.systemLabel) + '</span>'
        : '') +
      '<span class="odata-load-status ' +
      statusClass +
      '">' +
      (entry.status || '—') +
      '</span>' +
      '<span class="odata-load-card-time">' +
      time +
      '</span>' +
      '</div>' +
      '</div>' +
      '</div>' +
      '<div class="odata-load-card-actions">' +
      '<button class="btn btn-primary btn-sm odata-load-card-load" title="Load this request"><i class="fa-solid fa-arrow-right"></i> Load</button>' +
      '<button class="btn btn-ghost btn-sm odata-load-card-delete" title="Remove from history"><i class="fa-solid fa-xmark"></i></button>' +
      '</div>';

    card.querySelector('.odata-load-card-load').addEventListener('click', () => {
      applyRequest(r);
      closeLoadModal();
    });
    card.querySelector('.odata-load-card-delete').addEventListener('click', (e) => {
      e.stopPropagation();
      storeCache.history.splice(entry._idx, 1);
      persistStore();
      renderHistoryList();
    });

    list.appendChild(card);
  });
}

// ── Query helper ──────────────────────────────────────

function setupQueryHelper() {
  const queryPanel = document.getElementById('odataReqQuery');

  const syncQueryInputsFromParams = () => {
    const params = collectKvRows('odataParamList');
    queryPanel.querySelectorAll('[data-query]').forEach((el) => {
      const k = el.dataset.query;
      el.value = params[k] || '';
    });
  };

  const queryTab = document.querySelector('.odata-req-tab[data-panel="odataReqQuery"]');
  queryTab?.addEventListener('click', () => {
    syncQueryInputsFromParams();
  });

  document.getElementById('btnODataQueryCancel').addEventListener('click', () => {
    syncQueryInputsFromParams();
    switchReqTab('odataReqParams');
  });
  document.getElementById('btnODataQueryApply').addEventListener('click', () => {
    const updates = {};
    queryPanel.querySelectorAll('[data-query]').forEach((el) => {
      const v = el.value.trim();
      if (v) updates[el.dataset.query] = v;
    });

    // Merge with existing params: replace any matching $-keys, add new
    const existing = collectKvRows('odataParamList');
    const queryKeys = [
      '$top',
      '$skip',
      '$select',
      '$expand',
      '$filter',
      '$orderby',
      '$search',
      '$inlinecount',
      '$count',
    ];
    queryKeys.forEach((k) => {
      delete existing[k];
    });
    const merged = { ...existing, ...updates };

    clearKvList('odataParamList');
    Object.entries(merged).forEach(([k, v]) => addKvRow('odataParamList', k, v));
    if (Object.keys(merged).length === 0) addKvRow('odataParamList');

    switchReqTab('odataReqParams');
    Toast.success('Applied query options');
  });
}

// ── Popover dismissal ─────────────────────────────────

function setupGlobalDismissers() {
  document.addEventListener('click', (e) => {
    document.querySelectorAll('.odata-popover').forEach((pop) => {
      if (pop.classList.contains('hidden')) return;
      if (pop.contains(e.target)) return;
      // Don't close if clicking the toggle button itself
      const toggles = ['btnODataSave', 'btnODataTemplates', 'btnODataCopyAs'];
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

// ── Tab content badges ────────────────────────────────

function updateTabBadges() {
  const checks = {
    odataReqParams: () =>
      Array.from(document.querySelectorAll('#odataParamList .odata-kv-key')).some((k) =>
        k.value.trim()
      ),
    odataReqHeaders: () =>
      Array.from(document.querySelectorAll('#odataHeaderList .odata-kv-key')).some((k) =>
        k.value.trim()
      ),
    odataReqBody: () => !!document.getElementById('odataBody').value.trim(),
    odataReqAuth: () => getActiveAuthType() !== 'none',
  };
  document.querySelectorAll('.odata-req-tab').forEach((tab) => {
    tab.dataset.filled = (checks[tab.dataset.panel]?.() ?? false) ? 'true' : 'false';
  });
}

function setupTabBadges() {
  // Input event delegation on KV lists
  document.getElementById('odataParamList').addEventListener('input', () => {
    updateTabBadges();
    updateUrlPreview();
    scheduleDraftSave();
  });
  document.getElementById('odataHeaderList').addEventListener('input', () => {
    updateTabBadges();
    scheduleDraftSave();
  });
  document.getElementById('odataBody').addEventListener('input', () => {
    updateTabBadges();
    scheduleDraftSave();
  });

  // Watch for rows being added / removed
  const obs = new MutationObserver(updateTabBadges);
  obs.observe(document.getElementById('odataParamList'), { childList: true });
  obs.observe(document.getElementById('odataHeaderList'), { childList: true });

  updateTabBadges();
}

// ── Keyboard shortcuts ────────────────────────────────

function setupKeyboardShortcuts() {
  document.addEventListener('keydown', (e) => {
    // Only act when the OData tab panel is visible
    const panel = document.getElementById('tab-odata');
    if (!panel || panel.classList.contains('hidden')) return;

    // Ctrl+Enter  →  Send request
    if (e.ctrlKey && e.key === 'Enter') {
      e.preventDefault();
      sendRequest();
      return;
    }
    // Ctrl+S  →  open Save popover (same as clicking Save)
    if (e.ctrlKey && e.key === 's') {
      e.preventDefault();
      document.getElementById('btnODataSave').click();
    }
  });
}

// ── Request Templates ─────────────────────────────────

const REQUEST_TEMPLATES = [
  {
    name: 'GET EntitySet – top 10',
    method: 'GET',
    path: '/sap/opu/odata/sap/SERVICE/EntitySet',
    params: { $top: '10' },
    body: '',
  },
  {
    name: 'GET by Key',
    method: 'GET',
    path: "/sap/opu/odata/sap/SERVICE/EntitySet('KEY')",
    params: {},
    body: '',
  },
  {
    name: 'GET $metadata',
    method: 'GET',
    path: '/sap/opu/odata/sap/SERVICE/$metadata',
    params: {},
    body: '',
  },
  {
    name: 'GET with $filter',
    method: 'GET',
    path: '/sap/opu/odata/sap/SERVICE/EntitySet',
    params: { $filter: "Field eq 'VALUE'", $top: '100' },
    body: '',
  },
  {
    name: 'GET with $expand',
    method: 'GET',
    path: '/sap/opu/odata/sap/SERVICE/EntitySet',
    params: { $expand: 'NavProperty', $top: '10' },
    body: '',
  },
  {
    name: 'GET with $select',
    method: 'GET',
    path: '/sap/opu/odata/sap/SERVICE/EntitySet',
    params: { $select: 'Field1,Field2', $top: '10' },
    body: '',
  },
  {
    name: 'POST (Create Entity)',
    method: 'POST',
    path: '/sap/opu/odata/sap/SERVICE/EntitySet',
    params: {},
    headers: { 'Content-Type': 'application/json' },
    body: '{\n  "Field": "Value"\n}',
  },
  {
    name: 'PATCH (Update Entity)',
    method: 'PATCH',
    path: "/sap/opu/odata/sap/SERVICE/EntitySet('KEY')",
    params: {},
    headers: { 'Content-Type': 'application/json', 'If-Match': '*' },
    body: '{\n  "Field": "NewValue"\n}',
  },
  {
    name: 'PUT (Replace Entity)',
    method: 'PUT',
    path: "/sap/opu/odata/sap/SERVICE/EntitySet('KEY')",
    params: {},
    headers: { 'Content-Type': 'application/json', 'If-Match': '*' },
    body: '{\n  "Field": "Value"\n}',
  },
  {
    name: 'DELETE Entity',
    method: 'DELETE',
    path: "/sap/opu/odata/sap/SERVICE/EntitySet('KEY')",
    params: {},
    headers: { 'If-Match': '*' },
    body: '',
  },
  {
    name: 'GET Service Root',
    method: 'GET',
    path: '/sap/opu/odata/sap/SERVICE/',
    params: {},
    body: '',
  },
  {
    name: 'GET with $count=true',
    method: 'GET',
    path: '/sap/opu/odata/sap/SERVICE/EntitySet',
    params: { $count: 'true', $top: '0' },
    body: '',
  },
];

function setupTemplates() {
  const popover = document.getElementById('odataTemplatesPopover');
  const list = document.getElementById('odataTemplatesList');

  // Render template rows once
  REQUEST_TEMPLATES.forEach((tpl) => {
    const row = document.createElement('div');
    row.className = 'odata-tpl-row';
    row.innerHTML =
      '<span class="odata-tpl-method odata-load-method-' +
      tpl.method +
      '">' +
      tpl.method +
      '</span>' +
      '<span class="odata-tpl-name">' +
      escapeHtml(tpl.name) +
      '</span>';
    row.addEventListener('click', () => {
      applyRequest({
        method: tpl.method,
        path: tpl.path,
        params: tpl.params || {},
        headers: tpl.headers || {},
        body: tpl.body || '',
        format: 'auto',
      });
      popover.classList.add('hidden');
      Toast.success('Template loaded — customise the path before sending');
    });
    list.appendChild(row);
  });

  document.getElementById('btnODataTemplates').addEventListener('click', (e) => {
    e.stopPropagation();
    closeAllPopovers(popover);
    popover.classList.toggle('hidden');
  });
}

// ── Export / Import saved requests ───────────────────

function exportSaved() {
  if (storeCache.saved.length === 0) {
    Toast.info('Nothing to export');
    return;
  }
  const json = JSON.stringify({ version: 1, saved: storeCache.saved }, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  chrome.downloads.download(
    {
      url,
      filename: 'odata-requests.json',
      saveAs: true,
    },
    () => URL.revokeObjectURL(url)
  );
}

function setupExportImport() {
  document.getElementById('btnODataExport').addEventListener('click', (e) => {
    e.stopPropagation();
    exportSaved();
  });

  document.getElementById('inputODataImport').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const data = JSON.parse(ev.target.result);
        const incoming = Array.isArray(data.saved) ? data.saved : Array.isArray(data) ? data : null;
        if (!incoming) {
          Toast.error('Invalid import file');
          return;
        }
        let added = 0;
        incoming.forEach((entry) => {
          if (!entry?.name || !entry?.request) return;
          // Skip duplicates by name
          if (!storeCache.saved.some((s) => s.name === entry.name)) {
            storeCache.saved.push({ id: entry.id || Date.now().toString(36), ...entry });
            added++;
          }
        });
        persistStore();
        renderSavedList();
        Toast.success('Imported ' + added + ' request(s)');
      } catch {
        Toast.error('Could not parse import file');
      }
      e.target.value = ''; // reset so same file can be re-imported
    };
    reader.readAsText(file);
  });
}

// ── Auto-save draft ───────────────────────────────────

function scheduleDraftSave() {
  clearTimeout(draftTimer);
  draftTimer = setTimeout(saveDraft, 1500);
}

async function saveDraft() {
  try {
    const snap = snapshotRequest();
    await chrome.storage.local.set({ [STORAGE_KEYS.ODATA_DRAFT]: snap });
    // Show draft indicator
    const ind = document.getElementById('odataDraftIndicator');
    if (ind) {
      ind.classList.add('visible');
      clearTimeout(ind._hideTimer);
      ind._hideTimer = setTimeout(() => ind.classList.remove('visible'), 3000);
    }
  } catch {
    /* ignore */
  }
}

async function loadDraft() {
  try {
    const r = await chrome.storage.local.get(STORAGE_KEYS.ODATA_DRAFT);
    const draft = r[STORAGE_KEYS.ODATA_DRAFT];
    if (!draft || !draft.path) return; // nothing worth restoring
    applyRequest(draft);
    Toast.info('Draft restored', 2500);
  } catch {
    /* ignore */
  }
}

async function clearDraft() {
  try {
    await chrome.storage.local.remove(STORAGE_KEYS.ODATA_DRAFT);
  } catch {
    /* ignore */
  }
}

function setupAutosaveDraft() {
  document.getElementById('odataFullUrl').addEventListener('input', scheduleDraftSave);
  document.getElementById('odataPath').addEventListener('input', scheduleDraftSave);
  document.getElementById('odataMethod').addEventListener('change', scheduleDraftSave);
  document.getElementById('odataBody').addEventListener('input', scheduleDraftSave);
}

// ── Env Variables ─────────────────────────────────────

async function loadEnvVars() {
  try {
    const r = await chrome.storage.local.get(STORAGE_KEYS.ODATA_ENV);
    const data = r[STORAGE_KEYS.ODATA_ENV];
    if (data && typeof data === 'object') {
      envVars = { __global: {}, ...data };
      if (typeof envVars.__global !== 'object' || !envVars.__global) envVars.__global = {};
    }
  } catch {
    /* ignore */
  }
}

async function persistEnvVars() {
  try {
    await chrome.storage.local.set({ [STORAGE_KEYS.ODATA_ENV]: envVars });
  } catch (err) {
    Toast.error('Could not persist env vars: ' + err.message);
  }
}

function currentSystemUrl() {
  return currentContextOrigin();
}

function varsForSystem(systemUrl) {
  const out = { ...(envVars.__global || {}) };
  if (systemUrl && envVars[systemUrl]) Object.assign(out, envVars[systemUrl]);
  return out;
}

function resolveVars(text, systemUrl) {
  if (text === null || text === undefined || text === '') return text;
  const vars = varsForSystem(systemUrl);
  return String(text).replace(/\{\{\s*([A-Za-z0-9_\-.]+)\s*\}\}/g, (m, name) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : m
  );
}

function resolveHeaderVars(headers, systemUrl) {
  const out = {};
  Object.entries(headers).forEach(([k, v]) => {
    out[k] = resolveVars(v, systemUrl);
  });
  return out;
}

function findUnresolvedVars(text) {
  if (!text) return null;
  const vars = varsForSystem(currentSystemUrl());
  const m = String(text).match(/\{\{\s*([A-Za-z0-9_\-.]+)\s*\}\}/);
  if (!m) return null;
  return Object.prototype.hasOwnProperty.call(vars, m[1]) ? null : m[1];
}

function setupEnvModal() {
  const btn = document.getElementById('btnODataEnv');
  const modal = document.getElementById('odataEnvModal');
  if (!btn || !modal) return;

  btn.addEventListener('click', openEnvModal);
  document.getElementById('btnCloseEnvModal').addEventListener('click', closeEnvModal);
  document.getElementById('btnODataEnvCancel').addEventListener('click', closeEnvModal);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeEnvModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && modal.classList.contains('active')) closeEnvModal();
  });

  document.querySelectorAll('.odata-env-tab').forEach((t) => {
    t.addEventListener('click', () => switchEnvTab(t.dataset.envtab));
  });

  document.getElementById('btnODataEnvAddSystem').addEventListener('click', () => {
    addKvRow('odataEnvSystemList');
  });
  document.getElementById('btnODataEnvAddGlobal').addEventListener('click', () => {
    addKvRow('odataEnvGlobalList');
  });

  document.getElementById('btnODataEnvSave').addEventListener('click', () => {
    const sys = currentSystemUrl();
    const globalPairs = collectKvRows('odataEnvGlobalList');
    envVars.__global = globalPairs;
    if (sys) {
      envVars[sys] = collectKvRows('odataEnvSystemList');
      if (Object.keys(envVars[sys]).length === 0) delete envVars[sys];
    }
    persistEnvVars();
    closeEnvModal();
    Toast.success('Environment variables saved');
  });
}

function openEnvModal() {
  const modal = document.getElementById('odataEnvModal');
  const sys = currentSystemUrl();
  const sysLabel = document.getElementById('odataEnvSystemLabel');
  const sysSel = document.getElementById('odataSystem');
  const label = sysSel.options[sysSel.selectedIndex]?.textContent || '(no system)';
  if (sysLabel) sysLabel.textContent = sys ? label : '';

  const noSys = document.getElementById('odataEnvNoSystem');
  const addSysBtn = document.getElementById('btnODataEnvAddSystem');
  if (sys) {
    noSys.classList.add('hidden');
    addSysBtn.classList.remove('hidden');
  } else {
    noSys.classList.remove('hidden');
    addSysBtn.classList.add('hidden');
  }

  clearKvList('odataEnvSystemList');
  const sysVars = (sys && envVars[sys]) || {};
  Object.entries(sysVars).forEach(([k, v]) => addKvRow('odataEnvSystemList', k, v));
  if (sys && Object.keys(sysVars).length === 0) addKvRow('odataEnvSystemList');

  clearKvList('odataEnvGlobalList');
  Object.entries(envVars.__global || {}).forEach(([k, v]) => addKvRow('odataEnvGlobalList', k, v));
  if (Object.keys(envVars.__global || {}).length === 0) addKvRow('odataEnvGlobalList');

  switchEnvTab(sys ? 'system' : 'global');
  openModal(modal);
}

function closeEnvModal() {
  closeModal(document.getElementById('odataEnvModal'));
}

function switchEnvTab(which) {
  document.querySelectorAll('.odata-env-tab').forEach((t) => {
    t.classList.toggle('active', t.dataset.envtab === which);
  });
  document.getElementById('odataEnvSystemPanel').classList.toggle('hidden', which !== 'system');
  document.getElementById('odataEnvGlobalPanel').classList.toggle('hidden', which !== 'global');
}

// ── $metadata cache + path autocomplete ───────────────

function setupMetadataAutocomplete() {
  const pathInput = document.getElementById('odataPath');
  if (!pathInput) return;
  pathInput.addEventListener('focus', refreshPathSuggestions);
  // Also refresh when the user types a service path segment (debounced via input event)
  let tmr;
  pathInput.addEventListener('input', () => {
    clearTimeout(tmr);
    tmr = setTimeout(refreshPathSuggestions, 400);
  });
}

async function refreshPathSuggestions() {
  const base = currentSystemUrl();
  const path = document.getElementById('odataPath').value.trim();
  if (!base || !path) return;

  const serviceRootPath = getServiceRoot();
  if (!serviceRootPath) return;
  const absolute =
    base + (serviceRootPath.startsWith('/') ? serviceRootPath : '/' + serviceRootPath);

  // Render whatever's already cached immediately, then refresh in the background.
  updateDatalist(getCachedEntitySetNames(absolute), serviceRootPath);
  try {
    await getOrFetchMetadata(absolute);
  } catch {
    /* ignore — autocomplete is best-effort */
  }
  updateDatalist(getCachedEntitySetNames(absolute), serviceRootPath);
}

function updateDatalist(entitySets, serviceRootPath) {
  const dl = document.getElementById('odataPathSuggestions');
  if (!dl) return;
  dl.innerHTML = '';
  entitySets.forEach((name) => {
    const opt = document.createElement('option');
    opt.value = serviceRootPath.replace(/\/$/, '') + '/' + name;
    dl.appendChild(opt);
  });
  // Standard OData probes
  ['$metadata', ''].forEach((suffix) => {
    const opt = document.createElement('option');
    opt.value = serviceRootPath.replace(/\/$/, '') + (suffix ? '/' + suffix : '/');
    dl.appendChild(opt);
  });
}

// ── Response search ───────────────────────────────────

let searchMatches = [];
let searchActiveIndex = -1;

function setupResponseSearch() {
  const input = document.getElementById('odataResSearch');
  if (!input) return;
  const clearBtn = document.getElementById('btnODataResSearchClear');
  const nextBtn = document.getElementById('btnODataResSearchNext');
  const prevBtn = document.getElementById('btnODataResSearchPrev');

  let tmr;
  input.addEventListener('input', () => {
    clearBtn.classList.toggle('hidden', !input.value);
    clearTimeout(tmr);
    tmr = setTimeout(() => runResponseSearch(input.value), 120);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (e.shiftKey) stepSearch(-1);
      else stepSearch(1);
    } else if (e.key === 'Escape') {
      input.value = '';
      clearBtn.classList.add('hidden');
      runResponseSearch('');
    }
  });
  clearBtn.addEventListener('click', () => {
    input.value = '';
    clearBtn.classList.add('hidden');
    runResponseSearch('');
    input.focus();
  });
  nextBtn.addEventListener('click', () => stepSearch(1));
  prevBtn.addEventListener('click', () => stepSearch(-1));
}

function clearSearchHighlights() {
  const container = document.getElementById('odataResponseBody');
  container.querySelectorAll('mark.odata-search-hit').forEach((m) => {
    const t = document.createTextNode(m.textContent);
    m.replaceWith(t);
  });
  container.normalize();
  searchMatches = [];
  searchActiveIndex = -1;
  updateSearchCount();
}

function runResponseSearch(query) {
  clearSearchHighlights();
  const q = query.trim();
  const nextBtn = document.getElementById('btnODataResSearchNext');
  const prevBtn = document.getElementById('btnODataResSearchPrev');
  if (!q) {
    nextBtn.disabled = true;
    prevBtn.disabled = true;
    return;
  }
  const container = document.getElementById('odataResponseBody');
  const needle = q.toLowerCase();
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  const textNodes = [];
  let n;
  while ((n = walker.nextNode())) {
    if (n.nodeValue && n.parentNode && n.parentNode.nodeName !== 'SCRIPT') textNodes.push(n);
  }
  textNodes.forEach((tn) => {
    const val = tn.nodeValue;
    const lower = val.toLowerCase();
    let i = 0;
    const pieces = [];
    let cursor = 0;
    while ((i = lower.indexOf(needle, cursor)) !== -1) {
      if (i > cursor) pieces.push(document.createTextNode(val.slice(cursor, i)));
      const mark = document.createElement('mark');
      mark.className = 'odata-search-hit';
      mark.textContent = val.slice(i, i + needle.length);
      pieces.push(mark);
      cursor = i + needle.length;
    }
    if (pieces.length) {
      if (cursor < val.length) pieces.push(document.createTextNode(val.slice(cursor)));
      const parent = tn.parentNode;
      pieces.forEach((p) => parent.insertBefore(p, tn));
      parent.removeChild(tn);
    }
  });
  searchMatches = Array.from(container.querySelectorAll('mark.odata-search-hit'));
  if (searchMatches.length) {
    searchActiveIndex = 0;
    focusCurrentMatch();
  }
  nextBtn.disabled = searchMatches.length < 2;
  prevBtn.disabled = searchMatches.length < 2;
  updateSearchCount();
}

function stepSearch(dir) {
  if (!searchMatches.length) return;
  searchActiveIndex = (searchActiveIndex + dir + searchMatches.length) % searchMatches.length;
  focusCurrentMatch();
  updateSearchCount();
}

function focusCurrentMatch() {
  searchMatches.forEach((m, idx) =>
    m.classList.toggle('odata-search-hit-active', idx === searchActiveIndex)
  );
  const el = searchMatches[searchActiveIndex];
  if (el) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

function updateSearchCount() {
  const el = document.getElementById('odataResSearchCount');
  if (!el) return;
  if (!searchMatches.length) {
    el.textContent = document.getElementById('odataResSearch')?.value ? '0' : '';
  } else {
    el.textContent = searchActiveIndex + 1 + ' / ' + searchMatches.length;
  }
}

// ── Copy as cURL / fetch / PowerShell ─────────────────

function setupCopyAs() {
  const btn = document.getElementById('btnODataCopyAs');
  const pop = document.getElementById('odataCopyAsPopover');
  if (!btn || !pop) return;
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    closeAllPopovers(pop);
    pop.classList.toggle('hidden');
  });
  pop.querySelectorAll('.odata-copyas-item').forEach((item) => {
    item.addEventListener('click', () => {
      const kind = item.dataset.copyas;
      const text = buildCopyAs(kind);
      if (!text) {
        Toast.error('Nothing to copy yet — send a request first');
        return;
      }
      navigator.clipboard.writeText(text).then(
        () =>
          Toast.success(
            'Copied as ' + (kind === 'curl' ? 'cURL' : kind === 'fetch' ? 'fetch' : 'PowerShell')
          ),
        () => Toast.error('Clipboard blocked')
      );
      pop.classList.add('hidden');
    });
  });
}

function buildCopyAs(kind) {
  const sysUrl = currentSystemUrl();
  const url = resolveVars(
    document.getElementById('odataFinalUrl').textContent || buildUrl() || '',
    sysUrl
  );
  if (!url) return '';
  const method = document.getElementById('odataMethod').value;
  const headers = resolveHeaderVars(collectKvRows('odataHeaderList'), sysUrl);
  if (!Object.keys(headers).some((k) => k.toLowerCase() === 'accept')) {
    const accept = acceptHeaderForFormat();
    if (accept) headers['Accept'] = accept;
  }
  const rawBody =
    method !== 'GET' && method !== 'DELETE'
      ? document.getElementById('odataBody').value.trim()
      : '';
  const body = rawBody ? resolveVars(rawBody, sysUrl) : '';

  if (kind === 'curl') {
    const parts = ["curl -X '" + method + "' \\", "  '" + shellSingleQuote(url) + "' \\"];
    Object.entries(headers).forEach(([k, v]) => {
      parts.push("  -H '" + shellSingleQuote(k + ': ' + v) + "' \\");
    });
    if (body) parts.push("  --data-raw '" + shellSingleQuote(body) + "'");
    else parts[parts.length - 1] = parts[parts.length - 1].replace(/ \\$/, '');
    return parts.join('\n');
  }
  if (kind === 'fetch') {
    const init = { method, headers, credentials: 'include' };
    if (body) init.body = body;
    return (
      'fetch(' +
      JSON.stringify(url) +
      ', ' +
      JSON.stringify(init, null, 2) +
      ')\n' +
      '  .then(r => r.text())\n  .then(console.log);'
    );
  }
  if (kind === 'powershell') {
    const lines = ['$headers = @{'];
    Object.entries(headers).forEach(([k, v]) => {
      lines.push("  '" + psSingleQuote(k) + "' = '" + psSingleQuote(v) + "'");
    });
    lines.push('}');
    let cmd =
      "Invoke-RestMethod -Uri '" +
      psSingleQuote(url) +
      "' -Method " +
      method +
      ' -Headers $headers';
    if (body)
      cmd +=
        " -Body '" +
        psSingleQuote(body) +
        "' -ContentType '" +
        (headers['Content-Type'] || 'application/json') +
        "'";
    lines.push(cmd);
    return lines.join('\n');
  }
  return '';
}

function shellSingleQuote(s) {
  return String(s).replace(/'/g, "'\\''");
}
function psSingleQuote(s) {
  return String(s).replace(/'/g, "''");
}

// ── Import: paste a request and populate fields ───────

function setupImportModal() {
  const btn = document.getElementById('btnODataImport');
  const modal = document.getElementById('odataImportModal');
  if (!btn || !modal) return;

  const input = document.getElementById('odataImportInput');
  const applyBtn = document.getElementById('btnODataImportApply');
  const detectedEl = document.getElementById('odataImportDetected');
  const previewEl = document.getElementById('odataImportPreview');

  btn.addEventListener('click', () => {
    input.value = '';
    detectedEl.textContent = '';
    detectedEl.className = 'odata-import-detected';
    previewEl.textContent = '';
    applyBtn.disabled = true;
    openModal(modal);
    setTimeout(() => input.focus(), 30);
  });

  const close = () => closeModal(modal);
  document.getElementById('btnCloseImportModal').addEventListener('click', close);
  document.getElementById('btnODataImportCancel').addEventListener('click', close);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) close();
  });

  let tmr;
  input.addEventListener('input', () => {
    clearTimeout(tmr);
    tmr = setTimeout(() => {
      const parsed = parseRequestText(input.value);
      if (!parsed) {
        detectedEl.textContent = '';
        detectedEl.className = 'odata-import-detected';
        previewEl.textContent = input.value.trim()
          ? 'Could not detect a supported request format.'
          : '';
        applyBtn.disabled = true;
        return;
      }
      detectedEl.textContent = parsed._format;
      detectedEl.className = 'odata-import-detected odata-import-detected-ok';
      const paramCount = Object.keys(parsed.params || {}).length;
      const hdrCount = Object.keys(parsed.headers || {}).length;
      const prefixed = maybePrependServiceRoot(parsed.path || '');
      let displayPath;
      if (prefixed.prepended) {
        const note = prefixed.placeholder
          ? '  (⚠ replace SERVICE with your service name)'
          : '  (service root auto-prepended)';
        displayPath = prefixed.path + note;
      } else {
        displayPath = parsed.path || '(no path)';
      }
      previewEl.textContent =
        parsed.method +
        ' ' +
        displayPath +
        ' · ' +
        paramCount +
        ' param' +
        (paramCount === 1 ? '' : 's') +
        ' · ' +
        hdrCount +
        ' header' +
        (hdrCount === 1 ? '' : 's') +
        (parsed.body ? ' · body ' + parsed.body.length + ' chars' : '') +
        (parsed._origin ? ' · origin ' + parsed._origin : '');
      applyBtn.disabled = false;
    }, 150);
  });

  applyBtn.addEventListener('click', () => {
    const parsed = parseRequestText(input.value);
    if (!parsed) {
      Toast.error('Nothing to import');
      return;
    }
    const replace = document.getElementById('odataImportReplace').checked;
    applyParsedRequest(parsed, replace);
    close();
    Toast.success('Imported — review fields before sending');
  });
}

function applyParsedRequest(parsed, replace) {
  const prefixed = maybePrependServiceRoot(parsed.path || '');
  const req = {
    systemUrl: parsed._origin || '',
    method: parsed.method || 'GET',
    path: prefixed.path,
    params: parsed.params || {},
    paramsEnabled: {},
    headers: parsed.headers || {},
    headersEnabled: {},
    body: parsed.body || '',
    format: 'auto',
  };
  if (replace) {
    applyRequest(req);
  } else {
    // Merge: keep existing params/headers, overlay imported ones
    const existingParams = collectKvRows('odataParamList');
    const existingHeaders = collectKvRows('odataHeaderList');
    req.params = { ...existingParams, ...req.params };
    req.headers = { ...existingHeaders, ...req.headers };
    applyRequest(req);
  }
  updateTabBadges();
  updateUrlPreview();
  scheduleDraftSave();
  if (prefixed.prepended) {
    if (prefixed.placeholder) {
      Toast.warning(
        'Prepended ' + prefixed.serviceRoot + '/ — replace "SERVICE" with your service name',
        6000
      );
    } else {
      Toast.info('Prepended service root: ' + prefixed.serviceRoot, 4500);
    }
  }
}

// If the imported path is a bare entity name (e.g. "/JobRunOverviewSet" or
// "/JobRunOverviewSet(guid'…')/Details") and lacks the /sap/opu/odata/ prefix,
// glue on a service root. Resolution order:
//   1. Current odataPath field already contains /sap/opu/odata/<ns>/<svc>/… → reuse it.
//   2. Fall back to /sap/opu/odata/sap/SERVICE/ with SERVICE as a placeholder the user
//      must replace (shown flagged in the preview).
function maybePrependServiceRoot(importedPath) {
  const result = { path: importedPath, prepended: false, serviceRoot: '', placeholder: false };
  if (!importedPath) return result;
  if (/\/sap\/opu\/odata\//i.test(importedPath)) return result; // already has full path
  if (importedPath === '/' || importedPath === '') return result;

  const stripped = importedPath.replace(/^\//, '');
  // Bare entity / function import: an identifier optionally followed by (...)
  // possibly with trailing navigation segments, e.g. Entity('k')/Nav, Entity/$count
  const bareEntity =
    /^[A-Za-z_$][\w$]*(?:\([^)]*\))?(?:\/[A-Za-z_$][\w$]*(?:\([^)]*\))?)*(?:\/\$[A-Za-z]+)?$/;
  if (!bareEntity.test(stripped)) return result;

  // 1. Try to lift the service root from the current path field.
  const currentPath = document.getElementById('odataPath').value.trim();
  if (currentPath) {
    const noQuery = currentPath.split('?')[0];
    const m = noQuery.match(/^(.*\/sap\/opu\/odata\/[^/]+\/[^/]+)(\/.*)?$/);
    if (m) {
      const root = m[1].replace(/\/$/, '');
      return {
        path: root + '/' + stripped,
        prepended: true,
        serviceRoot: root,
        placeholder: false,
      };
    }
  }

  // 2. Fall back to the canonical SAP prefix with a SERVICE placeholder.
  const placeholderRoot = '/sap/opu/odata/sap/SERVICE';
  return {
    path: placeholderRoot + '/' + stripped,
    prepended: true,
    serviceRoot: placeholderRoot,
    placeholder: true,
  };
}

function parseRequestText(text) {
  if (!text) return null;
  const trimmed = text.trim();
  if (!trimmed) return null;

  if (/^curl\b/i.test(trimmed)) {
    const r = parseCurl(trimmed);
    if (r) r._format = 'cURL';
    return r;
  }
  if (/^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|MERGE)\s+/i.test(trimmed)) {
    const r = parseRawHttp(trimmed);
    if (r) r._format = 'Raw HTTP request';
    return r;
  }
  if (/^https?:\/\//i.test(trimmed)) {
    const r = parseRawHttp('GET ' + trimmed.split(/\s+/)[0]);
    if (r) r._format = 'URL';
    return r;
  }
  // Fallback — treat as a relative path + query (the sample in the feature request)
  const first = trimmed.split(/\r?\n/)[0];
  if (first && !/\s/.test(first.replace(/\?.*$/, ''))) {
    const r = parseRawHttp('GET ' + first);
    if (r) r._format = 'Path + query';
    return r;
  }
  return null;
}

function parseRawHttp(text) {
  const lines = text.split(/\r?\n/);
  const first = (lines.shift() || '').trim();
  const m = first.match(/^(\w+)\s+(\S+)(?:\s+HTTP\/[\d.]+)?\s*$/);
  if (!m) return null;
  const method = m[1].toUpperCase();
  const target = m[2];
  const { path, params, origin } = splitPathAndQuery(target);

  const headers = {};
  let i = 0;
  for (; i < lines.length; i++) {
    const ln = lines[i];
    if (!ln.trim()) {
      i++;
      break;
    }
    const c = ln.indexOf(':');
    if (c > 0) headers[ln.slice(0, c).trim()] = ln.slice(c + 1).trim();
  }
  const body = lines.slice(i).join('\n').trim();
  return { method, path, params, headers, body, _origin: origin };
}

function splitPathAndQuery(target) {
  let path = target;
  let query = '';
  const q = target.indexOf('?');
  if (q !== -1) {
    path = target.slice(0, q);
    query = target.slice(q + 1);
  }

  let origin = null;
  try {
    if (/^https?:\/\//i.test(path)) {
      const u = new URL(path);
      origin = u.origin;
      path = u.pathname;
    }
  } catch {
    /* ignore */
  }
  if (path && !path.startsWith('/')) path = '/' + path;

  const params = {};
  if (query) {
    query.split('&').forEach((pair) => {
      if (!pair) return;
      const eq = pair.indexOf('=');
      const rawK = eq === -1 ? pair : pair.slice(0, eq);
      const rawV = eq === -1 ? '' : pair.slice(eq + 1);
      let k, v;
      try {
        k = decodeURIComponent(rawK.replace(/\+/g, ' '));
      } catch {
        k = rawK;
      }
      try {
        v = decodeURIComponent(rawV.replace(/\+/g, ' '));
      } catch {
        v = rawV;
      }
      params[k] = v;
    });
  }
  return { path, params, origin };
}

function parseCurl(text) {
  const tokens = tokenizeCurl(text);
  if (!tokens.length || tokens[0].toLowerCase() !== 'curl') return null;

  let method = null;
  let url = null;
  const headers = {};
  let body = '';

  for (let i = 1; i < tokens.length; i++) {
    const t = tokens[i];
    // Support short form grouped like -XPOST or --data-raw=...
    if (t === '-X' || t === '--request') {
      method = (tokens[++i] || 'GET').toUpperCase();
      continue;
    }
    if (/^-X[A-Z]/.test(t)) {
      method = t.slice(2).toUpperCase();
      continue;
    }

    if (t === '-H' || t === '--header') {
      const h = tokens[++i] || '';
      const c = h.indexOf(':');
      if (c > 0) headers[h.slice(0, c).trim()] = h.slice(c + 1).trim();
      continue;
    }

    if (
      t === '-d' ||
      t === '--data' ||
      t === '--data-raw' ||
      t === '--data-binary' ||
      t === '--data-ascii'
    ) {
      body += (body ? '&' : '') + (tokens[++i] || '');
      continue;
    }
    if (/^--data(-raw|-binary|-ascii)?=/.test(t)) {
      body += (body ? '&' : '') + t.slice(t.indexOf('=') + 1);
      continue;
    }

    // Flags we ignore but whose next token is a value
    if (
      t === '-u' ||
      t === '--user' ||
      t === '-e' ||
      t === '--referer' ||
      t === '-A' ||
      t === '--user-agent' ||
      t === '--url' ||
      t === '--compressed-ssh' ||
      t === '-b' ||
      t === '--cookie' ||
      t === '-o' ||
      t === '--output'
    ) {
      if (t === '--url') {
        url = tokens[++i] || url;
        continue;
      }
      i++;
      continue;
    }
    // Single-char boolean flags we skip
    if (
      /^-[a-zA-Z]$/.test(t) ||
      t === '--compressed' ||
      t === '--location' ||
      t === '-L' ||
      t === '-k' ||
      t === '--insecure'
    ) {
      continue;
    }

    // First non-flag positional is the URL
    if (!url && !t.startsWith('-')) {
      url = t;
      continue;
    }
  }

  if (!url) return null;
  if (!method) method = body ? 'POST' : 'GET';
  const { path, params, origin } = splitPathAndQuery(url);
  return { method, path, params, headers, body, _origin: origin };
}

// Shell-like tokenizer that handles single quotes, double quotes, backslash escapes,
// and backslash-newline continuations typical of curl --copy-as output.
function tokenizeCurl(text) {
  const tokens = [];
  let i = 0;
  let cur = '';
  let inSingle = false;
  let inDouble = false;
  let has = false;
  const push = () => {
    if (has) {
      tokens.push(cur);
      cur = '';
      has = false;
    }
  };
  while (i < text.length) {
    const ch = text[i];
    if (inSingle) {
      if (ch === "'") {
        inSingle = false;
        i++;
        continue;
      }
      cur += ch;
      has = true;
      i++;
      continue;
    }
    if (inDouble) {
      if (ch === '\\' && i + 1 < text.length) {
        const nx = text[i + 1];
        if (nx === '"' || nx === '\\' || nx === '$' || nx === '`') {
          cur += nx;
          i += 2;
          continue;
        }
        cur += ch;
        i++;
        continue;
      }
      if (ch === '"') {
        inDouble = false;
        i++;
        continue;
      }
      cur += ch;
      has = true;
      i++;
      continue;
    }
    if (ch === "'") {
      inSingle = true;
      has = true;
      i++;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      has = true;
      i++;
      continue;
    }
    if (ch === '\\') {
      const nx = text[i + 1];
      if (nx === '\n' || nx === '\r') {
        i += 2;
        continue;
      } // line continuation
      if (nx !== undefined) {
        cur += nx;
        has = true;
        i += 2;
        continue;
      }
      i++;
      continue;
    }
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      push();
      i++;
      continue;
    }
    cur += ch;
    has = true;
    i++;
  }
  push();
  return tokens;
}

// ── Auto Content-Type ──────────────────────────────────

function autoInsertContentType() {
  const rows = document.querySelectorAll('#odataHeaderList .odata-kv-row');
  const hasCt = Array.from(rows).some((row) => {
    const key = row.querySelector('.odata-kv-key').value.trim().toLowerCase();
    return key === 'content-type';
  });
  if (!hasCt) {
    addKvRow('odataHeaderList', 'Content-Type', 'application/json', true);
    updateTabBadges();
    scheduleDraftSave();
  }
}

// ── Prettify body ──────────────────────────────────────

function setupPrettifyBody() {
  const btn = document.getElementById('btnODataPrettify');
  if (!btn) return;
  btn.addEventListener('click', () => {
    const textarea = document.getElementById('odataBody');
    const raw = textarea.value.trim();
    if (!raw) {
      Toast.info('Body is empty');
      return;
    }

    // Try JSON first
    try {
      const pretty = JSON.stringify(JSON.parse(raw), null, 2);
      textarea.value = pretty;
      updateBodyCount();
      scheduleDraftSave();
      Toast.success('Formatted as JSON');
      return;
    } catch {
      /* not JSON */
    }

    // Try XML
    if (raw.startsWith('<')) {
      try {
        const pretty = prettyXml(raw);
        textarea.value = pretty;
        updateBodyCount();
        scheduleDraftSave();
        Toast.success('Formatted as XML');
        return;
      } catch {
        /* not valid XML */
      }
    }

    Toast.error('Body is not valid JSON or XML');
  });
}

// ── Auth Tab ───────────────────────────────────────────

let oauthFetchedToken = null;

function setupAuthTab() {
  const authSection = document.getElementById('odataReqAuth');
  if (!authSection) return;

  document.querySelectorAll('.odata-auth-type-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document
        .querySelectorAll('.odata-auth-type-btn')
        .forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      switchAuthSection(btn.dataset.auth);
      updateTabBadges();
      scheduleDraftSave();
    });
  });

  document.getElementById('btnODataAuthApplyBasic').addEventListener('click', applyBasicAuth);
  document.getElementById('btnODataAuthApplyBearer').addEventListener('click', applyBearerAuth);
  document.getElementById('btnODataAuthFetchToken').addEventListener('click', fetchOAuth2Token);
  document.getElementById('btnODataAuthApplyOAuth2').addEventListener('click', applyOAuth2Auth);

  document.getElementById('odataAuthBasicSavedUser').addEventListener('change', function () {
    if (!this.value) return;
    const [sysIdx, userIdx] = this.value.split(':').map(Number);
    const systems = AutoLoginModule.settingsData?.system;
    if (!systems) return;
    const sys = systems[sysIdx];
    if (!sys) return;
    const user = sys.users[userIdx];
    if (!user) return;
    document.getElementById('odataAuthBasicUser').value = user.username || '';
    document.getElementById('odataAuthBasicPass').value = user.password || '';
    this.value = '';
    scheduleDraftSave();
  });

  // Auto-save draft on auth field changes
  [
    'odataAuthBasicUser',
    'odataAuthBearerToken',
    'odataAuthOAuthTokenUrl',
    'odataAuthOAuthClientId',
    'odataAuthOAuthScope',
  ].forEach((id) => {
    document.getElementById(id)?.addEventListener('input', scheduleDraftSave);
  });
}

function populateSavedUsersDropdown() {
  const sel = document.getElementById('odataAuthBasicSavedUser');
  if (!sel) return;
  // Remove all options except the placeholder
  while (sel.options.length > 1) sel.remove(1);
  const systems = AutoLoginModule.settingsData?.system;
  if (!systems || systems.length === 0) return;
  systems.forEach((sys, sysIdx) => {
    if (!sys.users || sys.users.length === 0) return;
    sys.users.forEach((u, userIdx) => {
      const opt = document.createElement('option');
      opt.value = sysIdx + ':' + userIdx;
      opt.textContent = u.username + (sys.sys_id ? '  (' + sys.sys_id + ')' : '');
      sel.appendChild(opt);
    });
  });
}

function switchAuthSection(type) {
  const sections = {
    none: 'odataAuthNone',
    basic: 'odataAuthBasic',
    bearer: 'odataAuthBearer',
    oauth2: 'odataAuthOAuth2',
  };
  Object.entries(sections).forEach(([key, id]) => {
    document.getElementById(id)?.classList.toggle('hidden', key !== type);
  });
  if (type === 'basic') populateSavedUsersDropdown();
}

function getActiveAuthType() {
  return document.querySelector('.odata-auth-type-btn.active')?.dataset.auth || 'none';
}

function applyBasicAuth() {
  const user = document.getElementById('odataAuthBasicUser').value.trim();
  const pass = document.getElementById('odataAuthBasicPass').value;
  if (!user) {
    Toast.error('Enter a username');
    return;
  }
  // Use TextEncoder-safe base64 to handle non-ASCII credentials
  const encoded = btoa(unescape(encodeURIComponent(user + ':' + pass)));
  upsertHeaderRow('Authorization', 'Basic ' + encoded);
  Toast.success('Basic auth applied to Headers');
}

function applyBearerAuth() {
  const token = document.getElementById('odataAuthBearerToken').value.trim();
  if (!token) {
    Toast.error('Enter a token');
    return;
  }
  upsertHeaderRow('Authorization', 'Bearer ' + token);
  Toast.success('Bearer token applied to Headers');
}

async function fetchOAuth2Token() {
  const tokenUrl = document.getElementById('odataAuthOAuthTokenUrl').value.trim();
  const clientId = document.getElementById('odataAuthOAuthClientId').value.trim();
  const secret = document.getElementById('odataAuthOAuthSecret').value.trim();
  const scope = document.getElementById('odataAuthOAuthScope').value.trim();

  if (!tokenUrl) {
    Toast.error('Enter the Token URL');
    return;
  }
  if (!clientId) {
    Toast.error('Enter a Client ID');
    return;
  }

  const statusEl = document.getElementById('odataAuthOAuthStatus');
  const fetchBtn = document.getElementById('btnODataAuthFetchToken');
  const applyBtn = document.getElementById('btnODataAuthApplyOAuth2');

  statusEl.textContent = 'Fetching token…';
  statusEl.className = 'odata-auth-oauth-status odata-auth-oauth-pending';
  statusEl.classList.remove('hidden');
  fetchBtn.disabled = true;
  oauthFetchedToken = null;
  applyBtn.disabled = true;

  let formBody =
    'grant_type=client_credentials' +
    '&client_id=' +
    encodeURIComponent(clientId) +
    '&client_secret=' +
    encodeURIComponent(secret);
  if (scope) formBody += '&scope=' + encodeURIComponent(scope);

  try {
    const response = await chrome.runtime.sendMessage({
      message: 'ODataRequest',
      url: tokenUrl,
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: formBody,
    });

    if (!response?.ok) {
      statusEl.textContent =
        'Failed: ' +
        (response?.status || 'no response') +
        (response?.statusText ? ' ' + response.statusText : '');
      statusEl.className = 'odata-auth-oauth-status odata-auth-oauth-error';
      return;
    }

    let data;
    try {
      data = JSON.parse(response.body);
    } catch {
      data = {};
    }
    const token = data.access_token;
    if (!token) {
      statusEl.textContent = 'No access_token in response';
      statusEl.className = 'odata-auth-oauth-status odata-auth-oauth-error';
      return;
    }

    oauthFetchedToken = token;
    const expiry = data.expires_in ? ' · expires in ' + data.expires_in + 's' : '';
    const tokenType = data.token_type || 'Bearer';
    statusEl.textContent = 'Token fetched (' + tokenType + expiry + ')';
    statusEl.className = 'odata-auth-oauth-status odata-auth-oauth-ok';
    applyBtn.disabled = false;
  } catch (err) {
    statusEl.textContent = 'Error: ' + err.message;
    statusEl.className = 'odata-auth-oauth-status odata-auth-oauth-error';
  } finally {
    fetchBtn.disabled = false;
  }
}

function applyOAuth2Auth() {
  if (!oauthFetchedToken) {
    Toast.error('Fetch a token first');
    return;
  }
  upsertHeaderRow('Authorization', 'Bearer ' + oauthFetchedToken);
  Toast.success('OAuth2 token applied to Headers');
}

function snapshotAuthState() {
  // Never persist passwords, secrets, or tokens
  return {
    authType: getActiveAuthType(),
    authBasicUser: document.getElementById('odataAuthBasicUser')?.value || '',
    authBearerHint: document.getElementById('odataAuthBearerToken')?.value ? '(token set)' : '',
    authOAuthTokenUrl: document.getElementById('odataAuthOAuthTokenUrl')?.value || '',
    authOAuthClientId: document.getElementById('odataAuthOAuthClientId')?.value || '',
    authOAuthScope: document.getElementById('odataAuthOAuthScope')?.value || '',
  };
}

function restoreAuthState(snap) {
  if (!snap || !snap.authType) return;
  const type = snap.authType;
  document.querySelectorAll('.odata-auth-type-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.auth === type);
  });
  switchAuthSection(type);
  if (snap.authBasicUser) document.getElementById('odataAuthBasicUser').value = snap.authBasicUser;
  if (snap.authOAuthTokenUrl)
    document.getElementById('odataAuthOAuthTokenUrl').value = snap.authOAuthTokenUrl;
  if (snap.authOAuthClientId)
    document.getElementById('odataAuthOAuthClientId').value = snap.authOAuthClientId;
  if (snap.authOAuthScope)
    document.getElementById('odataAuthOAuthScope').value = snap.authOAuthScope;
  // Passwords/tokens are never persisted, so no restore needed for those fields
  updateTabBadges();
}

function clearAuthState() {
  document
    .querySelectorAll('.odata-auth-type-btn')
    .forEach((b) => b.classList.toggle('active', b.dataset.auth === 'none'));
  switchAuthSection('none');
  [
    'odataAuthBasicUser',
    'odataAuthBasicPass',
    'odataAuthBearerToken',
    'odataAuthOAuthTokenUrl',
    'odataAuthOAuthClientId',
    'odataAuthOAuthSecret',
    'odataAuthOAuthScope',
  ].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
  oauthFetchedToken = null;
  const statusEl = document.getElementById('odataAuthOAuthStatus');
  if (statusEl) {
    statusEl.textContent = '';
    statusEl.classList.add('hidden');
  }
  document.getElementById('btnODataAuthApplyOAuth2')?.setAttribute('disabled', '');
}

// ── $filter Builder ────────────────────────────────────

const FILTER_OPERATORS = [
  { value: 'eq', label: 'eq  — equals' },
  { value: 'ne', label: 'ne  — not equals' },
  { value: 'gt', label: 'gt  — greater than' },
  { value: 'ge', label: 'ge  — ≥' },
  { value: 'lt', label: 'lt  — less than' },
  { value: 'le', label: 'le  — ≤' },
  { value: 'startswith', label: 'startswith()' },
  { value: 'endswith', label: 'endswith()' },
  { value: 'contains', label: 'contains()' },
  { value: 'substringof', label: 'substringof()' },
];

function setupFilterBuilder() {
  const builderEl = document.getElementById('odataFilterBuilder');
  const openBtn = document.getElementById('btnODataFilterBuilder');
  if (!builderEl || !openBtn) return;

  openBtn.addEventListener('click', () => {
    const isHidden = builderEl.classList.toggle('hidden');
    openBtn.classList.toggle('active', !isHidden);
    if (!isHidden && document.getElementById('odataFilterRows').children.length === 0) {
      addFilterRow();
    }
  });

  document.getElementById('btnFilterBuilderClose').addEventListener('click', () => {
    builderEl.classList.add('hidden');
    openBtn.classList.remove('active');
  });

  document.getElementById('btnFilterAddRow').addEventListener('click', addFilterRow);

  document.getElementById('btnFilterBuilderApply').addEventListener('click', () => {
    const filter = buildFilterExpression();
    if (!filter) {
      Toast.error('Add at least one complete condition');
      return;
    }
    const filterInput = document.querySelector('[data-query="$filter"]');
    if (filterInput) filterInput.value = filter;
    builderEl.classList.add('hidden');
    openBtn.classList.remove('active');
    Toast.success('$filter applied — click Apply in Query to push to params');
  });
}

function addFilterRow() {
  const rows = document.getElementById('odataFilterRows');
  const idx = rows.children.length;
  const row = document.createElement('div');
  row.className = 'odata-filter-row';

  const connectorHtml =
    idx === 0
      ? '<span class="odata-filter-where">WHERE</span>'
      : '<select class="odata-filter-connector">' +
        '<option value="and">AND</option><option value="or">OR</option>' +
        '</select>';

  const opOptions = FILTER_OPERATORS.map(
    (o) => '<option value="' + o.value + '">' + escapeHtml(o.label) + '</option>'
  ).join('');

  row.innerHTML =
    '<div class="odata-filter-row-conn">' +
    connectorHtml +
    '</div>' +
    '<input type="text" class="odata-filter-field" placeholder="Field" autocomplete="off" spellcheck="false" />' +
    '<select class="odata-filter-op">' +
    opOptions +
    '</select>' +
    '<input type="text" class="odata-filter-value" placeholder="Value" autocomplete="off" spellcheck="false" />' +
    '<button type="button" class="btn btn-ghost btn-sm odata-filter-row-rm" title="Remove">' +
    '<i class="fa-solid fa-xmark"></i></button>';

  row.querySelector('.odata-filter-row-rm').addEventListener('click', () => {
    row.remove();
    renumberFilterRows();
  });

  rows.appendChild(row);
  row.querySelector('.odata-filter-field').focus();
}

function renumberFilterRows() {
  Array.from(document.getElementById('odataFilterRows').children).forEach((row, idx) => {
    const connEl = row.querySelector('.odata-filter-row-conn');
    if (!connEl) return;
    if (idx === 0) {
      connEl.innerHTML = '<span class="odata-filter-where">WHERE</span>';
    } else if (!connEl.querySelector('select')) {
      connEl.innerHTML =
        '<select class="odata-filter-connector">' +
        '<option value="and">AND</option><option value="or">OR</option>' +
        '</select>';
    }
  });
}

function buildFilterExpression() {
  const rows = Array.from(document.getElementById('odataFilterRows').children);
  const parts = [];
  for (const row of rows) {
    const field = row.querySelector('.odata-filter-field').value.trim();
    const op = row.querySelector('.odata-filter-op').value;
    const value = row.querySelector('.odata-filter-value').value.trim();
    if (!field || !value) continue;

    const isFn = ['startswith', 'endswith', 'contains', 'substringof'].includes(op);
    const needsQuote =
      !/^-?\d+(?:\.\d+)?$/.test(value) &&
      !/^(true|false|null)$/i.test(value) &&
      !/^(guid|datetime|datetimeoffset)'/.test(value);
    const quotedVal = needsQuote ? "'" + value.replace(/'/g, "''") + "'" : value;

    let expr;
    if (op === 'substringof') {
      expr = 'substringof(' + quotedVal + ',' + field + ')';
    } else if (isFn) {
      expr = op + '(' + field + ',' + quotedVal + ')';
    } else {
      expr = field + ' ' + op + ' ' + quotedVal;
    }

    if (parts.length > 0) {
      const connector = row.querySelector('.odata-filter-connector')?.value || 'and';
      parts.push(connector);
    }
    parts.push(expr);
  }
  return parts.join(' ');
}
