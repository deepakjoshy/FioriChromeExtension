import { FioriCrypto } from './crypto.js';
import { Toast } from './notification.js';
import { Logger } from './logger.js';
import Validators from './validators.js';
import { refreshModalSettings } from './manageconfig.js';
import { STORAGE_KEYS } from './constants.js';
import { downloadJson } from './download.js';

// Module namespace for AutoLogin functionality
export const AutoLoginModule = {
  settingsData: null,
  allSystemsData: null,
  currentUserSelection: {
    system: '',
    url: '',
    username: '',
    password: '',
    language: '',
    tabid: '',
  },
  currentURLData: {
    url: '',
    hash: '',
    domain: '',
    origin: '',
    protocol: '',
  },
};

function emitAutoLoginSettingsUpdated() {
  document.dispatchEvent(new CustomEvent('autologin:settings-updated'));
}

export function initAutoLogin() {
  refreshAutoLogin();

  document.getElementById('btnAutoLogin').addEventListener('click', btnAutoLoginClick);
  document.getElementById('uploadSettings').addEventListener('click', uploadSettingsClick);
  document
    .getElementById('btndownloadsettingstemplate')
    .addEventListener('click', btndownloadsettingstemplateClick);

  // Custom dropdown behavior
  initCustomSelect('systemselect', onSystemSelectChange);
  initCustomSelect('userselect', onUserSelectChange);
}

// Generic custom dropdown helpers
function initCustomSelect(name, onChange) {
  const wrapper = document.getElementById(name + '-wrapper');
  const trigger = document.getElementById(name + '-trigger');
  const optionsList = document.getElementById(name + '-options');

  trigger.addEventListener('click', () => {
    // Close any other open custom selects first
    document.querySelectorAll('.custom-select.open').forEach((el) => {
      if (el !== wrapper) el.classList.remove('open');
    });
    wrapper.classList.toggle('open');
  });

  trigger.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      wrapper.classList.toggle('open');
    } else if (e.key === 'Escape') {
      wrapper.classList.remove('open');
    }
  });

  optionsList.addEventListener('click', (e) => {
    const li = e.target.closest('li');
    if (!li) return;
    setCustomSelectValue(name, li.dataset.value);
    wrapper.classList.remove('open');
    onChange();
  });

  // Close on outside click
  document.addEventListener('click', (e) => {
    if (!wrapper.contains(e.target)) {
      wrapper.classList.remove('open');
    }
  });
}

function setCustomSelectValue(name, value) {
  const hidden = document.getElementById(name);
  hidden.value = value;
  const label = document.getElementById(name + '-label');
  const optionsList = document.getElementById(name + '-options');
  const li = optionsList.querySelector(`li[data-value="${CSS.escape(value)}"]`);
  label.innerHTML = li ? li.innerHTML : '';
}

function clearCustomSelect(name) {
  document.getElementById(name).value = '';
  document.getElementById(name + '-label').innerHTML = '';
  document.getElementById(name + '-options').innerHTML = '';
}

function addCustomOption(name, value, text) {
  const optionsList = document.getElementById(name + '-options');
  const li = document.createElement('li');
  li.dataset.value = value;
  li.textContent = text;
  optionsList.appendChild(li);
}

function addUserOption(username, language, index) {
  const optionsList = document.getElementById('userselect-options');
  const li = document.createElement('li');
  li.dataset.value = String(index);

  const nameSpan = document.createElement('span');
  nameSpan.textContent = username;
  li.appendChild(nameSpan);

  if (language) {
    const langSpan = document.createElement('span');
    langSpan.className = 'lang-tag';
    langSpan.textContent = language;
    li.appendChild(langSpan);
  }

  optionsList.appendChild(li);
}

