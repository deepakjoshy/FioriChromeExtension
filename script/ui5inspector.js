/**
 * ui5inspector.js — UI5 Version & Bootstrap Inspector tab.
 *
 * Reads the active tab in MAIN world to extract UI5 runtime metadata —
 * version, configuration, loaded libraries, bootstrap attributes, the
 * running component, and the FLP shell config — then renders the result
 * in collapsible sections. A "Copy report" button serializes everything
 * as a markdown block ready to paste into a support ticket.
 *
 * Read-only: no page state is mutated.
 */

import { Toast } from './notification.js';
import { Logger } from './logger.js';

let isInitialized = false;
let lastReport = null;

export function initUI5Inspector() {
  if (!isInitialized) {
    isInitialized = true;
    document.getElementById('btnUI5Copy').addEventListener('click', copyReport);
  }
  void runInspect();
}

function isFioriUrl(url) {
  if (!url) return false;
  return (
    url.includes('/sap/bc/ui2/flp') ||
    url.includes('/sap/bc/ui5_ui5/') ||
    url.includes('/sap/bc/ui2/')
  );
}

async function runInspect() {
  const copyBtn = document.getElementById('btnUI5Copy');
  const host = document.getElementById('ui5InspectorBody');

  copyBtn.disabled = true;
  host.innerHTML =
    '<div class="ui5-loading"><i class="fa-solid fa-spinner fa-spin"></i> Probing active tab...</div>';

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    document.getElementById('debugHint')?.classList.toggle('hidden', isFioriUrl(tab?.url));

    if (!tab?.id) {
      renderEmpty(host, 'No active browser tab found.');
      return;
    }

    const [{ result } = {}] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      world: 'MAIN',
      func: collectUI5Snapshot,
    });

    if (!result) {
      renderEmpty(host, 'Could not read the active tab. Try reopening the popup.');
      return;
    }

    if (!result.hasUI5) {
      renderEmpty(host, 'No UI5 runtime detected on this page.');
      return;
    }

    lastReport = { ...result, capturedAt: new Date().toISOString(), tabUrl: tab.url || '' };
    renderReport(host, lastReport);
    copyBtn.disabled = false;
  } catch (err) {
    const msg = err?.message ?? '';
    const isExpected =
      msg.includes('chrome://') ||
      msg.includes('extensions gallery') ||
      msg.includes('Cannot access a chrome') ||
      msg.includes('Cannot access contents of url');
    if (!isExpected) {
      Logger.error('UI5 inspector failed', err);
    }
    renderEmpty(host, 'Could not access the active tab. Try reopening the popup.');
  }
}

function renderEmpty(host, message) {
  lastReport = null;
  host.innerHTML =
    '<div class="ui5-empty ui5-empty-block"><i class="fa-solid fa-circle-info"></i> ' +
    String(message).replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c]) +
    '</div>';
  document.getElementById('btnUI5Copy').disabled = true;
}

/* ── Page-injected probe (MAIN world) ────────────────── */

