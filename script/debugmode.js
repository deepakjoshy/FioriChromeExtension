/**
 * debugmode.js — UI5/Fiori debug URL parameter applier and quick-action runner.
 *
 * Reads the active tab's URL, lets the user toggle known sap-* debug
 * parameters (or add custom ones), then reloads the tab with the new
 * query string. The hash is preserved exactly.
 *
 * Also exposes one-click triggers for UI5's built-in keyboard shortcuts
 * (Support Assistant, Technical Info, Diagnostics, UI5 Inspector hooks).
 */

import { Toast } from './notification.js';
import { Logger } from './logger.js';
import { initUI5Inspector } from './ui5inspector.js';
import { initCacheTools } from './cachetools.js';

// Sub-tab → init function. Each init is idempotent and re-fetches data on
// every call, so the user gets a fresh read every time the sub-tab opens.
const SUBPANEL_INITS = {
  debugPanelUI5: initUI5Inspector,
  debugPanelCache: initCacheTools,
};

// Catalog of well-known UI5 / FLP debug parameters.
// `editable: true` exposes the value as a text input; otherwise the value is fixed.
// `suggestions: [...]` attaches a <datalist> so the user can pick or type.
const KNOWN_PARAMS = [
  { key: 'sap-ui-debug', val: 'true', label: 'UI5 debug sources (unminified)' },
  { key: 'sap-ui-xx-componentPreload', val: 'off', label: 'Disable Component-preload' },
  { key: 'sap-ui-xx-libraryPreload', val: 'off', label: 'Disable library preload' },
  { key: 'sap-ui-xx-viewCache', val: 'false', label: 'Disable XML view cache' },
  { key: 'sap-statistics', val: 'true', label: 'Backend timing (sap-statistics)' },
  { key: 'sap-ushell-nocache', val: 'true', label: 'Bypass FLP cache' },
  { key: 'sap-ui-animation', val: 'false', label: 'Disable animations' },
  { key: 'sap-ui-rtl', val: 'true', label: 'Right-to-left layout' },
  { key: 'sap-client', val: '100', label: 'SAP client', editable: true,
    suggestions: ['100', '200', '300', '400'] },
  { key: 'sap-ui-language', val: 'EN', label: 'UI5 language', editable: true,
    suggestions: ['EN', 'DE', 'FR', 'ES', 'IT', 'JA', 'ZH', 'PT', 'RU', 'KO'] },
  { key: 'sap-ui-theme', val: 'sap_horizon', label: 'Theme', editable: true,
    suggestions: [
      'sap_horizon', 'sap_horizon_dark', 'sap_horizon_hcw', 'sap_horizon_hcb',
      'sap_fiori_3', 'sap_fiori_3_dark', 'sap_fiori_3_hcw', 'sap_fiori_3_hcb',
      'sap_belize', 'sap_belize_plus', 'sap_belize_hcb', 'sap_belize_hcw',
    ] },
];

const PRESETS = {
  full: ['sap-ui-debug', 'sap-ui-xx-componentPreload', 'sap-ui-xx-viewCache',
         'sap-statistics', 'sap-ushell-nocache'],
  ui5: ['sap-ui-debug', 'sap-ui-xx-componentPreload'],
  perf: ['sap-statistics', 'sap-ushell-nocache'],
  noAnim: ['sap-ui-animation'],
};

// UI5 keyboard shortcuts → dispatched as synthetic KeyboardEvents on the page.
const UI5_SHORTCUTS = {
  'support-assistant': {
    label: 'Support Assistant',
    desc: 'Runs automated checks on the UI5 app and reports rule violations with fix hints.',
    icon: 'fa-wand-magic-sparkles',
    combo: 'Ctrl+Alt+Shift+S',
    key: 'S', code: 'KeyS', keyCode: 83,
    modifiers: { ctrlKey: true, altKey: true, shiftKey: true },
  },
  'tech-info': {
    label: 'Technical Info',
    desc: 'Shows loaded libraries, UI5 version, bootstrap config and loaded modules.',
    icon: 'fa-circle-info',
    combo: 'Ctrl+Alt+Shift+P',
    key: 'P', code: 'KeyP', keyCode: 80,
    modifiers: { ctrlKey: true, altKey: true, shiftKey: true },
  },
  'diagnostics': {
    label: 'Diagnostics',
    desc: 'Opens the UI5 support popup with performance metrics and control tree inspector.',
    icon: 'fa-stethoscope',
    combo: 'Ctrl+Alt+Shift+T',
    key: 'T', code: 'KeyT', keyCode: 84,
    modifiers: { ctrlKey: true, altKey: true, shiftKey: true },
  },
  'inspector': {
    label: 'UI5 Inspector hooks',
    desc: 'Triggers the UI5 Inspector extension hook to inspect control properties and bindings.',
    icon: 'fa-magnifying-glass-chart',
    combo: 'Ctrl+Shift+Alt+D',
    key: 'D', code: 'KeyD', keyCode: 68,
    modifiers: { ctrlKey: true, altKey: true, shiftKey: true },
  },
};

