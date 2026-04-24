/**
 * odatatester.js — Mini Postman for SAP OData services.
 */

import { STORAGE_KEYS, ODATA_HISTORY_LIMIT } from './constants.js';
import { Toast } from './notification.js';
import { FioriCrypto } from './crypto.js';

let rawResponseBody = '';
let prettyResponseBody = '';
let prettyResponseHtml = '';
let rawResponseHtml = '';
let storeCache = { saved: [], history: [] };
let draftTimer = null;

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
  setupTabBadges();
  setupKeyboardShortcuts();
  setupTemplates();
  setupExportImport();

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
  });
  document.getElementById('odataPath').addEventListener('input', updateUrlPreview);
  document.getElementById('odataParamList').addEventListener('input', updateUrlPreview);
  document.getElementById('odataBody').addEventListener('input', updateBodyCount);

  // Batch help toggle
  const batchHelpToggle = document.querySelector('.odata-batch-help-toggle');
  if (batchHelpToggle) {
    batchHelpToggle.addEventListener('click', () => {
      const helpEl = batchHelpToggle.nextElementSibling;
      helpEl.classList.toggle('hidden');
      batchHelpToggle.querySelector('.odata-batch-help-chevron').style.transform =
        helpEl.classList.contains('hidden') ? '' : 'rotate(180deg)';
    });
  }

  document.getElementById('btnAddODataParam').addEventListener('click', () => addKvRow('odataParamList'));
  document.getElementById('btnAddODataHeader').addEventListener('click', () => addKvRow('odataHeaderList'));

  document.getElementById('btnODataSend').addEventListener('click', () => sendRequest());
  document.getElementById('odataPath').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') sendRequest();
  });

  document.getElementById('btnODataCopy').addEventListener('click', () => {
    const text = document.getElementById('odataResponseBody').textContent;
    const btn = document.getElementById('btnODataCopy');
    navigator.clipboard.writeText(text).then(() => {
      btn.innerHTML = '<i class="fa-solid fa-check"></i> Copied';
      setTimeout(() => { btn.innerHTML = '<i class="fa-solid fa-copy"></i> Copy'; }, 2000);
    }).catch(() => {});
  });

  document.getElementById('btnODataCopyUrl').addEventListener('click', () => {
    const url = document.getElementById('odataFinalUrl').textContent;
    if (url) navigator.clipboard.writeText(url).then(() => Toast.success('Copied to clipboard')).catch(() => {});
  });

  // Auto-save draft on path/body/batch/method changes
  setupAutosaveDraft();
  loadDraft();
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