function collectUI5Snapshot() {
  const out = {
    hasUI5: false,
    location: { href: location.href, host: location.host, pathname: location.pathname },
    core: {},
    config: {},
    bootstrap: null,
    component: null,
    libraries: [],
    shellConfig: null,
    resources: { total: 0, ui5Total: 0, cached: 0, ui5Bytes: 0, slowest: [] },
  };

  const sapNs = typeof window.sap !== 'undefined' ? window.sap : null;
  if (!sapNs || !sapNs.ui) {
    return out;
  }
  out.hasUI5 = true;

  // ── Core / version ──
  try {
    out.core.version = sapNs.ui.version || '';
    out.core.buildTimestamp = sapNs.ui.buildinfo?.buildtime || '';
  } catch (e) {
    out.core.error = String(e && e.message);
  }

  // ── Configuration ──
  try {
    const core = typeof sapNs.ui.getCore === 'function' ? sapNs.ui.getCore() : null;
    const cfg = core && core.getConfiguration ? core.getConfiguration() : null;
    if (cfg) {
      out.config.theme = safeCall(() => cfg.getTheme());
      out.config.language = safeCall(() => cfg.getLanguage());
      out.config.languageTag = safeCall(
        () => cfg.getLanguageTag && cfg.getLanguageTag().toString()
      );
      out.config.locale = safeCall(() => cfg.getLocale && cfg.getLocale().toString());
      out.config.rtl = safeCall(() => cfg.getRTL());
      out.config.calendarType = safeCall(() => cfg.getCalendarType && cfg.getCalendarType());
      out.config.compatVersion = safeCall(
        () => cfg.getCompatibilityVersion && String(cfg.getCompatibilityVersion())
      );
      out.config.formatLocale = safeCall(
        () => cfg.getFormatSettings && cfg.getFormatSettings().getFormatLocale().toString()
      );
      out.config.animation = safeCall(() => cfg.getAnimation && cfg.getAnimation());
      out.config.debug = safeCall(() => cfg.getDebug && cfg.getDebug());
    }

    // sap-client / language come from the URL when sap.ushell.Container isn't ready.
    const params = new URLSearchParams(location.search);
    out.config.sapClient = params.get('sap-client') || '';
    out.config.urlLanguage = params.get('sap-language') || params.get('sap-ui-language') || '';
  } catch (e) {
    out.config.error = String(e && e.message);
  }

  // ── Bootstrap script ──
  try {
    const boot = document.getElementById('sap-ui-bootstrap');
    if (boot) {
      const attrs = {};
      for (const a of boot.attributes) {
        if (a.name === 'src' || a.name.startsWith('data-sap-ui-')) {
          attrs[a.name] = a.value;
        }
      }
      out.bootstrap = {
        src: boot.getAttribute('src') || '',
        attrs,
      };
    }
  } catch (e) {
    out.bootstrap = { error: String(e && e.message) };
  }

  // ── Active component / running app ──
  try {
    const lifecycle = sapNs.ushell?.Container?.getService?.('AppLifeCycle');
    const currentApp = lifecycle?.getCurrentApplication?.();
    const componentInstance = currentApp?.componentInstance;
    if (componentInstance) {
      const sapApp = safeCall(() => componentInstance.getManifestEntry('sap.app')) || {};
      const sapUi5 = safeCall(() => componentInstance.getManifestEntry('sap.ui5')) || {};
      out.component = {
        id: safeCall(() => componentInstance.getId()),
        manifestId: sapApp.id || '',
        appVersion: sapApp.applicationVersion?.version || '',
        title: sapApp.title || '',
        type: sapApp.type || '',
        componentName: safeCall(() => componentInstance.getMetadata().getComponentName()),
        dataSources: Object.keys(sapApp.dataSources || {}),
        dependencies: Object.keys(sapUi5.dependencies?.libs || {}),
      };
    }
  } catch (e) {
    out.component = { error: String(e && e.message) };
  }

  // ── Loaded libraries ──
  try {
    const core = typeof sapNs.ui.getCore === 'function' ? sapNs.ui.getCore() : null;
    const libs = core && core.getLoadedLibraries ? core.getLoadedLibraries() : {};
    out.libraries = Object.keys(libs)
      .sort()
      .map((name) => ({
        name,
        version: libs[name]?.version || '',
      }));
  } catch (e) {
    out.libraries = [{ name: '(error)', version: String(e && e.message) }];
  }

  // ── FLP shell config ──
  try {
    const shell = window['sap-ushell-config'];
    if (shell && typeof shell === 'object') {
      const renderers = shell.renderers ? Object.keys(shell.renderers) : [];
      const services = shell.services ? Object.keys(shell.services).sort() : [];
      const apps = shell.applications ? Object.keys(shell.applications).length : 0;
      const platform = shell.platform || '';
      const ushellVersion = shell.ushell?.version || '';
      out.shellConfig = {
        present: true,
        platform,
        ushellVersion,
        defaultRenderer: shell.defaultRenderer || '',
        renderers,
        services,
        applicationsCount: apps,
        plugins:
          shell.bootstrapPlugins && typeof shell.bootstrapPlugins === 'object'
            ? Object.keys(shell.bootstrapPlugins)
            : [],
      };
    } else {
      out.shellConfig = { present: false };
    }
  } catch (e) {
    out.shellConfig = { present: false, error: String(e && e.message) };
  }

  // ── Resource performance ──
  try {
    const entries = performance.getEntriesByType('resource');
    let ui5Bytes = 0;
    let cached = 0;
    const ui5Entries = entries.filter(
      (e) => /\/(resources|sap-ui-core)/.test(e.name) || /sap-ui-/.test(e.name)
    );
    ui5Entries.forEach((e) => {
      ui5Bytes += e.transferSize || 0;
      if (e.transferSize === 0 && e.decodedBodySize > 0) cached += 1;
    });
    out.resources.total = entries.length;
    out.resources.ui5Total = ui5Entries.length;
    out.resources.cached = cached;
    out.resources.ui5Bytes = ui5Bytes;
    out.resources.slowest = ui5Entries
      .slice()
      .sort((a, b) => b.duration - a.duration)
      .slice(0, 5)
      .map((e) => ({
        name: e.name.split('?')[0].slice(-90),
        duration: Math.round(e.duration),
        size: e.transferSize || 0,
      }));
  } catch {
    /* perf API not always available */
  }

  return out;

  function safeCall(fn) {
    try {
      const v = fn();
      return v === undefined ? '' : v;
    } catch {
      return '';
    }
  }
}

/* ── Rendering ────────────────────────────────────────── */

