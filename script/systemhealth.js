/**
 * systemhealth.js — System Health Check tab.
 * Pings each configured system URL and displays a reachability indicator.
 * Network requests are delegated to the service worker, which has
 * <all_urls> host permission and bypasses the popup's connect-src CSP.
 */

import { Logger } from './logger.js';
import { AutoLoginModule } from './autologin.js';

const PING_TIMEOUT_MS = 8000;
let isInitialized = false;
let didInitialAutoCheck = false;

export function initSystemHealth() {
  if (isInitialized) return;
  isInitialized = true;

  const tabBtn = document.getElementById('tab-health-btn');
  const checkAllBtn = document.getElementById('btnCheckAllHealth');
  const listEl = document.getElementById('healthSystemsList');

  tabBtn.addEventListener('click', () => {
    renderHealthList();
    runCheckAll();
  });

  checkAllBtn.addEventListener('click', runCheckAll);

  // Delegated per-row retry button
  listEl.addEventListener('click', (e) => {
    const btn = e.target.closest('.btn-health-check');
    if (!btn) return;
    const index = parseInt(btn.dataset.index, 10);
    if (!Number.isNaN(index)) checkSystem(index);
  });

  // Initial paint on popup load; run check immediately when systems exist.
  renderHealthList();
  maybeRunInitialCheck();

  // AutoLogin data is async; refresh health when settings finish loading.
  document.addEventListener('autologin:settings-updated', () => {
    renderHealthList();
    maybeRunInitialCheck();
  });
}

function maybeRunInitialCheck() {
  if (didInitialAutoCheck) return;
  if (getSystems().length === 0) return;
  didInitialAutoCheck = true;
  runCheckAll();
}

function getSystems() {
  const data = AutoLoginModule.allSystemsData || AutoLoginModule.settingsData;
  if (!data || !Array.isArray(data.system)) return [];
  return data.system.filter((s) => s && s.sys_id);
}

function renderHealthList() {
  const listEl = document.getElementById('healthSystemsList');
  const summaryEl = document.getElementById('healthSummary');
  const checkAllBtn = document.getElementById('btnCheckAllHealth');
  const disclaimerEl = document.getElementById('healthDisclaimer');
  const systems = getSystems();

  listEl.innerHTML = '';
  summaryEl.textContent = '';
  disclaimerEl.classList.add('hidden');

  if (systems.length === 0) {
    checkAllBtn.disabled = true;
    const empty = document.createElement('div');
    empty.className = 'health-empty';
    empty.innerHTML =
      '<i class="fa-solid fa-circle-info"></i><span>No systems configured. Use the <strong>Configure</strong> option on the Auto Login tab to add a system before running a health check.</span>';
    listEl.appendChild(empty);
    return;
  }

  checkAllBtn.disabled = false;

  systems.forEach((sys, index) => {
    const row = document.createElement('div');
    row.className = 'health-row';
    row.id = `health-row-${index}`;

    const dot = document.createElement('span');
    dot.className = 'health-indicator status-idle';
    dot.id = `health-dot-${index}`;
    dot.setAttribute('aria-label', 'Status unknown');
    row.appendChild(dot);

    const info = document.createElement('div');
    info.className = 'health-info';
    const name = document.createElement('span');
    name.className = 'health-system-id';
    name.textContent = sys.sys_id || '(unnamed)';
    info.appendChild(name);
    const meta = document.createElement('span');
    meta.className = 'health-system-meta';
    meta.textContent = sys.url || '';
    meta.title = sys.url || '';
    info.appendChild(meta);
    row.appendChild(info);

    const statusText = document.createElement('span');
    statusText.className = 'health-status-text';
    statusText.id = `health-status-${index}`;
    statusText.textContent = 'Idle';
    row.appendChild(statusText);

    const retryBtn = document.createElement('button');
    retryBtn.type = 'button';
    retryBtn.className = 'btn btn-ghost btn-sm btn-health-check';
    retryBtn.dataset.index = String(index);
    retryBtn.title = 'Re-check this system';
    retryBtn.innerHTML = '<i class="fa-solid fa-arrows-rotate"></i>';
    row.appendChild(retryBtn);

    listEl.appendChild(row);
  });
}

function setRowStatus(index, state, text) {
  const dot = document.getElementById(`health-dot-${index}`);
  const statusText = document.getElementById(`health-status-${index}`);
  if (!dot || !statusText) return;
  dot.classList.remove('status-idle', 'status-checking', 'status-up', 'status-down');
  dot.classList.add(`status-${state}`);
  statusText.textContent = text;
  const ariaMap = {
    idle: 'Status unknown',
    checking: 'Checking',
    up: 'Reachable',
    down: 'Unreachable',
  };
  dot.setAttribute('aria-label', ariaMap[state] || 'Status');
}

async function checkSystem(index) {
  const systems = getSystems();
  const sys = systems[index];
  if (!sys || !sys.url) {
    setRowStatus(index, 'down', 'No URL');
    return;
  }

  setRowStatus(index, 'checking', 'Checking...');
  const retryBtn = document.querySelector(`#health-row-${index} .btn-health-check`);
  if (retryBtn) retryBtn.disabled = true;

  try {
    const response = await chrome.runtime.sendMessage({
      message: 'PingSystem',
      url: sys.url,
      timeoutMs: PING_TIMEOUT_MS,
    });
    if (response && response.ok) {
      const latency = typeof response.latency === 'number' ? ` · ${response.latency}ms` : '';
      setRowStatus(index, 'up', `Up${latency}`);
      Logger.info('System reachable: ' + (sys.sys_id || 'unknown'));
    } else {
      const reason = response && response.error ? response.error : 'Unreachable';
      setRowStatus(index, 'down', reason === 'timeout' ? 'Timeout' : 'Down');
    }
  } catch (err) {
    setRowStatus(index, 'down', 'Error');
    Logger.error('Ping message failed', err);
  } finally {
    if (retryBtn) retryBtn.disabled = false;
    updateSummary();
  }
}

async function runCheckAll() {
  const systems = getSystems();
  if (systems.length === 0) return;
  const checkAllBtn = document.getElementById('btnCheckAllHealth');
  checkAllBtn.disabled = true;
  const summaryEl = document.getElementById('healthSummary');
  summaryEl.textContent = `Checking ${systems.length} system${systems.length === 1 ? '' : 's'}...`;

  await Promise.all(systems.map((_, i) => checkSystem(i)));

  checkAllBtn.disabled = false;
  updateSummary();
}

function updateSummary() {
  const listEl = document.getElementById('healthSystemsList');
  const summaryEl = document.getElementById('healthSummary');
  const disclaimerEl = document.getElementById('healthDisclaimer');
  const up = listEl.querySelectorAll('.health-indicator.status-up').length;
  const down = listEl.querySelectorAll('.health-indicator.status-down').length;
  const checking = listEl.querySelectorAll('.health-indicator.status-checking').length;
  if (checking > 0) return;
  const total = up + down;
  if (total === 0) {
    summaryEl.textContent = '';
    disclaimerEl.classList.add('hidden');
    return;
  }
  summaryEl.textContent = `${up} up · ${down} down`;
  disclaimerEl.classList.toggle('hidden', down === 0);
}