// Upload Settings Click Action
function uploadSettingsClick() {
  const fileChooser = document.createElement('input');
  fileChooser.type = 'file';
  fileChooser.accept = '.json';
  fileChooser.addEventListener('change', function () {
    const settingsfile = this.files[0];

    if (settingsfile.size > 1024 * 1024) {
      Toast.error('File size exceeds 1MB');
      return;
    }

    if (!settingsfile.name.endsWith('.json')) {
      Toast.error('Please upload a valid JSON file');
      return;
    }
    const reader = new FileReader();
    reader.onload = async (e) => {
      const filedata = e.target.result;

      try {
        const parsed = JSON.parse(filedata);

        const structureCheck = Validators.settingsStructure(parsed);
        if (!structureCheck.valid) {
          Toast.error(structureCheck.error);
          return;
        }

        const encrypted = await FioriCrypto.encryptSettings(filedata);
        await chrome.storage.local.set({ [STORAGE_KEYS.SETTINGS]: encrypted });
        await refreshAutoLogin();
        Toast.success('Settings uploaded successfully');
        Logger.info('Settings file uploaded and encrypted');
        if (document.getElementById('configModal').classList.contains('active')) {
          refreshModalSettings();
        }
      } catch (error) {
        if (error instanceof SyntaxError) {
          Toast.error('Invalid JSON: ' + error.message);
          Logger.error('Settings file parsing failed', error);
        } else {
          Toast.error('Failed to encrypt or save settings.');
          Logger.error('Settings encryption/storage failed', error);
        }
      }
    };
    reader.readAsText(settingsfile);
  });
  fileChooser.click();
}

// Action on Click of Auto Login Button
async function btnAutoLoginClick() {
  AutoLoginModule.currentURLData = {
    url: '',
    hash: '',
    domain: '',
    origin: '',
  };

  if (
    AutoLoginModule.currentUserSelection.system === '' ||
    AutoLoginModule.currentUserSelection.password === ''
  ) {
    Toast.warning('Please select a system and user before logging in.');
    Logger.warn('Auto-login skipped: system or password not set');
    return;
  }

  const urlValidation = Validators.url(AutoLoginModule.currentUserSelection.url);
  if (!urlValidation.valid) {
    Toast.error(urlValidation.error);
    Logger.error('Invalid URL for auto-login', AutoLoginModule.currentUserSelection.url);
    return;
  }

  let tempurlobj;
  try {
    tempurlobj = new URL(AutoLoginModule.currentUserSelection.url);
  } catch (e) {
    Toast.error('Invalid URL format. Please check your system configuration.');
    Logger.error('URL parsing failed', e);
    return;
  }

  AutoLoginModule.currentURLData.url = AutoLoginModule.currentUserSelection.url;
  AutoLoginModule.currentURLData.origin = tempurlobj.origin;
  AutoLoginModule.currentURLData.domain = tempurlobj.hostname;
  AutoLoginModule.currentURLData.protocol = tempurlobj.protocol;

  Logger.info('Auto-login initiated', {
    system: AutoLoginModule.currentUserSelection.system,
    user: AutoLoginModule.currentUserSelection.username,
  });

  if (chrome?.cookies?.getAll) {
    try {
      const cookies = await chrome.cookies.getAll({ url: AutoLoginModule.currentURLData.origin });
      await Promise.all(
        cookies.map((cookie) =>
          chrome.cookies
            .remove({ url: AutoLoginModule.currentURLData.origin, name: cookie.name })
            .catch((err) => Logger.warn('Cookie removal failed', err))
        )
      );
    } catch (e) {
      Logger.warn('Cookie clearing failed, proceeding with login', e);
    }
  }

  try {
    const response = await chrome.runtime.sendMessage({
      message: 'AutoLoginClick',
      username: AutoLoginModule.currentUserSelection.username,
      password: AutoLoginModule.currentUserSelection.password,
      language: AutoLoginModule.currentUserSelection.language,
      url: AutoLoginModule.currentUserSelection.url,
      origin: AutoLoginModule.currentURLData.origin,
      tabid: AutoLoginModule.currentUserSelection.tabid,
    });
    if (response) Logger.info('Service worker response', response.message);
  } catch (err) {
    Logger.error('Auto-login message failed', err);
  } finally {
    // Credentials handed off to service worker — scrub from popup memory
    AutoLoginModule.currentUserSelection.password = '';
  }
}