let currentTab = null;     // { id, url }
let workingParams = {};    // { paramKey: value } — current edits
let customParams = [];     // [{ key, value }] — user-added custom rows

export function initDebugMode() {
  loadCurrentTab().then(renderAll);

  // Inner sub-tab switching
  document.querySelectorAll('#tab-debug .debug-subtab').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#tab-debug .debug-subtab').forEach((b) => {
        b.classList.remove('active');
        b.setAttribute('aria-selected', 'false');
      });
      document.querySelectorAll('#tab-debug .debug-subpanel').forEach((p) => {
        p.classList.remove('active');
      });
      btn.classList.add('active');
      btn.setAttribute('aria-selected', 'true');
      const target = btn.dataset.target;
      const panel = document.getElementById(target);
      if (panel) panel.classList.add('active');
      const subInit = SUBPANEL_INITS[target];
      if (subInit) subInit();
    });
  });

  document.querySelectorAll('#tab-debug .debug-presets [data-preset]').forEach((b) => {
    b.addEventListener('click', () => applyPreset(b.dataset.preset));
  });

  document.getElementById('btnDebugApply').addEventListener('click', applyAndReload);
  document.getElementById('btnDebugHardReload').addEventListener('click', emptyCacheAndReload);
  document.getElementById('btnDebugRemove').addEventListener('click', removeAndReload);
  document.getElementById('btnDebugRefresh').addEventListener('click', () => {
    loadCurrentTab().then(renderAll);
  });
  document.getElementById('btnDebugCopyUrl').addEventListener('click', () => {
    const url = buildTargetUrl();
    if (!url) return;
    navigator.clipboard.writeText(url).then(
      () => Toast.success('URL copied'),
      () => Toast.error('Copy failed'),
    );
  });
  document.getElementById('btnDebugAddCustom').addEventListener('click', () => {
    customParams.push({ key: '', value: '' });
    renderCustom();
    renderPreview();
    const list = document.getElementById('debugCustomList');
    const lastKey = list.querySelector('.debug-custom-row:last-child .debug-custom-key');
    if (lastKey) lastKey.focus();
  });

  renderTools();
}

/**
 * Eagerly check the active tab for live sap-* params and toggle the
 * "active" indicator on the Debug Fiori tab nav button. Called once
 * from main.js on DOMContentLoaded — independent of tab activation,
 * so the badge is visible without opening the Debug tab first.
 */
export async function markActiveDebugBadge() {
  const btn = document.getElementById('tab-debug-btn');
  if (!btn) return;
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const url = tab?.url || '';
    btn.classList.toggle('has-active-debug', urlHasSapParams(url));
  } catch {
    btn.classList.remove('has-active-debug');
  }
}

function urlHasSapParams(url) {
  if (!url) return false;
  try {
    const u = new URL(url);
    for (const k of u.searchParams.keys()) {
      if (k.startsWith('sap-')) return true;
    }
  } catch {
    /* ignore */
  }
  return false;
}

async function loadCurrentTab() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab) {
      currentTab = null;
      workingParams = {};
      customParams = [];
      return;
    }
    currentTab = { id: tab.id, url: tab.url || '' };
    const parsed = parseSapParamsFromUrl(currentTab.url);
    workingParams = parsed.known;
    customParams = parsed.custom;
  } catch (err) {
    Logger.warn('Debug mode: tab query failed', err);
    currentTab = null;
  }
}

function isFioriUrl(url) {
  if (!url) return false;
  return url.includes('/sap/bc/ui2/flp') ||
         url.includes('/sap/bc/ui5_ui5/') ||
         url.includes('/sap/bc/ui2/');
}

