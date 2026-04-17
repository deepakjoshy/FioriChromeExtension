/**
 * manageconfig.js
 * UI-based configuration management for Fiori Tools Extension.
 *
 * Depends on globals from autologin.js (loaded first):
 *   encryptdata(str)  – AES-encrypt a string
 *   decryptdata(str)  – AES-decrypt a string
 *   init()            – refresh the Auto Login dropdowns
 */

;(function () {
  'use strict';

  /* ── Module state ─────────────────────────────────── */
  var modalSettings = { system: [] };
  var currentSystemIndex = null;


  /* ── Wire up listeners on DOM ready ──────────────── */
  document.addEventListener('DOMContentLoaded', function () {

    document.getElementById('btnManageConfig')
      .addEventListener('click', openModal);

    document.getElementById('btnCloseModal')
      .addEventListener('click', closeModal);

    document.getElementById('btnCancelModal')
      .addEventListener('click', closeModal);

    document.getElementById('btnSaveConfig')
      .addEventListener('click', saveConfig);

    document.getElementById('btnAddSystem')
      .addEventListener('click', addSystem);

    document.getElementById('btnDeleteSystem')
      .addEventListener('click', deleteSystem);

    document.getElementById('btnAddUser')
      .addEventListener('click', addUserRow);

    document.getElementById('modalSystemSelect')
      .addEventListener('change', onSystemChange);

    // Clicking the backdrop closes the modal
    document.getElementById('configModal')
      .addEventListener('click', function (e) {
        if (e.target === this) closeModal();
      });

  });


  /* ── Open / Close ─────────────────────────────────── */

  function openModal() {
    loadSettings();
    document.getElementById('configModal').classList.add('active');
  }

  function closeModal() {
    document.getElementById('configModal').classList.remove('active');
  }


  /* ── Load settings from localStorage ─────────────── */

  function loadSettings() {
    var encrypted = localStorage.getItem('settingsdata');
    var raw = decryptdata(encrypted);
    var parsed = null;

    try { parsed = JSON.parse(raw); } catch (e) { /* first-run or corrupt */ }

    modalSettings = (parsed && Array.isArray(parsed.system))
      ? JSON.parse(JSON.stringify(parsed))   // deep clone
      : { system: [] };

    currentSystemIndex = modalSettings.system.length > 0 ? 0 : null;

    renderSystemDropdown();
    renderSystemForm(currentSystemIndex);
  }


  /* ── System dropdown ──────────────────────────────── */

  function renderSystemDropdown() {
    var sel = document.getElementById('modalSystemSelect');
    sel.innerHTML = '';

    if (modalSettings.system.length === 0) {
      var empty = document.createElement('option');
      empty.value = '';
      empty.textContent = '— No systems configured —';
      sel.appendChild(empty);
      document.getElementById('btnDeleteSystem').disabled = true;
      return;
    }

    document.getElementById('btnDeleteSystem').disabled = false;

    modalSettings.system.forEach(function (sys, i) {
      var opt = document.createElement('option');
      opt.value = i;
      opt.textContent = sys.sys_id || '(unnamed)';
      sel.appendChild(opt);
    });

    if (currentSystemIndex !== null) {
      sel.value = currentSystemIndex;
    }
  }

  function onSystemChange() {
    captureCurrentSystem();   // save edits before switching
    var idx = parseInt(this.value, 10);
    currentSystemIndex = isNaN(idx) ? null : idx;
    renderSystemForm(currentSystemIndex);
  }


  /* ── System form ──────────────────────────────────── */

  function renderSystemForm(index) {
    var sys = (index !== null && modalSettings.system[index])
      ? modalSettings.system[index]
      : { sys_id: '', url: '', description: '', users: [] };

    document.getElementById('modalSysId').value   = sys.sys_id      || '';
    document.getElementById('modalSysUrl').value  = sys.url         || '';
    document.getElementById('modalSysDesc').value = sys.description || '';

    renderUsersTable(sys.users || []);
  }

  /**
   * Flush the current form inputs back into modalSettings
   * before switching away or saving.
   */
  function captureCurrentSystem() {
    if (currentSystemIndex === null) return;
    var sys = modalSettings.system[currentSystemIndex];
    if (!sys) return;

    sys.sys_id      = document.getElementById('modalSysId').value.trim();
    sys.url         = document.getElementById('modalSysUrl').value.trim();
    sys.description = document.getElementById('modalSysDesc').value.trim();
    sys.users       = collectUserRows();
  }

  function collectUserRows() {
    var rows = document.querySelectorAll('#modalUsersContainer .user-row');
    var users = [];
    rows.forEach(function (row) {
      var username = row.querySelector('.user-username').value.trim();
      if (!username) return;                    // skip blank rows
      var userObj = {
        username: username,
        password: row.querySelector('.user-password').value
      };
      var lang = row.querySelector('.user-language').value.trim().toUpperCase();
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
  }

  function deleteSystem() {
    if (currentSystemIndex === null || modalSettings.system.length === 0) return;

    var label = modalSettings.system[currentSystemIndex].sys_id || 'this system';
    if (!confirm('Delete "' + label + '" and all its users?')) return;

    modalSettings.system.splice(currentSystemIndex, 1);
    currentSystemIndex = modalSettings.system.length > 0 ? 0 : null;
    renderSystemDropdown();
    renderSystemForm(currentSystemIndex);
  }


  /* ── Users table ──────────────────────────────────── */

  function renderUsersTable(users) {
    var container = document.getElementById('modalUsersContainer');
    container.innerHTML = '';
    users.forEach(function (user) {
      container.appendChild(createUserRow(user));
    });
  }

  function addUserRow() {
    var container = document.getElementById('modalUsersContainer');
    var row = createUserRow({ username: '', password: '', language: '' });
    container.appendChild(row);
    row.querySelector('.user-username').focus();
  }

  function createUserRow(user) {
    var row = document.createElement('div');
    row.className = 'user-row';

    /* Username */
    var uInput = document.createElement('input');
    uInput.type = 'text';
    uInput.className = 'field-input user-username';
    uInput.placeholder = 'Username';
    uInput.value = user.username || '';

    /* Password + eye toggle */
    var pwWrap = document.createElement('div');
    pwWrap.className = 'pw-field';

    var pInput = document.createElement('input');
    pInput.type = 'password';
    pInput.className = 'field-input user-password';
    pInput.placeholder = 'Password';
    pInput.value = user.password || '';

    var eyeBtn = document.createElement('button');
    eyeBtn.type = 'button';
    eyeBtn.className = 'btn-eye';
    eyeBtn.title = 'Show / hide password';
    eyeBtn.tabIndex = -1;
    eyeBtn.innerHTML = '<i class="fa-solid fa-eye"></i>';
    eyeBtn.addEventListener('click', function () {
      var hidden = pInput.type === 'password';
      pInput.type = hidden ? 'text' : 'password';
      eyeBtn.querySelector('i').className =
        hidden ? 'fa-solid fa-eye-slash' : 'fa-solid fa-eye';
    });

    pwWrap.appendChild(pInput);
    pwWrap.appendChild(eyeBtn);

    /* Language */
    var lInput = document.createElement('input');
    lInput.type = 'text';
    lInput.className = 'field-input user-language';
    lInput.placeholder = 'EN';
    lInput.maxLength = 2;
    lInput.value = user.language || '';

    /* Delete row */
    var delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn btn-ghost btn-sm btn-warn btn-icon-only';
    delBtn.title = 'Remove user';
    delBtn.innerHTML = '<i class="fa-solid fa-xmark"></i>';
    delBtn.addEventListener('click', function () { row.remove(); });

    row.appendChild(uInput);
    row.appendChild(pwWrap);
    row.appendChild(lInput);
    row.appendChild(delBtn);

    return row;
  }


  /* ── Save ─────────────────────────────────────────── */

  function saveConfig() {
    captureCurrentSystem();

    // Validate: every system entry needs a System ID
    for (var i = 0; i < modalSettings.system.length; i++) {
      if (!modalSettings.system[i].sys_id) {
        alert('System #' + (i + 1) + ' is missing a System ID.\nPlease fill it in or delete the entry.');
        return;
      }
    }

    var jsonStr  = JSON.stringify(modalSettings);
    var encrypted = encryptdata(jsonStr);
    localStorage.setItem('settingsdata', encrypted);

    init();       // refresh Auto Login dropdowns (defined in autologin.js)
    closeModal();
  }

})();