// Read stored settings and refresh UI. Exported for manageconfig.js after save.
export async function refreshAutoLogin() {
  const result = await chrome.storage.local.get(STORAGE_KEYS.SETTINGS);
  const raw = result[STORAGE_KEYS.SETTINGS] || null;

  if (!raw) {
    try {
      const r = await fetch(chrome.runtime.getURL('./settings.json'));
      if (!r.ok) throw new Error('Failed to load bundled settings: HTTP ' + r.status);
      const settings = await r.json();
      fillDetails(settings);
      createQuickLinks(settings);
      Logger.info('Loaded default settings');
    } catch (error) {
      Toast.error('Could not load default settings.');
      Logger.error('Default settings fetch failed', error);
    }
    updateAutoLoginButtonState();
    emitAutoLoginSettingsUpdated();
    return;
  }

  try {
    const jsonStr = await FioriCrypto.decryptSettings(raw);
    const localusersettings = JSON.parse(jsonStr);
    fillDetails(localusersettings);
    createQuickLinks(localusersettings);
    updateAutoLoginButtonState();
    Logger.info('Settings loaded successfully', {
      systemCount: localusersettings.system.length,
    });
    emitAutoLoginSettingsUpdated();
  } catch {
    Toast.error('Failed to decrypt settings. Please re-upload your settings file.');
    Logger.error('Settings decryption failed');
    chrome.storage.local.remove(STORAGE_KEYS.SETTINGS);
    emitAutoLoginSettingsUpdated();
  }
}

function fillDetails(usersettings) {
  clearCustomSelect('systemselect');
  clearCustomSelect('userselect');

  const allSystems = (usersettings.system || [])
    .filter((p) => p && p.sys_id)
    .map((p) => ({ ...p, users: (p.users || []).filter((u) => u && u.username) }));

  AutoLoginModule.allSystemsData = { ...usersettings, system: allSystems };
  AutoLoginModule.settingsData = { ...usersettings, system: allSystems };

  if (allSystems.length === 0) {
    setAutoLoginHint(
      '<i class="fa-solid fa-circle-info"></i><span>No systems configured. Click <strong>Configure</strong> below to add a system for Auto Login.</span>'
    );
    updateAutoLoginButtonState();
    return;
  }

  setAutoLoginHint('');
  allSystems.forEach((p) => addCustomOption('systemselect', p.sys_id, p.sys_id));
  setCustomSelectValue('systemselect', allSystems[0].sys_id);
  onSystemSelectChange();
  updateAutoLoginButtonState();
}

function setAutoLoginHint(message) {
  const card = document.querySelector('.userselect-container');
  let hint = document.getElementById('autoLoginHint');
  if (!message) {
    if (hint) hint.remove();
    return;
  }
  if (!hint) {
    hint = document.createElement('div');
    hint.id = 'autoLoginHint';
    hint.className = 'autologin-hint';
    card.appendChild(hint);
  }
  hint.innerHTML = message;
}

function updateAutoLoginButtonState() {
  const systemEl = document.getElementById('systemselect');
  const userEl = document.getElementById('userselect');
  const systemSelected = systemEl.value && systemEl.value !== '';
  const userSelected = userEl.value && userEl.value !== '';
  const btn = document.getElementById('btnAutoLogin');
  btn.disabled = !(systemSelected && userSelected);
}

function createQuickLinks(usersettings) {
  const container = document.getElementById('quicklinkscontainer');
  container.innerHTML = '';
  if (usersettings.system) {
    usersettings.system.forEach((p) => {
      if (p.description) {
        const a = document.createElement('a');
        a.href = p.url;
        a.textContent = p.description;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.className = 'quick-link';
        container.appendChild(a);
      }
    });
  }
}