function parseSapParamsFromUrl(url) {
  const known = {};
  const custom = [];
  const knownKeys = new Set(KNOWN_PARAMS.map((p) => p.key));
  try {
    const u = new URL(url);
    u.searchParams.forEach((v, k) => {
      if (!k.startsWith('sap-')) return;
      if (knownKeys.has(k)) {
        known[k] = v;
      } else {
        custom.push({ key: k, value: v });
      }
    });
  } catch {
    /* not a parsable URL — ignore */
  }
  return { known, custom };
}

function buildTargetUrl() {
  if (!currentTab || !currentTab.url) return '';
  let u;
  try {
    u = new URL(currentTab.url);
  } catch {
    return '';
  }

  // Strip every existing sap-* param so unchecking a box really removes it.
  [...u.searchParams.keys()].forEach((k) => {
    if (k.startsWith('sap-')) u.searchParams.delete(k);
  });

  // Apply the known-param working set.
  Object.entries(workingParams).forEach(([k, v]) => {
    u.searchParams.set(k, v);
  });

  // Apply custom rows (only those with a non-empty key).
  customParams.forEach((row) => {
    const key = (row.key || '').trim();
    if (!key) return;
    u.searchParams.set(key, row.value || '');
  });

  return u.toString();
}

function renderAll() {
  renderHeader();
  renderCatalog();
  renderCustom();
  renderPreview();
  renderEnabledState();
}

function renderHeader() {
  const cur = document.getElementById('debugCurrentUrl');
  if (!cur) return;
  if (currentTab && currentTab.url) {
    cur.textContent = currentTab.url;
    cur.title = currentTab.url;
  } else {
    cur.textContent = '(no active tab)';
    cur.title = '';
  }
}

function suggestionsListId(key) {
  return 'debugParamSuggest_' + key.replace(/[^a-zA-Z0-9]/g, '_');
}

function getParamValueFromRow(row, key) {
  if (!row) return '';
  const customInput = row.querySelector(`.debug-param-custom[data-key="${CSS.escape(key)}"]`);
  const selectInput = row.querySelector(`.debug-param-select[data-key="${CSS.escape(key)}"]`);
  if (selectInput && selectInput.value === '__custom__') {
    return customInput ? customInput.value.trim() : '';
  }
  const input = row.querySelector(`.debug-param-val[data-key="${CSS.escape(key)}"]`);
  return input ? input.value : '';
}

function syncThemeCustomInput(row, enabled) {
  if (!row) return;
  const select = row.querySelector('.debug-param-select');
  const custom = row.querySelector('.debug-param-custom');
  if (!select || !custom) return;
  const showCustom = select.value === '__custom__';
  custom.classList.toggle('hidden', !showCustom);
  custom.disabled = !enabled || !showCustom;
}