function autoSwitchBodyTab() {
  const method = document.getElementById('odataMethod').value;
  if (['POST', 'PUT', 'PATCH'].includes(method)) {
    document.querySelectorAll('.odata-req-tab').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('.odata-req-panel').forEach((p) => p.classList.add('hidden'));
    const bodyTab = document.querySelector('.odata-req-tab[data-panel="odataReqBody"]');
    if (bodyTab) bodyTab.classList.add('active');
    document.getElementById('odataReqBody').classList.remove('hidden');
  } else if (method === 'GET' || method === 'DELETE') {
    // Only auto-switch back to Params if Body was auto-selected (body is empty)
    const bodyActive = document.querySelector('.odata-req-tab[data-panel="odataReqBody"]')?.classList.contains('active');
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
    countEl.textContent = body.length + ' chars · ' + (bytes < 1024 ? bytes + ' B' : (bytes / 1024).toFixed(1) + ' KB');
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
      document.querySelectorAll('.odata-format-btn-request').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
    });
  });

  // Response area format toggle (Pretty / Raw)
  document.querySelectorAll('.odata-format-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.odata-format-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById('odataResponseBody').innerHTML =
        btn.dataset.fmt === 'pretty' ? prettyResponseHtml : rawResponseHtml;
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
      if (check && !check.checked) { check.checked = true; row.classList.remove('odata-kv-disabled'); }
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
  const fmt = document.querySelector('.odata-format-btn-request.active')?.dataset.fmt || 'auto';
  if (fmt === 'json' && !url.searchParams.has('$format')) url.searchParams.set('$format', 'json');
  else if (fmt === 'xml' && !url.searchParams.has('$format')) url.searchParams.set('$format', 'xml');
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
  const url = opts.url || buildUrl();
  if (!url) {
    // Highlight system selector if it's the problem
    const sysEl = document.getElementById('odataSystem');
    if (!sysEl.value) {
      sysEl.closest('.field-group').classList.add('odata-system-warn');
      setTimeout(() => sysEl.closest('.field-group').classList.remove('odata-system-warn'), 2000);
    }
    Toast.error('Select a system and enter a valid OData path');
    return null;
  }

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
  btn.classList.add('loading');

  let response;
  try {
    response = await chrome.runtime.sendMessage({
      message: 'ODataRequest', url, method, headers: customHeaders, body,
    });
    renderResult(response, customHeaders);
    if (!opts.skipHistory) recordHistory(snapshotRequest({ url, method, body, headers: customHeaders }), response);
  } catch (err) {
    response = { ok: false, error: err.message };
    renderResult(response, customHeaders);
  } finally {
    btn.disabled = false;
    btn.classList.remove('loading');
  }
  return response;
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
  document.getElementById('odataResponseBody').innerHTML = '<span style="color:var(--text-muted)">Sending…</span>';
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

function renderResult(response, reqHeaders) {
  const badge    = document.getElementById('odataStatusBadge');
  const stText   = document.getElementById('odataStatusText');
  const latEl    = document.getElementById('odataLatency');
  const sizeEl   = document.getElementById('odataSize');
  const bodyEl   = document.getElementById('odataResponseBody');
  const errEl    = document.getElementById('odataErrSummary');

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

  badge.textContent = status != null ? status : '?';
  badge.className = 'odata-status-badge ' + statusBadgeClass(status, ok);
  stText.textContent = statusText || '';
  latEl.textContent = latency != null ? latency + ' ms' : '';

  // Show inline error summary for 4xx/5xx
  errEl.classList.add('hidden');
  errEl.textContent = '';
  if (status >= 400) {
    errEl.textContent = statusText || ('HTTP ' + status);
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

  const tbody = document.getElementById('odataResponseHeaders');
  tbody.innerHTML = '';
  const hdrCount = document.getElementById('odataHeaderCount');
  const headerEntries = headers ? Object.entries(headers).sort(([a], [b]) => a.localeCompare(b)) : [];
  if (hdrCount) hdrCount.textContent = headerEntries.length > 0 ? '(' + headerEntries.length + ')' : '';
  headerEntries.forEach(([key, val]) => {
    const tr = document.createElement('tr');
    tr.innerHTML =
      '<td class="odata-hdr-key">' + escapeHtml(key) + '</td>' +
      '<td class="odata-hdr-val">' + escapeHtml(val) + '</td>';
    tbody.appendChild(tr);
  });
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

// ── Syntax Highlighting ───────────────────────────────

function syntaxHighlightJson(json) {
  // Tokenise the already-pretty-printed JSON and wrap tokens in spans.
  // Each token's text is individually HTML-escaped to prevent XSS.
  return json.replace(
    /("(?:[^"\\]|\\.)*")(\s*:)?|(\btrue\b|\bfalse\b|\bnull\b)|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|([\[\]{},])|(:)|(\s+)|(.)/g,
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
      const dq = am[2], sq = am[3], nq = am[4];
      if (dq !== undefined) result += '=<span class="hl-xml-string">' + escapeHtml('"' + dq + '"') + '</span>';
      else if (sq !== undefined) result += "=<span class=\"hl-xml-string\">" + escapeHtml("'" + sq + "'") + '</span>';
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
  const tagRe = /<(!--[\s\S]*?--|!\[CDATA\[[\s\S]*?\]\]|!DOCTYPE[^>]*|\?[\s\S]*?\?|\/?\s*[\w:]+[^>]*)>/g;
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
    try { JSON.parse(text); return syntaxHighlightJson(text); } catch { /* fall through */ }
  }
  const looksXml = /xml/i.test(ct) || text.trim().startsWith('<');
  if (looksXml) return syntaxHighlightXml(text);
  return escapeHtml(text);
}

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
    await sendRequest({ url, method: 'GET', headers: { 'Accept': 'application/xml, text/xml, */*' } });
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
  document.getElementById('odataPath').value = '';
  document.getElementById('odataBody').value = '';
  document.getElementById('odataBatchInput').value = '';
  clearKvList('odataParamList');
  clearKvList('odataHeaderList');
  addKvRow('odataParamList');
  addKvRow('odataHeaderList');
  // Reset format to 'auto'
  document.querySelectorAll('.odata-format-btn-request').forEach((b) => b.classList.remove('active'));
  document.querySelector('.odata-format-btn-request[data-fmt="auto"]').classList.add('active');
  document.getElementById('odataResult').classList.add('hidden');
  rawResponseBody = '';
  prettyResponseBody = '';
  prettyResponseHtml = '';
  rawResponseHtml = '';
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
  } catch { /* ignore */ }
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
    method: document.getElementById('odataMethod').value,
    path: document.getElementById('odataPath').value,
    params,
    paramsEnabled,
    headers,
    headersEnabled,
    body: document.getElementById('odataBody').value,
    format: document.querySelector('.odata-format-btn-request.active')?.dataset.fmt || 'auto',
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
  
  // Set format toggle
  const fmt = req.format || 'auto';
  document.querySelectorAll('.odata-format-btn-request').forEach((b) => b.classList.remove('active'));
  const btnToActivate = document.querySelector(`.odata-format-btn-request[data-fmt="${fmt}"]`);
  if (btnToActivate) btnToActivate.classList.add('active');

  clearKvList('odataParamList');
  const savedParams = req.params || {};
  const savedParamsEnabled = req.paramsEnabled || {};
  Object.entries(savedParams).forEach(([k, v]) => addKvRow('odataParamList', k, v, savedParamsEnabled[k] !== false));
  if (Object.keys(savedParams).length === 0) addKvRow('odataParamList');

  clearKvList('odataHeaderList');
  const savedHeaders = req.headers || {};
  const savedHeadersEnabled = req.headersEnabled || {};
  Object.entries(savedHeaders).forEach(([k, v]) => addKvRow('odataHeaderList', k, v, savedHeadersEnabled[k] !== false));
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

// ── Load modal ────────────────────────────────────────

let loadSearchQuery = '';

function openLoadModal(activeTab = 'odataLoadSavedPanel') {
  const modal = document.getElementById('odataLoadModal');
  modal.classList.add('active');
  document.getElementById('odataLoadSearch').value = '';
  loadSearchQuery = '';
  document.getElementById('btnODataLoadSearchClear').classList.add('hidden');
  switchLoadTab(activeTab);
  renderSavedList();
  renderHistoryList();
  document.getElementById('odataLoadSearch').focus();
}

function closeLoadModal() {
  document.getElementById('odataLoadModal').classList.remove('active');
}

function switchLoadTab(panelId) {
  document.querySelectorAll('.odata-load-modal-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.panel === panelId);
  });
  document.getElementById('odataLoadSavedPanel').classList.toggle('hidden', panelId !== 'odataLoadSavedPanel');
  document.getElementById('odataLoadHistoryPanel').classList.toggle('hidden', panelId !== 'odataLoadHistoryPanel');
  document.getElementById('odataLoadFooterSaved').classList.toggle('hidden', panelId !== 'odataLoadSavedPanel');
  document.getElementById('odataLoadFooterHistory').classList.toggle('hidden', panelId !== 'odataLoadHistoryPanel');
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
    if (storeCache.history.length === 0) { Toast.info('History already empty'); return; }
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
    items = items.filter((entry) =>
      entry.name.toLowerCase().includes(loadSearchQuery) ||
      (entry.request?.path || '').toLowerCase().includes(loadSearchQuery)
    );
  }

  countEl.textContent = storeCache.saved.length > 0 ? storeCache.saved.length : '';
  if (items.length === 0) { empty.classList.remove('hidden'); return; }
  empty.classList.add('hidden');

  items.forEach((entry) => {
    const req = entry.request || {};
    const method = req.method || 'GET';
    const card = document.createElement('div');
    card.className = 'odata-load-card';
    card.innerHTML =
      '<div class="odata-load-card-main">' +
        '<span class="odata-load-card-method odata-load-method-' + method + '">' + escapeHtml(method) + '</span>' +
        '<div class="odata-load-card-info">' +
          '<span class="odata-load-card-name">' + escapeHtml(entry.name) + '</span>' +
          '<span class="odata-load-card-path" title="' + escapeHtml(req.path || '') + '">' + escapeHtml(req.path || '—') + '</span>' +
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
        if (ke.key === 'Enter') { input.blur(); }
        if (ke.key === 'Escape') { input.value = currentName; input.blur(); }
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
    items = items.filter((entry) =>
      (entry.request?.path || '').toLowerCase().includes(loadSearchQuery) ||
      (entry.request?.systemLabel || '').toLowerCase().includes(loadSearchQuery)
    );
  }

  countEl.textContent = storeCache.history.length > 0 ? storeCache.history.length : '';
  if (items.length === 0) { empty.classList.remove('hidden'); return; }
  empty.classList.add('hidden');

  items.forEach((entry) => {
    const r = entry.request || {};
    const method = r.method || 'GET';
    const entryDate = new Date(entry.ts);
    const now = new Date();
    const isToday = entryDate.toDateString() === now.toDateString();
    const isYesterday = entryDate.toDateString() === new Date(now - 864e5).toDateString();
    const timeStr = entryDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const time = isToday ? timeStr
      : isYesterday ? 'Yesterday ' + timeStr
      : entryDate.toLocaleDateString([], { month: 'short', day: 'numeric' }) + ' ' + timeStr;
    const statusClass = entry.ok ? 'odata-load-status-ok' : 'odata-load-status-err';

    const card = document.createElement('div');
    card.className = 'odata-load-card odata-load-card-history';
    card.innerHTML =
      '<div class="odata-load-card-main">' +
        '<span class="odata-load-card-method odata-load-method-' + method + '">' + escapeHtml(method) + '</span>' +
        '<div class="odata-load-card-info">' +
          '<span class="odata-load-card-name odata-load-card-path-mono" title="' + escapeHtml(r.path || '') + '">' + escapeHtml(r.path || '(no path)') + '</span>' +
          '<div class="odata-load-card-meta">' +
            (r.systemLabel ? '<span class="odata-load-card-system">' + escapeHtml(r.systemLabel) + '</span>' : '') +
            '<span class="odata-load-status ' + statusClass + '">' + (entry.status || '—') + '</span>' +
            '<span class="odata-load-card-time">' + time + '</span>' +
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
    const queryKeys = ['$top','$skip','$select','$expand','$filter','$orderby','$search','$inlinecount','$count'];
    queryKeys.forEach((k) => { delete existing[k]; });
    const merged = { ...existing, ...updates };

    clearKvList('odataParamList');
    Object.entries(merged).forEach(([k, v]) => addKvRow('odataParamList', k, v));
    if (Object.keys(merged).length === 0) addKvRow('odataParamList');

    switchReqTab('odataReqParams');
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
      const toggles = ['btnODataSave', 'btnODataTemplates'];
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
    odataReqParams:  () => Array.from(document.querySelectorAll('#odataParamList .odata-kv-key')).some((k) => k.value.trim()),
    odataReqHeaders: () => Array.from(document.querySelectorAll('#odataHeaderList .odata-kv-key')).some((k) => k.value.trim()),
    odataReqBody:    () => !!document.getElementById('odataBody').value.trim(),
    odataReqBatch:   () => !!document.getElementById('odataBatchInput').value.trim(),
  };
  document.querySelectorAll('.odata-req-tab').forEach((tab) => {
    tab.dataset.filled = (checks[tab.dataset.panel]?.() ?? false) ? 'true' : 'false';
  });
}

function setupTabBadges() {
  // Input event delegation on KV lists
  document.getElementById('odataParamList').addEventListener('input', () => { updateTabBadges(); updateUrlPreview(); scheduleDraftSave(); });
  document.getElementById('odataHeaderList').addEventListener('input', () => { updateTabBadges(); scheduleDraftSave(); });
  document.getElementById('odataBody').addEventListener('input', () => { updateTabBadges(); scheduleDraftSave(); });
  document.getElementById('odataBatchInput').addEventListener('input', () => { updateTabBadges(); scheduleDraftSave(); });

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
  { name: 'GET EntitySet – top 10',   method: 'GET',    path: '/sap/opu/odata/sap/SERVICE/EntitySet',        params: { '$top': '10' },                                                                    body: '' },
  { name: 'GET by Key',               method: 'GET',    path: "/sap/opu/odata/sap/SERVICE/EntitySet('KEY')",  params: {},                                                                                  body: '' },
  { name: 'GET $metadata',            method: 'GET',    path: '/sap/opu/odata/sap/SERVICE/$metadata',         params: {},                                                                                  body: '' },
  { name: 'GET with $filter',         method: 'GET',    path: '/sap/opu/odata/sap/SERVICE/EntitySet',         params: { '$filter': "Field eq 'VALUE'", '$top': '100' },                                   body: '' },
  { name: 'GET with $expand',         method: 'GET',    path: '/sap/opu/odata/sap/SERVICE/EntitySet',         params: { '$expand': 'NavProperty', '$top': '10' },                                        body: '' },
  { name: 'GET with $select',         method: 'GET',    path: '/sap/opu/odata/sap/SERVICE/EntitySet',         params: { '$select': 'Field1,Field2', '$top': '10' },                                      body: '' },
  { name: 'POST (Create Entity)',     method: 'POST',   path: '/sap/opu/odata/sap/SERVICE/EntitySet',         params: {},    headers: { 'Content-Type': 'application/json' },                            body: '{\n  "Field": "Value"\n}' },
  { name: 'PATCH (Update Entity)',    method: 'PATCH',  path: "/sap/opu/odata/sap/SERVICE/EntitySet('KEY')",  params: {},    headers: { 'Content-Type': 'application/json', 'If-Match': '*' },           body: '{\n  "Field": "NewValue"\n}' },
  { name: 'PUT (Replace Entity)',     method: 'PUT',    path: "/sap/opu/odata/sap/SERVICE/EntitySet('KEY')",  params: {},    headers: { 'Content-Type': 'application/json', 'If-Match': '*' },           body: '{\n  "Field": "Value"\n}' },
  { name: 'DELETE Entity',            method: 'DELETE', path: "/sap/opu/odata/sap/SERVICE/EntitySet('KEY')",  params: {},    headers: { 'If-Match': '*' },                                                body: '' },
  { name: 'GET Service Root',         method: 'GET',    path: '/sap/opu/odata/sap/SERVICE/',                  params: {},                                                                                  body: '' },
  { name: 'GET with $count=true',     method: 'GET',    path: '/sap/opu/odata/sap/SERVICE/EntitySet',         params: { '$count': 'true', '$top': '0' },                                                 body: '' },
];

function setupTemplates() {
  const popover = document.getElementById('odataTemplatesPopover');
  const list    = document.getElementById('odataTemplatesList');

  // Render template rows once
  REQUEST_TEMPLATES.forEach((tpl) => {
    const row = document.createElement('div');
    row.className = 'odata-tpl-row';
    row.innerHTML =
      '<span class="odata-tpl-method odata-load-method-' + tpl.method + '">' + tpl.method + '</span>' +
      '<span class="odata-tpl-name">' + escapeHtml(tpl.name) + '</span>';
    row.addEventListener('click', () => {
      applyRequest({
        method:  tpl.method,
        path:    tpl.path,
        params:  tpl.params  || {},
        headers: tpl.headers || {},
        body:    tpl.body    || '',
        format:  'auto',
        batch:   '',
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
  if (storeCache.saved.length === 0) { Toast.info('Nothing to export'); return; }
  const json = JSON.stringify({ version: 1, saved: storeCache.saved }, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url  = URL.createObjectURL(blob);
  chrome.downloads.download({
    url,
    filename: 'odata-requests.json',
    saveAs: true,
  }, () => URL.revokeObjectURL(url));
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
        const incoming = Array.isArray(data.saved) ? data.saved : (Array.isArray(data) ? data : null);
        if (!incoming) { Toast.error('Invalid import file'); return; }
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
  } catch { /* ignore */ }
}

async function loadDraft() {
  try {
    const r = await chrome.storage.local.get(STORAGE_KEYS.ODATA_DRAFT);
    const draft = r[STORAGE_KEYS.ODATA_DRAFT];
    if (!draft || !draft.path) return; // nothing worth restoring
    applyRequest(draft);
    Toast.info('Draft restored', 2500);
  } catch { /* ignore */ }
}

async function clearDraft() {
  try {
    await chrome.storage.local.remove(STORAGE_KEYS.ODATA_DRAFT);
  } catch { /* ignore */ }
}

function setupAutosaveDraft() {
  document.getElementById('odataPath').addEventListener('input', scheduleDraftSave);
  document.getElementById('odataMethod').addEventListener('change', scheduleDraftSave);
  document.getElementById('odataBody').addEventListener('input', scheduleDraftSave);
  document.getElementById('odataBatchInput').addEventListener('input', scheduleDraftSave);
}