function renderReport(host, r) {
  host.innerHTML = '';
  host.appendChild(sectionCore(r));
  host.appendChild(sectionConfig(r));
  host.appendChild(sectionComponent(r));
  host.appendChild(sectionBootstrap(r));
  host.appendChild(sectionShellConfig(r));
  host.appendChild(sectionLibraries(r));
  host.appendChild(sectionResources(r));
}

function row(label, value, opts = {}) {
  const r = document.createElement('div');
  r.className = 'ui5-row';
  const l = document.createElement('span');
  l.className = 'ui5-row-label';
  l.textContent = label;
  const v = document.createElement('span');
  v.className = 'ui5-row-value' + (opts.mono ? ' ui5-mono' : '');
  v.textContent = value === '' || value === undefined || value === null ? '—' : String(value);
  if (opts.title) v.title = String(value);
  r.appendChild(l);
  r.appendChild(v);
  return r;
}

function makeSection(title, expanded = true) {
  const wrap = document.createElement('details');
  wrap.className = 'ui5-section';
  if (expanded) wrap.open = true;
  const summary = document.createElement('summary');
  summary.className = 'ui5-section-title';
  summary.textContent = title;
  wrap.appendChild(summary);
  return wrap;
}

function sectionCore(r) {
  const s = makeSection('UI5 Core');
  s.appendChild(row('Version', r.core.version));
  s.appendChild(row('Build', r.core.buildTimestamp));
  s.appendChild(row('Page', r.location.host + r.location.pathname, { title: true }));
  return s;
}

function sectionConfig(r) {
  const s = makeSection('Configuration');
  s.appendChild(row('Theme', r.config.theme));
  s.appendChild(row('Language', r.config.language));
  s.appendChild(row('Locale', r.config.locale));
  s.appendChild(row('Calendar', r.config.calendarType));
  s.appendChild(row('RTL', r.config.rtl === true ? 'true' : r.config.rtl === false ? 'false' : ''));
  s.appendChild(row('Animation', r.config.animation));
  s.appendChild(
    row('Debug', r.config.debug === true ? 'true' : r.config.debug === false ? 'false' : '')
  );
  s.appendChild(row('Compat. version', r.config.compatVersion));
  s.appendChild(row('sap-client', r.config.sapClient));
  s.appendChild(row('sap-language (URL)', r.config.urlLanguage));
  return s;
}

function sectionComponent(r) {
  const s = makeSection('Active Component');
  if (!r.component) {
    const empty = document.createElement('div');
    empty.className = 'ui5-empty';
    empty.textContent = 'No running app component detected (FLP home or app shell?).';
    s.appendChild(empty);
    return s;
  }
  s.appendChild(row('Manifest ID', r.component.manifestId));
  s.appendChild(row('Title', r.component.title));
  s.appendChild(row('Version', r.component.appVersion));
  s.appendChild(row('Type', r.component.type));
  s.appendChild(row('Component name', r.component.componentName, { mono: true }));
  s.appendChild(row('Component ID', r.component.id, { mono: true }));
  if (r.component.dataSources?.length) {
    s.appendChild(row('Data sources', r.component.dataSources.join(', ')));
  }
  if (r.component.dependencies?.length) {
    s.appendChild(row('Declared libs', r.component.dependencies.join(', ')));
  }
  return s;
}

function sectionBootstrap(r) {
  const s = makeSection('Bootstrap', false);
  if (!r.bootstrap) {
    const empty = document.createElement('div');
    empty.className = 'ui5-empty';
    empty.textContent = 'No <script id="sap-ui-bootstrap"> found.';
    s.appendChild(empty);
    return s;
  }
  s.appendChild(row('src', r.bootstrap.src, { mono: true, title: true }));
  Object.entries(r.bootstrap.attrs || {}).forEach(([k, v]) => {
    if (k === 'src') return;
    s.appendChild(row(k, v, { mono: true, title: true }));
  });
  return s;
}

function sectionShellConfig(r) {
  const s = makeSection('FLP Shell Config', false);
  if (!r.shellConfig?.present) {
    const empty = document.createElement('div');
    empty.className = 'ui5-empty';
    empty.textContent = 'window["sap-ushell-config"] not present (likely not an FLP page).';
    s.appendChild(empty);
    return s;
  }
  s.appendChild(row('Platform', r.shellConfig.platform));
  s.appendChild(row('uShell version', r.shellConfig.ushellVersion));
  s.appendChild(row('Default renderer', r.shellConfig.defaultRenderer));
  s.appendChild(row('Renderers', (r.shellConfig.renderers || []).join(', ')));
  s.appendChild(row('Services', String((r.shellConfig.services || []).length)));
  s.appendChild(row('Applications', String(r.shellConfig.applicationsCount || 0)));
  s.appendChild(row('Bootstrap plugins', (r.shellConfig.plugins || []).join(', ') || '—'));
  return s;
}

