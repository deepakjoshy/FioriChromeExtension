/**
 * tcodelookup.js — T-Code to Fiori App Lookup tab.
 * Queries the AppListResult OData entity by TRANSACTION_MATCH field.
 */

import { Logger } from './logger.js';
import { FETCH_TIMEOUT_MS, API_BASE } from './constants.js';
import { esc, safeHref } from './appinfo/html-utils.js';
import { fetchWithSignal } from './appinfo/api.js';

const APP_LIB_VIEWER = 'https://fioriappslibrary.hana.ondemand.com/sap/fix/externalViewer/';

export function initTCodeLookup() {
  const input = document.getElementById('tcodeInput');
  const btn = document.getElementById('btnTCodeSearch');
  const resultsEl = document.getElementById('tcodeResults');

  let activeController = null;

  input.addEventListener('input', () => {
    input.value = input.value.toUpperCase().replace(/[^A-Z0-9_\-/]/g, '');
  });

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') runSearch();
  });

  btn.addEventListener('click', runSearch);

  resultsEl.addEventListener('click', (e) => {
    const actionBtn = e.target.closest('.btn-tcode-appinfo');
    if (actionBtn) openInAppInfo(actionBtn.dataset.fioriid);
  });

  async function runSearch() {
    const tcode = input.value.trim();
    if (!tcode) return;

    if (activeController) activeController.abort();
    activeController = new AbortController();
    const signal = activeController.signal;
    const timer = setTimeout(() => activeController.abort(), FETCH_TIMEOUT_MS);

    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Searching\u2026';
    resultsEl.innerHTML = '';
    resultsEl.classList.remove('hidden');

    try {
      const results = await searchByTCode(tcode, signal);
      clearTimeout(timer);
      renderResults(resultsEl, results, tcode);
    } catch (err) {
      clearTimeout(timer);
      if (err.name !== 'AbortError') {
        Logger.warn('T-Code lookup failed', err);
        renderError(resultsEl, 'Lookup failed. Check your connection and try again.');
      }
    } finally {
      btn.disabled = false;
      btn.innerHTML = '<i class="fa-solid fa-magnifying-glass"></i> Search';
    }
  }
}

async function searchByTCode(tcode, signal) {
  const safe = tcode.replace(/'/g, '');
  const where = `( "TRANSACTION_MATCH" = ''${safe}'' )`;
  const url =
    API_BASE +
    "/AppListResult(sWhereClause='" +
    encodeURIComponent(where) +
    "',INPLANGUAGE='en',sUUID='')/Results?$format=json&$top=30&$orderby=AppName";
  const data = await fetchWithSignal(url, signal);
  return (data.d?.results || []).filter((r) => r.UITechnology !== 'SAP GUI');
}

function renderResults(container, results, tcode) {
  if (results.length === 0) {
    container.innerHTML =
      '<div class="inline-error tcode-no-results" role="alert">' +
      '<i class="fa-solid fa-circle-info"></i> ' +
      '<span>No Fiori app found for transaction <strong>' +
      esc(tcode) +
      '</strong>.</span>' +
      '</div>';
    return;
  }

  const count = results.length;
  const label =
    '<p class="section-label tcode-count-label">' +
    count +
    ' app' +
    (count !== 1 ? 's' : '') +
    ' found for <strong>' +
    esc(tcode) +
    '</strong></p>';

  container.innerHTML = label + results.map(renderCard).join('');
}

function renderCard(r) {
  const appName = esc(r.AppName || r.CombinedTitle || '');
  const fioriId = esc(r.fioriId || '');
  const tech = esc(r.UITechnology || '');
  const releaseLabel = esc(r.ExternalReleaseName || '');
  const desc = esc(r.Description || '');
  const isFioriApp = /^F\d{4}[A-Z]*$/.test(r.fioriId || '');

  const semantic =
    r.SemanticObject && r.SemanticAction
      ? esc(r.SemanticObject + '-' + r.SemanticAction)
      : '';

  const appLibHref = r.fioriId && r.releaseId
    ? safeHref(
        APP_LIB_VIEWER +
          "#/detail/Apps('" +
          (r.fioriId || '') +
          "')/" +
          (r.releaseId || '')
      )
    : '';

  const techClass = tech.toLowerCase().includes('gui') ? 'tcode-badge-gui' : 'tcode-badge-fiori';

  return (
    '<div class="tcode-result-card">' +
      '<div class="tcode-result-header">' +
        '<span class="tcode-result-name">' + appName + '</span>' +
        '<div class="tcode-result-badges">' +
          '<span class="tcode-badge tcode-badge-id">' + fioriId + '</span>' +
          (tech ? '<span class="tcode-badge ' + techClass + '">' + tech + '</span>' : '') +
        '</div>' +
      '</div>' +
      (desc
        ? '<p class="tcode-result-desc">' + desc + '</p>'
        : '') +
      (semantic
        ? '<p class="tcode-result-meta"><i class="fa-solid fa-route"></i>\u2002' + semantic + '</p>'
        : '') +
      (releaseLabel
        ? '<p class="tcode-result-meta"><i class="fa-solid fa-tag"></i>\u2002' + releaseLabel + '</p>'
        : '') +
      '<div class="tcode-result-actions">' +
        (isFioriApp
          ? '<button class="btn btn-ghost btn-sm btn-tcode-appinfo" data-fioriid="' +
            fioriId +
            '" title="Open in Fiori App Info tab">' +
            '<i class="fa-solid fa-info-circle"></i> App Info</button>'
          : '') +
        (appLibHref
          ? '<a href="' +
            appLibHref +
            '" target="_blank" rel="noopener noreferrer" class="btn btn-ghost btn-sm">' +
            '<i class="fa-solid fa-arrow-up-right-from-square"></i> Fiori Library</a>'
          : '') +
      '</div>' +
    '</div>'
  );
}

function renderError(container, message) {
  container.innerHTML =
    '<div class="inline-error" role="alert">' +
    '<i class="fa-solid fa-circle-exclamation"></i> ' +
    '<span>' +
    esc(message) +
    '</span>' +
    '</div>';
}

function openInAppInfo(fioriId) {
  if (!fioriId) return;
  const appIdInput = document.getElementById('appIdInput');
  const btnGetDetails = document.getElementById('btnGetDetails');
  const tabBtn = document.getElementById('tab-appinfo-btn');
  if (!appIdInput || !btnGetDetails || !tabBtn) return;
  appIdInput.value = fioriId;
  tabBtn.click();
  setTimeout(() => btnGetDetails.click(), 60);
}