function renderCatalog() {
  const host = document.getElementById('debugParamCatalog');
  host.innerHTML = '';

  KNOWN_PARAMS.forEach((p) => {
    const checked = Object.prototype.hasOwnProperty.call(workingParams, p.key);
    const value = checked ? workingParams[p.key] : p.val;

    const row = document.createElement('div');
    row.className = 'debug-param-row';

    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.className = 'debug-param-check';
    cb.dataset.key = p.key;
    cb.checked = checked;
    cb.id = 'debugParam_' + p.key;

    const label = document.createElement('label');
    label.className = 'debug-param-label';
    label.htmlFor = cb.id;
    label.title = p.key;
    const labelText = document.createElement('span');
    labelText.className = 'debug-param-text';
    labelText.textContent = p.label;
    const labelKey = document.createElement('code');
    labelKey.className = 'debug-param-key';
    labelKey.textContent = p.key;
    label.appendChild(labelText);
    label.appendChild(labelKey);

    row.appendChild(cb);
    row.appendChild(label);

    row.classList.toggle('is-active', checked);

    if (p.editable) {
      const hasSuggestions = Array.isArray(p.suggestions) && p.suggestions.length > 0;

      // Theme is easier to use as a proper dropdown than as datalist free text.
      if (p.key === 'sap-ui-theme' && hasSuggestions) {
        const wrap = document.createElement('div');
        wrap.className = 'debug-param-theme-wrap';

        const sel = document.createElement('select');
        sel.className = 'debug-param-val debug-param-select field-select';
        sel.dataset.key = p.key;
        sel.disabled = !checked;

        const hasCurrent = p.suggestions.includes(value);
        if (!hasCurrent && value) {
          const cur = document.createElement('option');
          cur.value = '__custom__';
          cur.textContent = 'Custom...';
          sel.appendChild(cur);
        }

        p.suggestions.forEach((s) => {
          const opt = document.createElement('option');
          opt.value = s;
          opt.textContent = s;
          sel.appendChild(opt);
        });

        if (hasCurrent) {
          const customOpt = document.createElement('option');
          customOpt.value = '__custom__';
          customOpt.textContent = 'Custom...';
          sel.appendChild(customOpt);
        }

        const customInput = document.createElement('input');
        customInput.type = 'text';
        customInput.className = 'debug-param-val debug-param-custom field-input';
        customInput.dataset.key = p.key;
        customInput.value = hasCurrent ? '' : value;
        customInput.placeholder = 'Enter theme id';
        customInput.spellcheck = false;
        customInput.autocomplete = 'off';
        customInput.disabled = !checked || hasCurrent;
        customInput.classList.toggle('hidden', hasCurrent);

        sel.value = hasCurrent ? value : '__custom__';
        wrap.appendChild(sel);
        wrap.appendChild(customInput);
        row.appendChild(wrap);
      } else {
        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'debug-param-val field-input';
        input.dataset.key = p.key;
        input.value = value;
        input.spellcheck = false;
        input.autocomplete = 'off';
        input.disabled = !checked;

        if (hasSuggestions) {
          const listId = suggestionsListId(p.key);
          input.setAttribute('list', listId);
          const dl = document.createElement('datalist');
          dl.id = listId;
          p.suggestions.forEach((s) => {
            const opt = document.createElement('option');
            opt.value = s;
            dl.appendChild(opt);
          });
          row.appendChild(input);
          row.appendChild(dl);
        } else {
          row.appendChild(input);
        }
      }
    } else {
      const fixed = document.createElement('code');
      fixed.className = 'debug-param-val-fixed';
      fixed.textContent = '= ' + p.val;
      row.appendChild(fixed);
    }

    host.appendChild(row);
  });

  host.addEventListener('change', onCatalogChange);
  host.addEventListener('input', onCatalogChange);
}

function onCatalogChange(e) {
  const t = e.target;
  const key = t.dataset.key;
  if (!key) return;

  if (t.classList.contains('debug-param-check')) {
    const row = t.closest('.debug-param-row');
    if (t.checked) {
      const def = KNOWN_PARAMS.find((p) => p.key === key);
      const nextValue = getParamValueFromRow(row, key);
      workingParams[key] = nextValue || def.val;
    } else {
      delete workingParams[key];
    }
    if (row) row.classList.toggle('is-active', t.checked);
    row?.querySelectorAll(`.debug-param-val[data-key="${CSS.escape(key)}"]`).forEach((input) => {
      input.disabled = !t.checked;
    });
    syncThemeCustomInput(row, t.checked);
  } else if (t.classList.contains('debug-param-val')) {
    const row = t.closest('.debug-param-row');
    if (t.classList.contains('debug-param-select')) {
      syncThemeCustomInput(row, Object.prototype.hasOwnProperty.call(workingParams, key));
    }
    if (Object.prototype.hasOwnProperty.call(workingParams, key)) {
      workingParams[key] = getParamValueFromRow(row, key);
    }
  }
  renderPreview();
}

