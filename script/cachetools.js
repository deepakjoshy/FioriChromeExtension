/**
 * cachetools.js — Launchpad Cache Tools tab.
 *
 * Centralizes cache-busting actions for the Fiori Launchpad page in the
 * active tab: bypass-cache reload, browser cache wipe, UI5/FLP cache
 * buster, theme reload, and page-side localStorage/IndexedDB clear.
 */

import { Toast } from './notification.js';
import { Logger } from './logger.js';

let currentTab = null;
let isInitialized = false;

export function initCacheTools() {
  if (!isInitialized) {
    isInitialized = true;
    document.getElementById('btnCacheBypassReload').addEventListener('click', bypassCacheReload);
    document.getElementById('btnCacheBrowserClear').addEventListener('click', clearBrowserCacheAndReload);
    document.getElementById('btnCacheBustReload').addEventListener('click', ui5CacheBusterReload);
    document.getElementById('btnCacheThemeReload').addEventListener('click', themeReload);
    document.getElementById('btnCacheStorageClear').addEventListener('click', clearPageStorage);
  }
  void loadAndRender();
}

async function loadAndRender() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    currentTab = tab ? { id: tab.id, url: tab.url || '' } : null;
  } catch (err) {
    Logger.warn('Cache tools: tab query failed', err);
    currentTab = null;
  }
  renderState();
}

function isFioriUrl(url) {
  if (!url) return false;
  return (
    url.includes('/sap/bc/ui2/flp') ||
    url.includes('/sap/bc/ui5_ui5/') ||
    url.includes('/sap/bc/ui2/')
  );
}

function parseUrl() {
  if (!currentTab?.url) return null;
  try {
    return new URL(currentTab.url);
  } catch {
    return null;
  }
}

function getParamsSnapshot(url) {
  const out = {
    sapClient: '',
    sapLanguage: '',
    sapTheme: '',
    sapUiTheme: '',
    cacheBuster: '',
  };
  if (!url) return out;
  out.sapClient = url.searchParams.get('sap-client') || '';
  out.sapLanguage =
    url.searchParams.get('sap-language') || url.searchParams.get('sap-ui-language') || '';
  out.sapTheme = url.searchParams.get('sap-theme') || '';
  out.sapUiTheme = url.searchParams.get('sap-ui-theme') || '';
  out.cacheBuster = url.searchParams.get('sap-ui-xx-cache-buster') || '';
  return out;
}

function renderState() {
  const hostEl = document.getElementById('cacheCurrentHost');
  const urlEl = document.getElementById('cacheCurrentUrl');
  const paramsEl = document.getElementById('cacheCurrentParams');
  const fiori = isFioriUrl(currentTab?.url);

  const url = parseUrl();
  hostEl.textContent = url ? url.host : '(no active tab)';
  urlEl.textContent = currentTab?.url || '—';
  urlEl.title = currentTab?.url || '';

  const snap = getParamsSnapshot(url);
  paramsEl.innerHTML = '';
  paramsEl.appendChild(makePill('sap-client', snap.sapClient));
  paramsEl.appendChild(makePill('sap-language', snap.sapLanguage));
  paramsEl.appendChild(makePill('sap-theme', snap.sapTheme || snap.sapUiTheme));
  paramsEl.appendChild(makePill('cache-buster', snap.cacheBuster));

  document.getElementById('debugHint')?.classList.toggle('hidden', fiori);

  setActionsEnabled(fiori);
}

function makePill(label, value) {
  const pill = document.createElement('span');
  pill.className = 'cache-param-pill';
  if (!value) pill.classList.add('cache-param-pill-empty');
  const k = document.createElement('span');
  k.className = 'cache-param-key';
  k.textContent = label;
  const v = document.createElement('span');
  v.className = 'cache-param-val';
  v.textContent = value || '—';
  pill.appendChild(k);
  pill.appendChild(v);
  return pill;
}

function setActionsEnabled(fiori) {
  document.querySelectorAll('#debugPanelCache .cache-action-btn').forEach((b) => {
    b.disabled = !fiori;
  });
}

/* ── Actions ────────────────────────────────────────── */

async function bypassCacheReload() {
  if (!ensureTab()) return;
  try {
    await chrome.tabs.reload(currentTab.id, { bypassCache: true });
    Toast.success('Reloading without cache');
    Logger.info('Cache: bypass-cache reload');
    setTimeout(() => window.close(), 250);
  } catch (err) {
    Toast.error('Reload failed');
    Logger.error('Bypass-cache reload failed', err);
  }
}