function onSystemSelectChange() {
  const systemEl = document.getElementById('systemselect');
  clearCustomSelect('userselect');
  const settings = AutoLoginModule.settingsData;

  AutoLoginModule.currentUserSelection.system = '';
  AutoLoginModule.currentUserSelection.url = '';
  AutoLoginModule.currentUserSelection.username = '';
  AutoLoginModule.currentUserSelection.password = '';
  AutoLoginModule.currentUserSelection.language = '';

  let selectedSystem = null;
  if (settings.system) {
    settings.system.forEach((p) => {
      if (systemEl.value === p.sys_id) {
        selectedSystem = p;
      }
    });
  }

  if (selectedSystem) {
    AutoLoginModule.currentUserSelection.system = selectedSystem.sys_id;
    AutoLoginModule.currentUserSelection.url = selectedSystem.url || '';
    if (selectedSystem.users && selectedSystem.users.length > 0) {
      selectedSystem.users.forEach((u, i) => addUserOption(u.username, u.language || '', i));
      setCustomSelectValue('userselect', '0');
      onUserSelectChange();
      setAutoLoginHint('');
    } else {
      setAutoLoginHint(
        '<i class="fa-solid fa-circle-info"></i><span>No users configured for this system. Click <strong>Configure</strong> to add a user.</span>'
      );
    }
  }

  Logger.info('System selection changed', { system: systemEl.value });
  updateAutoLoginButtonState();
}

function onUserSelectChange() {
  const systemEl = document.getElementById('systemselect');
  const userEl = document.getElementById('userselect');
  const userIndex = parseInt(userEl.value, 10);
  const settings = AutoLoginModule.settingsData;

  AutoLoginModule.currentUserSelection.username = '';
  AutoLoginModule.currentUserSelection.password = '';
  AutoLoginModule.currentUserSelection.language = '';

  settings.system.forEach((p) => {
    if (systemEl.value === p.sys_id) {
      AutoLoginModule.currentUserSelection.url = p.url;
      AutoLoginModule.currentUserSelection.system = systemEl.value;
      if (p.users && p.users[userIndex]) {
        const u = p.users[userIndex];
        AutoLoginModule.currentUserSelection.username = u.username;
        AutoLoginModule.currentUserSelection.password = u.password;
        if (u.language) {
          AutoLoginModule.currentUserSelection.language = u.language;
        }
      }
    }
  });

  Logger.info('User selection changed', {
    system: systemEl.value,
    user: userEl.value,
  });
  updateAutoLoginButtonState();
}

// Download Settings: configured data if available, otherwise a template
async function btndownloadsettingstemplateClick() {
  try {
    const result = await chrome.storage.local.get(STORAGE_KEYS.SETTINGS);
    const raw = result[STORAGE_KEYS.SETTINGS] || null;

    if (raw) {
      try {
        const jsonStr = await FioriCrypto.decryptSettings(raw);
        await downloadJson(jsonStr, 'Settings.json');
        Logger.info('Settings downloaded');
      } catch {
        Toast.error('Failed to decrypt settings. Downloading template instead.');
        Logger.warn('Settings decryption failed during download');
        await downloadTemplate();
      }
    } else {
      await downloadTemplate();
    }
  } catch (error) {
    Toast.error('Could not read stored settings.');
    Logger.error('Storage read failed during download', error);
    await downloadTemplate();
  }
}

function downloadTemplate() {
  const templateObj = {
    system: [
      {
        sys_id: 'System 1 ID Here',
        users: [
          {
            username: 'SampleUserId1',
            password: 'SampleUserId1Password',
            language: 'EN',
          },
          {
            username: 'SampleUserId2',
            password: 'SampleUserId2Password',
          },
        ],
        url: 'Launchpad URL Here',
        description: 'System 1 Description Here',
      },
      {
        sys_id: 'System 2 ID Here',
        users: [
          {
            username: 'SampleUserId1',
            password: 'SampleUserId1Password',
          },
          {
            username: 'SampleUserId2',
            password: 'SampleUserId2Password',
          },
        ],
        url: 'Launchpad URL Here',
        description: 'System 2 Description Here',
      },
    ],
  };
  return downloadJson(JSON.stringify(templateObj, null, 2), 'Settings_Template.json');
}
