/**
 * appinfo.js — Entry point for the "Fiori App Info" tab.
 * Wires DOM handlers and orchestrates calls into the appinfo/* sub-modules:
 *   - appinfo/html-utils.js — pure escape helpers
 *   - appinfo/history.js    — App ID history storage
 *   - appinfo/api.js        — Fiori Apps Library OData client
 *   - appinfo/detect.js     — current-tab detection heuristics
 *   - appinfo/render.js     — HTML renderers for detail sections
 */

import { Toast } from './notification.js';
import { Logger } from './logger.js';
import { FETCH_TIMEOUT_MS } from './constants.js';
import { addBookmark } from './favoriteapps.js';
import { AutoLoginModule } from './autologin.js';

import { populateAppIdHistoryDatalist, addAppIdToHistory } from './appinfo/history.js';
import {
  searchAppVersions,
  enrichVersionsWithExternalNames,
  fetchAppDetailSections,
  searchAppsByName,
} from './appinfo/api.js';
import { getCurrentTabContext, buildSearchCandidates } from './appinfo/detect.js';
import { lookupAppIdFromCandidates } from './appinfo/api.js';
import {
  populateVersionDropdown,
  displayDetailedAppInfo,
  displayBasicAppDetails,
  showInlineError,
  showPartialWarning,
} from './appinfo/render.js';