async function clearBrowserCacheAndReload() {
  if (!ensureTab()) return;
  try {
    if (chrome.browsingData?.remove) {
      await chrome.browsingData.remove(
        { since: 0 },
        { cache: true, cacheStorage: true, serviceWorkers: true }
      );
      Logger.info('Cache: browser cache cleared');
    } else {
      Logger.warn('browsingData API unavailable; doing bypass-cache reload only');
    }
    await chrome.tabs.reload(currentTab.id, { bypassCache: true });
    Toast.success('Browser cache cleared. Reloading');
    setTimeout(() => window.close(), 250);
  } catch (err) {
    Toast.error('Could not clear cache');
    Logger.error('Browser cache clear failed', err);
  }
}

async function ui5CacheBusterReload() {
  if (!ensureTab()) return;
  const url = parseUrl();
  if (!url) {
    Toast.error('Cannot parse current URL');
    return;
  }
  url.searchParams.set('sap-ui-xx-cache-buster', String(Date.now()));
  url.searchParams.set('sap-ushell-nocache', 'true');
  try {
    await chrome.tabs.update(currentTab.id, { url: url.toString() });
    Toast.success('Reloading with UI5 cache buster');
    Logger.info('Cache: UI5 cache buster applied');
    setTimeout(() => window.close(), 250);
  } catch (err) {
    Toast.error('Reload failed');
    Logger.error('UI5 cache buster reload failed', err);
  }
}

async function themeReload() {
  if (!ensureTab()) return;
  const url = parseUrl();
  if (!url) {
    Toast.error('Cannot parse current URL');
    return;
  }
  // Bust the theme cache by re-asserting the current theme + a fresh buster.
  // If no theme is set on the URL, probe the page for the current theme so
  // the reload is a no-op visually but bypasses the theme cache.
  let theme = url.searchParams.get('sap-theme') || url.searchParams.get('sap-ui-theme') || '';
  if (!theme) {
    theme = await readPageTheme();
  }
  if (theme) {
    url.searchParams.set('sap-ui-theme', theme);
  }
  url.searchParams.set('sap-ui-xx-cache-buster', String(Date.now()));
  try {
    await chrome.tabs.update(currentTab.id, { url: url.toString() });
    Toast.success(theme ? 'Reloading theme: ' + theme : 'Reloading with theme cache buster');
    setTimeout(() => window.close(), 250);
  } catch (err) {
    Toast.error('Reload failed');
    Logger.error('Theme reload failed', err);
  }
}

async function readPageTheme() {
  try {
    const [{ result } = {}] = await chrome.scripting.executeScript({
      target: { tabId: currentTab.id },
      world: 'MAIN',
      func: () => {
        try {
          return window.sap?.ui?.getCore?.()?.getConfiguration?.()?.getTheme?.() || '';
        } catch {
          return '';
        }
      },
    });
    return result || '';
  } catch {
    return '';
  }
}

async function clearPageStorage() {
  if (!ensureTab()) return;
  try {
    const [{ result } = {}] = await chrome.scripting.executeScript({
      target: { tabId: currentTab.id },
      world: 'MAIN',
      func: async () => {
        const out = { localStorage: 0, sessionStorage: 0, indexedDb: 0, errors: [] };
        try {
          out.localStorage = localStorage.length;
          localStorage.clear();
        } catch (e) {
          out.errors.push('localStorage: ' + (e && e.message));
        }
        try {
          out.sessionStorage = sessionStorage.length;
          sessionStorage.clear();
        } catch (e) {
          out.errors.push('sessionStorage: ' + (e && e.message));
        }
        try {
          if (typeof indexedDB.databases === 'function') {
            const dbs = await indexedDB.databases();
            for (const db of dbs) {
              if (db && db.name) {
                indexedDB.deleteDatabase(db.name);
                out.indexedDb += 1;
              }
            }
          }
        } catch (e) {
          out.errors.push('indexedDB: ' + (e && e.message));
        }
        return out;
      },
    });

    if (!result) {
      Toast.error('Could not access page storage');
      return;
    }
    const summary =
      result.localStorage +
      ' localStorage · ' +
      result.sessionStorage +
      ' sessionStorage · ' +
      result.indexedDb +
      ' IndexedDB';
    Toast.success('Cleared: ' + summary);
    Logger.info('Cache: page storage cleared', result);
    await chrome.tabs.reload(currentTab.id, { bypassCache: true });
    setTimeout(() => window.close(), 250);
  } catch (err) {
    Toast.error('Could not clear page storage');
    Logger.error('Page storage clear failed', err);
  }
}

function ensureTab() {
  if (!currentTab?.id) {
    Toast.error('No active tab');
    return false;
  }
  if (!isFioriUrl(currentTab.url)) {
    Toast.warning('Active tab is not a Fiori page');
    return false;
  }
  return true;
}