function renderCustom() {
  const host = document.getElementById('debugCustomList');
  host.innerHTML = '';

  if (customParams.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'debug-custom-empty';
    empty.textContent = 'No custom parameters.';
    host.appendChild(empty);
    return;
  }

  customParams.forEach((row, idx) => {
    const rowEl = document.createElement('div');
    rowEl.className = 'debug-custom-row';

    const keyInput = document.createElement('input');
    keyInput.type = 'text';
    keyInput.className = 'field-input debug-custom-key';
    keyInput.placeholder = 'sap-…';
    keyInput.value = row.key;
    keyInput.spellcheck = false;
    keyInput.autocomplete = 'off';
    keyInput.addEventListener('input', () => {
      customParams[idx].key = keyInput.value;
      renderPreview();
    });

    const valInput = document.createElement('input');
    valInput.type = 'text';
    valInput.className = 'field-input debug-custom-val';
    valInput.placeholder = 'value';
    valInput.value = row.value;
    valInput.spellcheck = false;
    valInput.autocomplete = 'off';
    valInput.addEventListener('input', () => {
      customParams[idx].value = valInput.value;
      renderPreview();
    });

    const rmBtn = document.createElement('button');
    rmBtn.type = 'button';
    rmBtn.className = 'btn btn-ghost btn-sm debug-custom-rm';
    rmBtn.title = 'Remove';
    rmBtn.innerHTML = '<i class="fa-solid fa-xmark"></i>';
    rmBtn.addEventListener('click', () => {
      customParams.splice(idx, 1);
      renderCustom();
      renderPreview();
      // Disabled state can mutate after a row is removed (non-Fiori page).
      renderEnabledState();
    });

    rowEl.appendChild(keyInput);
    rowEl.appendChild(valInput);
    rowEl.appendChild(rmBtn);
    host.appendChild(rowEl);
  });
}

function renderTools() {
  const host = document.getElementById('debugToolsList');
  if (!host) return;
  host.innerHTML = '';
  Object.entries(UI5_SHORTCUTS).forEach(([id, sc]) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-ghost debug-tool-btn';
    btn.dataset.tool = id;
    btn.innerHTML =
      '<div class="debug-tool-header">' +
        '<i class="fa-solid ' + sc.icon + ' debug-tool-icon"></i>' +
        '<span class="debug-tool-label">' + sc.label + '</span>' +
        '<kbd class="debug-tool-combo">' + sc.combo + '</kbd>' +
      '</div>' +
      '<p class="debug-tool-desc">' + sc.desc + '</p>';
    btn.addEventListener('click', () => triggerUI5Shortcut(id));
    host.appendChild(btn);
  });
}

function renderPreview() {
  const previewEl = document.getElementById('debugPreviewUrl');
  const target = buildTargetUrl();
  previewEl.textContent = target || '(no preview)';
  previewEl.title = target;

  const countEl = document.getElementById('debugActiveCount');
  const total = Object.keys(workingParams).length +
                customParams.filter((r) => (r.key || '').trim()).length;
  if (total === 0) {
    countEl.textContent = '';
  } else {
    countEl.textContent = total + ' active';
  }

  updatePresetButtons();
}

function detectActivePreset() {
  if (customParams.length > 0) return null;
  const active = new Set(Object.keys(workingParams));
  if (active.size === 0) return 'clear';
  for (const [name, keys] of Object.entries(PRESETS)) {
    const preset = new Set(keys);
    if (active.size === preset.size && [...preset].every((k) => active.has(k))) return name;
  }
  return null;
}

function updatePresetButtons() {
  const current = detectActivePreset();
  document.querySelectorAll('#tab-debug .debug-presets [data-preset]').forEach((b) => {
    b.classList.toggle('is-active', b.dataset.preset === current);
  });
}

function renderEnabledState() {
  const fiori = isFioriUrl(currentTab?.url);
  const apply = document.getElementById('btnDebugApply');
  const hardReload = document.getElementById('btnDebugHardReload');
  const remove = document.getElementById('btnDebugRemove');
  const hint = document.getElementById('debugHint');
  const panel = document.getElementById('tab-debug');

  apply.disabled = !fiori;
  if (hardReload) hardReload.disabled = !fiori;
  remove.disabled = !fiori;
  const copyBtn = document.getElementById('btnDebugCopyUrl');
  if (copyBtn) copyBtn.disabled = !fiori;

  if (panel) panel.classList.toggle('debug-panel-disabled', !fiori);

  // Disable every interactive control inside the catalog, presets, custom
  // rows, and tools when the active tab isn't a Fiori page. The Refresh
  // button stays enabled so the user can re-detect after navigating.
  const sel = [
    '#debugParamCatalog input',
    '#tab-debug .debug-presets button',
    '#debugCustomList input',
    '#debugCustomList button',
    '#btnDebugAddCustom',
    '#debugToolsList button',
  ].join(', ');
  document.querySelectorAll(sel).forEach((el) => {
    el.disabled = !fiori;
  });
  const toolsSection = document.querySelector('.debug-tools-section');
  if (toolsSection) toolsSection.style.pointerEvents = fiori ? '' : 'none';

  if (!fiori) {
    hint.classList.remove('hidden');
    apply.title = 'Open a Fiori Launchpad page to apply debug parameters';
    if (hardReload) hardReload.title = apply.title;
    remove.title = apply.title;
  } else {
    hint.classList.add('hidden');
    apply.title = 'Reload the current tab with the selected parameters';
    if (hardReload) hardReload.title = 'Clear browser cache and force-reload this tab';
    remove.title = 'Reload the current tab with all sap-* parameters removed';
  }
}

