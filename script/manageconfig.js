/**
 * manageconfig.js
 * UI-based configuration management for Fiori Tools Extension.
 */

import { FioriCrypto } from './crypto.js';
import { Toast } from './notification.js';
import { Logger } from './logger.js';
import Validators from './validators.js';
import { refreshAutoLogin } from './autologin.js';
import { STORAGE_KEYS } from './constants.js';
import { openModal, closeModal } from './modal.js';

/* ── Module state ─────────────────────────────────── */
let modalSettings = { system: [] };
let currentSystemIndex = null;

/* ── Wire up listeners ────────────────────────────── */
export function initManageConfig() {
  document.getElementById('btnManageConfig').addEventListener('click', openConfigModal);
  document.getElementById('btnCloseModal').addEventListener('click', closeConfigModal);
  document.getElementById('btnCancelModal').addEventListener('click', closeConfigModal);
  document.getElementById('btnSaveConfig').addEventListener('click', saveConfig);
  document.getElementById('btnAddSystem').addEventListener('click', addSystem);
  document.getElementById('btnDeleteSystem').addEventListener('click', deleteSystem);
  document.getElementById('btnAddUser').addEventListener('click', addUserRow);
  document.getElementById('modalSystemSelect').addEventListener('change', onSystemChange);

  document.getElementById('configModal').addEventListener('click', (e) => {
    if (e.target === document.getElementById('configModal')) closeConfigModal();
  });
}

/* ── Open / Close ─────────────────────────────────── */

function openConfigModal() {
  loadSettings();
  openModal(document.getElementById('configModal'));
  Logger.info('Config modal opened');
}

function closeConfigModal() {
  closeModal(document.getElementById('configModal'));
}

/* ── Load settings from chrome.storage.local ──────── */

async function loadSettings() {
  const result = await chrome.storage.local.get(STORAGE_KEYS.SETTINGS);
  const raw = result[STORAGE_KEYS.SETTINGS] || null;

  if (!raw) {
    applyParsed(null);
    return;
  }

  try {
    const jsonStr = await FioriCrypto.decryptSettings(raw);
    applyParsed(JSON.parse(jsonStr));
  } catch {
    Toast.error('Failed to decrypt settings. Please re-upload your settings file.');
    Logger.error('Config modal: settings decryption failed');
    chrome.storage.local.remove(STORAGE_KEYS.SETTINGS);
    applyParsed(null);
  }

  function applyParsed(parsed) {
    modalSettings =
      parsed && Array.isArray(parsed.system) ? JSON.parse(JSON.stringify(parsed)) : { system: [] };

    currentSystemIndex = modalSettings.system.length > 0 ? 0 : null;

    renderSystemDropdown();
    renderSystemForm(currentSystemIndex);
  }
}

/* ── System dropdown ──────────────────────────────── */

function renderSystemDropdown() {
  const sel = document.getElementById('modalSystemSelect');
  sel.innerHTML = '';

  if (modalSettings.system.length === 0) {
    const empty = document.createElement('option');
    empty.value = '';
    empty.textContent = '— No systems configured —';
    sel.appendChild(empty);
    document.getElementById('btnDeleteSystem').disabled = true;
    return;
  }

  document.getElementById('btnDeleteSystem').disabled = false;

  modalSettings.system.forEach((sys, i) => {
    const opt = document.createElement('option');
    opt.value = i;
    opt.textContent = sys.sys_id || '(unnamed)';
    sel.appendChild(opt);
  });

  if (currentSystemIndex !== null) {
    sel.value = currentSystemIndex;
  }
}

function onSystemChange() {
  captureCurrentSystem();
  const idx = parseInt(this.value, 10);
  currentSystemIndex = isNaN(idx) ? null : idx;
  renderSystemForm(currentSystemIndex);
}

/* ── System form ──────────────────────────────────── */

function renderSystemForm(index) {
  const sys =
    index !== null && modalSettings.system[index]
      ? modalSettings.system[index]
      : { sys_id: '', url: '', description: '', users: [] };

  document.getElementById('modalSysId').value = sys.sys_id || '';
  document.getElementById('modalSysUrl').value = sys.url || '';
  document.getElementById('modalSysDesc').value = sys.description || '';

  renderUsersTable(sys.users || []);
}

function captureCurrentSystem() {
  if (currentSystemIndex === null) return;
  const sys = modalSettings.system[currentSystemIndex];
  if (!sys) return;

  sys.sys_id = document.getElementById('modalSysId').value.trim();
  sys.url = document.getElementById('modalSysUrl').value.trim();
  sys.description = document.getElementById('modalSysDesc').value.trim();
  sys.users = collectUserRows();
}

function getSystemDraftFromForm() {
  return {
    sys_id: document.getElementById('modalSysId').value.trim(),
    url: document.getElementById('modalSysUrl').value.trim(),
    description: document.getElementById('modalSysDesc').value.trim(),
    users: collectUserRows(),
  };
}

function hasSystemData(sys) {
  return Boolean(sys.sys_id || sys.url || sys.description || (sys.users && sys.users.length > 0));
}

function collectUserRows() {
  const rows = document.querySelectorAll('#modalUsersContainer .user-row');
  const users = [];
  rows.forEach((row) => {
    const username = row.querySelector('.user-username').value.trim();
    if (!username) return;
    const userObj = {
      username,
      password: row.querySelector('.user-password').value,
    };
    const lang = row.querySelector('.user-language').value.trim().toUpperCase();
    if (lang) userObj.language = lang;
    users.push(userObj);
  });
  return users;
}

/* ── Add / Delete system ──────────────────────────── */