export function initAppInfo() {
  const appIdInput = document.getElementById('appIdInput');
  const appIdHistoryList = document.getElementById('appIdHistoryList');
  const versionSelect = document.getElementById('versionSelect');
  const btnReadCurrentTab = document.getElementById('btnReadCurrentTab');
  const btnGetDetails = document.getElementById('btnGetDetails');
  const appDetailsSection = document.getElementById('appDetailsSection');
  const appDetailsContent = document.getElementById('appDetailsContent');

  const renderEls = { appDetailsContent, appDetailsSection };

  let currentAppData = null;
  let activeAbortController = null;

  // Delegated handler for buttons rendered inside app details
  appDetailsContent.addEventListener('click', async (e) => {
    // "Add to Bookmarks"
    const bookmarkBtn = e.target.closest('.btn-bookmark-app');
    if (bookmarkBtn && !bookmarkBtn.disabled) {
      const { appname, apphash, description } = bookmarkBtn.dataset;
      bookmarkBtn.disabled = true;
      const result = await addBookmark({ appname, apphash, description });
      if (result.success) {
        bookmarkBtn.innerHTML = '<i class="fa-solid fa-check"></i> Bookmarked';
      } else {
        bookmarkBtn.disabled = false;
      }
      return;
    }

    // "Open in System"
    const openBtn = e.target.closest('.btn-open-in-system');
    if (openBtn) {
      handleOpenInSystem(openBtn.dataset.hash, openBtn);
      return;
    }
  });

  function cancelActiveRequests() {
    if (activeAbortController) {
      activeAbortController.abort();
      activeAbortController = null;
    }
  }

  function resetVersionState() {
    versionSelect.innerHTML = '<option value="">Click Get App Details to load versions</option>';
    versionSelect.disabled = true;
    currentAppData = null;
    appDetailsSection.classList.add('hidden');
  }

  function resetGetDetailsButton() {
    btnGetDetails.disabled = false;
    btnGetDetails.innerHTML = '<i class="fa-solid fa-info-circle"></i> Get App Details';
  }

  function applyDetectedAppId(appId, context, resolution) {
    appIdInput.value = appId;
    resetVersionState();

    Logger.info('Detected Fiori App ID from current tab', {
      appId,
      confidence: resolution.confidence,
      semanticObject: context.semanticObject,
      action: context.action,
      pageAppId: context.pageAppId,
    });
  }

  async function readCurrentTabAndFill({ silent, allowOverwrite, autoFetchDetails }) {
    if (!allowOverwrite && appIdInput.value.trim()) {
      return;
    }

    btnReadCurrentTab.disabled = true;
    btnReadCurrentTab.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Reading...';

    try {
      const context = await getCurrentTabContext();

      if (!context.isLikelyFioriPage) {
        if (!silent) {
          Toast.error('Current tab is not a Fiori page');
        }
        return;
      }

      const candidates = buildSearchCandidates(context);
      const resolution = await lookupAppIdFromCandidates(candidates);

      if (resolution?.appId) {
        applyDetectedAppId(resolution.appId, context, resolution);
        if (autoFetchDetails) {
          btnGetDetails.click();
        }
        return;
      }

      if (!silent) {
        Toast.error('Could not map the current tab to a unique Fiori App ID');
      }
    } catch (error) {
      Logger.error('Current-tab detection failed', error);
      if (!silent) {
        Toast.error('Failed to read the current tab');
      }
    } finally {
      btnReadCurrentTab.disabled = false;
      btnReadCurrentTab.innerHTML =
        '<i class="fa-solid fa-wand-magic-sparkles"></i> Read Current Tab';
    }
  }

  async function runSearchAppVersions(appId, fetchDetailsAfterLoad) {
    activeAbortController = new AbortController();
    const signal = activeAbortController.signal;
    const timeoutId = setTimeout(() => activeAbortController.abort(), FETCH_TIMEOUT_MS);

    try {
      const appData = await searchAppVersions(appId, signal);
      currentAppData = appData;
      const enrichedVersions = await enrichVersionsWithExternalNames(
        appId,
        appData.versions,
        signal
      );
      populateVersionDropdown(versionSelect, btnGetDetails, enrichedVersions);

      if (fetchDetailsAfterLoad) {
        const selectedVersion = versionSelect.value;
        if (selectedVersion) {
          const selectedVersionText =
            versionSelect.options[versionSelect.selectedIndex]?.text || selectedVersion;
          runFetchAndDisplayAppDetails(appId, selectedVersion, selectedVersionText);
        } else {
          resetGetDetailsButton();
        }
      }
    } catch (error) {
      if (error.name === 'AbortError') {
        Logger.warn('App version fetch was cancelled');
        showInlineError(renderEls, 'Request timed out or was cancelled. Please try again.');
        return;
      }
      Logger.error('App version fetch failed', error);
      versionSelect.innerHTML = '<option value="">Error loading versions</option>';
      versionSelect.disabled = true;
      Toast.error('Failed to load app versions. Please check the App ID and try again.');
    } finally {
      clearTimeout(timeoutId);
      resetGetDetailsButton();
    }
  }

  async function runFetchAndDisplayAppDetails(appId, releaseId, externalReleaseName) {
    cancelActiveRequests();
    activeAbortController = new AbortController();
    const signal = activeAbortController.signal;
    const timeoutId = setTimeout(() => activeAbortController.abort(), FETCH_TIMEOUT_MS);

    try {
      const { values, failedSections, allAborted, primaryReason } = await fetchAppDetailSections(
        appId,
        releaseId,
        signal
      );

      if (allAborted) {
        showInlineError(
          renderEls,
          'Request timed out. The SAP API may be slow — please try again.',
          appId,
          () => btnGetDetails.click()
        );
        Logger.warn('All detail fetches aborted/timed out');
        return;
      }

      if (values[0] === null) {
        Logger.error('Primary details fetch failed', primaryReason);
        displayBasicAppDetails(
          renderEls,
          currentAppData.details,
          releaseId,
          appId,
          externalReleaseName
        );
        if (failedSections.length > 0) {
          showPartialWarning(renderEls, ['Details'].concat(failedSections));
        }
        return;
      }

      const rendered = displayDetailedAppInfo(renderEls, {
        jsonData: values[0],
        basicDetails: currentAppData.details,
        appId,
        releaseId,
        externalReleaseName,
        odataData: values[1],
        icfData: values[2],
        webDynproData: values[3],
        technicalCatalogData: values[4],
        businessCatalogData: values[5],
        businessGroupData: values[6],
        pageData: values[7],
        spaceData: values[8],
        additionalIntentsData: values[9],
      });

      if (!rendered) {
        Logger.error('Error rendering detailed app info; falling back to basic view');
        displayBasicAppDetails(
          renderEls,
          currentAppData.details,
          releaseId,
          appId,
          externalReleaseName
        );
        return;
      }

      if (failedSections.length > 0) {
        showPartialWarning(renderEls, failedSections);
      }
    } catch (error) {
      Logger.error('Unexpected error processing app details', error);
      showInlineError(
        renderEls,
        'An unexpected error occurred while loading app details.',
        appId,
        () => btnGetDetails.click()
      );
    } finally {
      clearTimeout(timeoutId);
      resetGetDetailsButton();
    }
  }

  /* ── Wire up DOM ──────────────────────────────────── */

  populateAppIdHistoryDatalist(appIdHistoryList);

  btnReadCurrentTab.addEventListener('click', () => {
    void readCurrentTabAndFill({
      silent: false,
      allowOverwrite: true,
      autoFetchDetails: false,
    });
  });

  if (!appIdInput.value.trim()) {
    void readCurrentTabAndFill({
      silent: true,
      allowOverwrite: false,
      autoFetchDetails: false,
    });
  }

  btnGetDetails.addEventListener('click', async () => {
    if (btnGetDetails.disabled) return;

    const appId = appIdInput.value.trim().toUpperCase();

    if (!appId) {
      Toast.error('Please enter a Fiori App ID');
      return;
    }

    if (!/^F\d{4}[A-Z]*$/.test(appId)) {
      Toast.error('Fiori App ID must be in format FXXXX or FXXXXA (e.g. F0842, F0348A)');
      return;
    }

    cancelActiveRequests();

    await addAppIdToHistory(appId);
    await populateAppIdHistoryDatalist(appIdHistoryList);

    const selectedVersion = versionSelect.value;
    const selectedVersionText =
      versionSelect.options[versionSelect.selectedIndex]?.text || selectedVersion;
    btnGetDetails.disabled = true;
    btnGetDetails.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Loading...';
    appDetailsSection.classList.add('hidden');

    if (currentAppData && currentAppData.details.appId === appId && selectedVersion) {
      runFetchAndDisplayAppDetails(appId, selectedVersion, selectedVersionText);
    } else {
      versionSelect.innerHTML = '<option value="">Searching...</option>';
      versionSelect.disabled = true;
      currentAppData = null;
      runSearchAppVersions(appId, true);
    }
  });

  /* ── App Name Search ────────────────────────────────── */

  const appNameSearch = document.getElementById('appNameSearch');
  const appSearchResults = document.getElementById('appSearchResults');
  let searchAbortController = null;
  let searchDebounceTimer = null;

  function hideSearchResults() {
    appSearchResults.classList.add('hidden');
    appSearchResults.innerHTML = '';
  }

  function showSearchResults(apps) {
    appSearchResults.innerHTML = '';

    if (apps.length === 0) {
      appSearchResults.innerHTML = '<div class="app-search-empty">No matching apps found</div>';
      appSearchResults.classList.remove('hidden');
      return;
    }

    for (const app of apps) {
      const item = document.createElement('div');
      item.className = 'app-search-item';
      const idSpan = document.createElement('span');
      idSpan.className = 'app-search-id';
      idSpan.textContent = app.appId;
      const nameSpan = document.createElement('span');
      nameSpan.className = 'app-search-name';
      nameSpan.textContent = app.appName;
      item.append(idSpan, nameSpan);
      item.addEventListener('mousedown', (e) => {
        e.preventDefault();
        appIdInput.value = app.appId;
        appNameSearch.value = '';
        hideSearchResults();
        addAppIdToHistory(app.appId);
        populateAppIdHistoryDatalist(appIdHistoryList);
        btnGetDetails.click();
      });
      appSearchResults.appendChild(item);
    }
    appSearchResults.classList.remove('hidden');
  }

  appNameSearch.addEventListener('input', () => {
    const query = appNameSearch.value.trim();

    if (searchAbortController) {
      searchAbortController.abort();
      searchAbortController = null;
    }
    clearTimeout(searchDebounceTimer);

    if (query.length < 3) {
      hideSearchResults();
      return;
    }

    searchDebounceTimer = setTimeout(async () => {
      searchAbortController = new AbortController();
      appSearchResults.innerHTML =
        '<div class="app-search-loading"><i class="fa-solid fa-spinner fa-spin"></i> Searching...</div>';
      appSearchResults.classList.remove('hidden');
      try {
        const apps = await searchAppsByName(query, searchAbortController.signal);
        showSearchResults(apps);
      } catch (error) {
        if (error.name !== 'AbortError') {
          Logger.warn('App name search failed', error);
          hideSearchResults();
        }
      }
    }, 300);
  });

  appNameSearch.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      hideSearchResults();
      appNameSearch.value = '';
    }
  });
}