function applyPreset(name) {
  if (name === 'clear') {
    workingParams = {};
  } else {
    const keys = PRESETS[name];
    if (!keys) return;
    keys.forEach((k) => {
      const def = KNOWN_PARAMS.find((p) => p.key === k);
      if (def) workingParams[k] = def.val;
    });
  }
  renderCatalog();
  renderPreview();
  renderEnabledState();
}

async function applyAndReload() {
  const url = buildTargetUrl();
  if (!url || !currentTab) {
    Toast.error('No URL to apply');
    return;
  }
  if (url === currentTab.url) {
    Toast.info('No changes to apply');
    return;
  }
  try {
    await chrome.tabs.update(currentTab.id, { url });
    Toast.success('Reloading with debug parameters');
    Logger.info('Debug params applied', { count: Object.keys(workingParams).length });
    setTimeout(() => window.close(), 250);
  } catch (err) {
    Toast.error('Could not reload tab');
    Logger.error('Debug apply failed', err);
  }
}

async function removeAndReload() {
  workingParams = {};
  customParams = [];
  renderCatalog();
  renderCustom();
  renderPreview();
  await applyAndReload();
}

async function emptyCacheAndReload() {
  if (!currentTab?.id) {
    Toast.error('No active tab to reload');
    return;
  }

  try {
    if (chrome.browsingData?.remove) {
      await chrome.browsingData.remove(
        { since: 0 },
        { cache: true, cacheStorage: true, serviceWorkers: true },
      );
      Logger.info('Debug cache clear complete');
    } else {
      Logger.warn('browsingData API unavailable; doing bypass-cache reload only');
    }

    await chrome.tabs.reload(currentTab.id, { bypassCache: true });
    Toast.success('Cache cleared. Reloading tab');
    setTimeout(() => window.close(), 250);
  } catch (err) {
    Toast.error('Could not clear cache and reload');
    Logger.error('Debug hard reload failed', err);
  }
}

/**
 * Trigger a UI5 support tool inside the active tab's main world.
 *
 * Two redundant paths run on every click:
 *   1. Synthetic KeyboardEvent dispatch on document/window/body, with
 *      `keyCode`/`which` getters patched in (the constructor options for
 *      those legacy fields are silently dropped by modern Chrome — UI5's
 *      hotkey handler reads `oEvent.keyCode`, so without the patch the
 *      dispatched event was being ignored).
 *   2. Direct call into the UI5 API for the matching tool, when reachable.
 *      These are the same module paths the real keystroke ends up calling.
 */