function addSystem() {
  captureCurrentSystem();
  modalSettings.system.push({ sys_id: '', url: '', description: '', users: [] });
  currentSystemIndex = modalSettings.system.length - 1;
  renderSystemDropdown();
  document.getElementById('modalSystemSelect').value = currentSystemIndex;
  renderSystemForm(currentSystemIndex);
  document.getElementById('modalSysId').focus();
  Logger.info('New system entry added');
}

function deleteSystem() {
  if (currentSystemIndex === null || modalSettings.system.length === 0) return;

  const label = modalSettings.system[currentSystemIndex].sys_id || 'this system';
  showConfirm('Delete "' + label + '" and all its users?', () => {
    modalSettings.system.splice(currentSystemIndex, 1);
    currentSystemIndex = modalSettings.system.length > 0 ? 0 : null;
    renderSystemDropdown();
    renderSystemForm(currentSystemIndex);
    Logger.info('System deleted', { system: label });
  });
}

function showConfirm(message, onConfirm) {
  const overlay = document.getElementById('confirmDialog');
  const msgEl = document.getElementById('confirmMessage');
  const okBtn = document.getElementById('confirmOk');
  const cancelBtn = document.getElementById('confirmCancel');

  msgEl.textContent = message;

  const cleanup = () => {
    closeModal(overlay);
    okBtn.removeEventListener('click', onOk);
    cancelBtn.removeEventListener('click', onCancel);
  };

  const onOk = () => {
    cleanup();
    onConfirm();
  };

  const onCancel = () => {
    cleanup();
  };

  okBtn.addEventListener('click', onOk);
  cancelBtn.addEventListener('click', onCancel);
  openModal(overlay);
}

/* ── Users table ──────────────────────────────────── */

function renderUsersTable(users) {
  const container = document.getElementById('modalUsersContainer');
  container.innerHTML = '';
  users.forEach((user) => container.appendChild(createUserRow(user)));
}

function addUserRow() {
  const container = document.getElementById('modalUsersContainer');
  const row = createUserRow({ username: '', password: '', language: '' });
  container.appendChild(row);
  row.querySelector('.user-username').focus();
}

function createUserRow(user) {
  const row = document.createElement('div');
  row.className = 'user-row';

  const uInput = document.createElement('input');
  uInput.type = 'text';
  uInput.className = 'field-input user-username';
  uInput.placeholder = 'Username';
  uInput.value = user.username || '';

  const pwWrap = document.createElement('div');
  pwWrap.className = 'pw-field';

  const pInput = document.createElement('input');
  pInput.type = 'password';
  pInput.className = 'field-input user-password';
  pInput.placeholder = 'Password';
  pInput.value = user.password || '';

  const eyeBtn = document.createElement('button');
  eyeBtn.type = 'button';
  eyeBtn.className = 'btn-eye';
  eyeBtn.title = 'Show / hide password';
  eyeBtn.tabIndex = -1;
  eyeBtn.innerHTML = '<i class="fa-solid fa-eye"></i>';
  eyeBtn.addEventListener('click', () => {
    const hidden = pInput.type === 'password';
    pInput.type = hidden ? 'text' : 'password';
    eyeBtn.querySelector('i').className = hidden ? 'fa-solid fa-eye-slash' : 'fa-solid fa-eye';
  });

  pwWrap.appendChild(pInput);
  pwWrap.appendChild(eyeBtn);

  const lInput = document.createElement('input');
  lInput.type = 'text';
  lInput.className = 'field-input user-language';
  lInput.placeholder = 'EN';
  lInput.maxLength = 2;
  lInput.value = user.language || '';

  const delBtn = document.createElement('button');
  delBtn.type = 'button';
  delBtn.className = 'btn btn-ghost btn-sm btn-warn btn-icon-only';
  delBtn.title = 'Remove user';
  delBtn.innerHTML = '<i class="fa-solid fa-xmark"></i>';
  delBtn.addEventListener('click', () => row.remove());

  row.appendChild(uInput);
  row.appendChild(pwWrap);
  row.appendChild(lInput);
  row.appendChild(delBtn);

  return row;
}

/* ── Save ─────────────────────────────────────────── */

async function saveConfig() {
  // If this is the first system and user typed details without clicking + New,
  // materialize that form data into modalSettings before validation/save.
  if (currentSystemIndex === null && modalSettings.system.length === 0) {
    const draftSystem = getSystemDraftFromForm();
    if (hasSystemData(draftSystem)) {
      modalSettings.system.push(draftSystem);
      currentSystemIndex = 0;
      renderSystemDropdown();
    }
  }

  captureCurrentSystem();

  for (let i = 0; i < modalSettings.system.length; i++) {
    const sys = modalSettings.system[i];

    if (!sys.sys_id) {
      Toast.error('System #' + (i + 1) + ' is missing a System ID.');
      return;
    }

    if (sys.url) {
      const urlValidation = Validators.url(sys.url);
      if (!urlValidation.valid) {
        Toast.error('System "' + sys.sys_id + '": ' + urlValidation.error);
        return;
      }
    }
  }

  const jsonStr = JSON.stringify(modalSettings);
  const encrypted = await FioriCrypto.encryptSettings(jsonStr);
  await chrome.storage.local.set({ [STORAGE_KEYS.SETTINGS]: encrypted });
  await refreshAutoLogin();
  closeConfigModal();
  Toast.success('Configuration saved successfully');
  Logger.info('Configuration saved', { systemCount: modalSettings.system.length });
}

// Expose loadSettings for refreshing modal after upload
export { loadSettings as refreshModalSettings };