// ── Open in System helpers ─────────────────────────────

function handleOpenInSystem(hash, triggerBtn) {
  // Remove any existing picker first
  document.querySelectorAll('.appinfo-system-picker').forEach((el) => el.remove());

  const systems = (AutoLoginModule.allSystemsData?.system || []).filter((s) => s?.url);
  if (systems.length === 0) {
    Toast.error('No systems configured. Add a system on the Auto Login tab.');
    return;
  }

  if (systems.length === 1) {
    openAppInSystem(systems[0].url, hash);
    return;
  }

  // Multiple systems — show picker popover
  const wrap = triggerBtn.closest('.appinfo-open-wrap') || triggerBtn.parentElement;
  const picker = document.createElement('div');
  picker.className = 'appinfo-system-picker';
  picker.setAttribute('role', 'listbox');
  picker.setAttribute('aria-label', 'Select system to open app');

  systems.forEach((sys) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'appinfo-picker-item';
    btn.textContent = sys.sys_id;
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      picker.remove();
      openAppInSystem(sys.url, hash);
    });
    picker.appendChild(btn);
  });

  wrap.appendChild(picker);

  const closeOnOutside = (ev) => {
    if (!picker.contains(ev.target) && ev.target !== triggerBtn) {
      picker.remove();
      document.removeEventListener('click', closeOnOutside, true);
    }
  };
  setTimeout(() => document.addEventListener('click', closeOnOutside, true), 0);
}

function openAppInSystem(systemUrl, hash) {
  try {
    const base = systemUrl.replace(/\/+$/, '');
    const fullUrl = base + (hash.startsWith('#') ? hash : '#' + hash);
    chrome.tabs.create({ url: fullUrl });
  } catch {
    Toast.error('Could not open the app. Check the system URL configuration.');
  }
}