async function triggerUI5Shortcut(toolId) {
  const sc = UI5_SHORTCUTS[toolId];
  if (!sc || !currentTab) return;

  try {
    const [{ result } = {}] = await chrome.scripting.executeScript({
      target: { tabId: currentTab.id },
      world: 'MAIN',
      func: async (cfg) => {
        const out = { ok: true, hasUI5: false, dispatched: false, apiCalled: false };

        const requireUi5 = (modules) => new Promise((resolve, reject) => {
          window.sap.ui.require(
            modules,
            (...loaded) => resolve(loaded),
            (err) => reject(err || new Error('sap.ui.require failed')),
          );
        });

        const loadSupportLibrary = () => {
          const core = window.sap.ui.getCore && window.sap.ui.getCore();
          if (!core || typeof core.loadLibrary !== 'function') {
            return Promise.resolve();
          }
          return Promise.resolve(core.loadLibrary('sap.ui.support', { async: true }));
        };

        const makeEvent = () => {
          const ev = new KeyboardEvent('keydown', {
            key: cfg.key,
            code: cfg.code,
            ctrlKey: cfg.ctrlKey,
            altKey: cfg.altKey,
            shiftKey: cfg.shiftKey,
            bubbles: true,
            cancelable: true,
            composed: true,
          });
          // KeyboardEvent constructor silently ignores keyCode/which in
          // modern Chrome — they always read 0. UI5's listener checks
          // oEvent.keyCode, so override the getters.
          Object.defineProperty(ev, 'keyCode', { get: () => cfg.keyCode });
          Object.defineProperty(ev, 'which', { get: () => cfg.keyCode });
          Object.defineProperty(ev, 'charCode', { get: () => 0 });
          return ev;
        };

        try {
          document.dispatchEvent(makeEvent());
          window.dispatchEvent(makeEvent());
          if (document.body) document.body.dispatchEvent(makeEvent());
          out.dispatched = true;
        } catch (e) {
          out.dispatchError = String(e && e.message);
        }

        out.hasUI5 = typeof window.sap !== 'undefined' &&
                     typeof window.sap.ui !== 'undefined' &&
                     typeof window.sap.ui.require === 'function';

        if (out.hasUI5) {
          try {
            if (cfg.toolId === 'tech-info') {
              // TechnicalInfo.open() expects a config-getter callback —
              // without it some UI5 versions throw inside the dialog.
              const [TI] = await requireUi5(['sap/ui/core/support/techinfo/TechnicalInfo']);
              if (TI && typeof TI.open === 'function') {
                TI.open(function () {
                  return { modules: [], libraries: [], loadedLibraries: [] };
                });
                out.apiCalled = true;
              } else {
                out.apiError = 'TechnicalInfo.open not available';
              }
            } else if (cfg.toolId === 'diagnostics') {
              const [Support] = await requireUi5(['sap/ui/core/support/Support']);
              if (Support && typeof Support.getStub === 'function') {
                const stub = Support.getStub('APPLICATION');
                if (stub && typeof stub.openSupportTool === 'function') {
                  stub.openSupportTool();
                  out.apiCalled = true;
                } else {
                  out.apiError = 'openSupportTool unavailable';
                }
              } else {
                out.apiError = 'Support.getStub unavailable';
              }
            } else if (cfg.toolId === 'support-assistant') {
              // sap.ui.support is NOT loaded on most Fiori apps by default.
              // Load the library first, initialize support rules, then
              // explicitly open the support tool for the first invocation.
              await loadSupportLibrary();
              const [Bootstrap, Support] = await requireUi5([
                'sap/ui/support/Bootstrap',
                'sap/ui/core/support/Support',
              ]);
              if (Bootstrap && typeof Bootstrap.initSupportRules === 'function') {
                Bootstrap.initSupportRules(['true', 'silent']);
                out.apiCalled = true;
                if (Support && typeof Support.getStub === 'function') {
                  const stub = Support.getStub('APPLICATION');
                  if (stub && typeof stub.openSupportTool === 'function') {
                    stub.openSupportTool();
                  }
                }
              } else {
                out.apiError = 'Bootstrap.initSupportRules unavailable';
              }
            } else if (cfg.toolId === 'inspector') {
              // The UI5 Inspector Chrome extension registers its own
              // keydown listener on the page via a content script. The
              // synthetic dispatch above is the only path; there is no
              // public API. If the extension isn't installed, nothing
              // happens — that is a user-side condition we can't detect.
              out.apiCalled = out.dispatched;
            }
          } catch (e) {
            out.apiError = String(e && e.message);
          }
        }

        return out;
      },
      args: [{
        toolId,
        key: sc.key,
        code: sc.code,
        keyCode: sc.keyCode,
        ctrlKey: sc.modifiers.ctrlKey,
        altKey: sc.modifiers.altKey,
        shiftKey: sc.modifiers.shiftKey,
      }],
    });

    if (!result) {
      Toast.error(sc.label + ' could not be triggered');
      return;
    }
    Logger.info('UI5 shortcut result', { tool: toolId, ...result });

    if (!result.hasUI5) {
      Toast.warning(sc.label + ': UI5 not detected on this page');
      return;
    }
    if (!result.dispatched && !result.apiCalled) {
      Toast.error(sc.label + ' could not be triggered');
      return;
    }
    Toast.success(sc.label + ' triggered');
  } catch (err) {
    Logger.error('UI5 shortcut dispatch failed', err);
    Toast.error('Could not access the active tab');
  }
}