function sectionLibraries(r) {
  const s = makeSection('Loaded Libraries (' + r.libraries.length + ')', false);
  if (!r.libraries.length) {
    const empty = document.createElement('div');
    empty.className = 'ui5-empty';
    empty.textContent = 'No libraries reported.';
    s.appendChild(empty);
    return s;
  }
  const coreVer = r.core.version || '';
  const list = document.createElement('div');
  list.className = 'ui5-lib-list';
  r.libraries.forEach((lib) => {
    const item = document.createElement('div');
    item.className = 'ui5-lib-item';
    if (coreVer && lib.version && lib.version !== coreVer) {
      item.classList.add('ui5-lib-mismatch');
      item.title = 'Version differs from sap.ui.core (' + coreVer + ')';
    }
    const name = document.createElement('span');
    name.className = 'ui5-lib-name';
    name.textContent = lib.name;
    const ver = document.createElement('span');
    ver.className = 'ui5-lib-version';
    ver.textContent = lib.version || '—';
    item.appendChild(name);
    item.appendChild(ver);
    list.appendChild(item);
  });
  s.appendChild(list);
  return s;
}

function sectionResources(r) {
  const s = makeSection('Resources & Performance', false);
  if (!r.resources?.total) {
    const empty = document.createElement('div');
    empty.className = 'ui5-empty';
    empty.textContent = 'No resource timings available.';
    s.appendChild(empty);
    return s;
  }
  s.appendChild(row('Total resources', r.resources.total));
  s.appendChild(row('UI5 resources', r.resources.ui5Total));
  s.appendChild(row('UI5 cached', r.resources.cached));
  s.appendChild(row('UI5 transfer', formatBytes(r.resources.ui5Bytes)));

  if (r.resources.slowest?.length) {
    const slowHeader = document.createElement('p');
    slowHeader.className = 'section-label ui5-subheader';
    slowHeader.textContent = 'Slowest UI5 fetches';
    s.appendChild(slowHeader);
    r.resources.slowest.forEach((e) => {
      s.appendChild(
        row(e.duration + ' ms · ' + formatBytes(e.size), e.name, { mono: true, title: true })
      );
    });
  }
  return s;
}

function formatBytes(bytes) {
  if (!bytes) return '0 B';
  const k = 1024;
  const units = ['B', 'KB', 'MB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(k)));
  return (bytes / Math.pow(k, i)).toFixed(i === 0 ? 0 : 1) + ' ' + units[i];
}

/* ── Copy report ──────────────────────────────────────── */

function copyReport() {
  if (!lastReport) return;
  const r = lastReport;
  const lines = [];
  lines.push('## UI5 Runtime Report');
  lines.push('Captured: ' + r.capturedAt);
  lines.push('Page: ' + r.tabUrl);
  lines.push('');
  lines.push('### Core');
  lines.push('- Version: ' + (r.core.version || '—'));
  lines.push('- Build: ' + (r.core.buildTimestamp || '—'));
  lines.push('');
  lines.push('### Configuration');
  [
    'theme',
    'language',
    'locale',
    'rtl',
    'calendarType',
    'animation',
    'debug',
    'compatVersion',
    'sapClient',
    'urlLanguage',
  ].forEach((k) => {
    lines.push(
      '- ' + k + ': ' + (r.config[k] === '' || r.config[k] === undefined ? '—' : r.config[k])
    );
  });
  lines.push('');
  lines.push('### Active Component');
  if (r.component) {
    ['manifestId', 'title', 'appVersion', 'type', 'componentName', 'id'].forEach((k) => {
      lines.push('- ' + k + ': ' + (r.component[k] || '—'));
    });
  } else {
    lines.push('- (none)');
  }
  lines.push('');
  lines.push('### Bootstrap');
  if (r.bootstrap) {
    lines.push('- src: `' + (r.bootstrap.src || '—') + '`');
    Object.entries(r.bootstrap.attrs || {}).forEach(([k, v]) => {
      if (k === 'src') return;
      lines.push('- ' + k + ': `' + v + '`');
    });
  } else {
    lines.push('- (none)');
  }
  lines.push('');
  lines.push('### Loaded Libraries (' + r.libraries.length + ')');
  r.libraries.forEach((lib) => {
    lines.push('- ' + lib.name + ' @ ' + (lib.version || '—'));
  });
  lines.push('');
  lines.push('### Resources');
  lines.push('- Total: ' + r.resources.total);
  lines.push('- UI5: ' + r.resources.ui5Total + ' (' + formatBytes(r.resources.ui5Bytes) + ')');
  lines.push('- UI5 cached: ' + r.resources.cached);

  const text = lines.join('\n');
  navigator.clipboard.writeText(text).then(
    () => Toast.success('Report copied'),
    () => Toast.error('Copy failed')
  );
}
