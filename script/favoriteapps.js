import { Toast } from './notification.js';
import { Logger } from './logger.js';
import Validators from './validators.js';
import { STORAGE_KEYS } from './constants.js';
import { downloadJson } from './download.js';
import { openModal, closeModal } from './modal.js';

// Module namespace for Favorite Apps functionality
const FavAppsModule = {
  currentUrl: '',
};

export function initFavoriteApps() {
  initialise();
  getCurrentURL();
  checkFioriPage();

  document.getElementById('uploadFavApps').addEventListener('click', uploadFavAppsClick);
  document
    .getElementById('btnDownloadFavAppTemplate')
    .addEventListener('click', btnDownloadFavAppTemplateClick);
  document.getElementById('btnAddToFav').addEventListener('click', btnAddToFavClick);
  document.getElementById('btnResetFav').addEventListener('click', btnResetFavClick);
  document.getElementById('btnManageBookmarks').addEventListener('click', openBookmarksModal);
  document.getElementById('btnCloseBookmarksModal').addEventListener('click', closeBookmarksModal);

  document.getElementById('bookmarksModal').addEventListener('click', (e) => {
    if (e.target === document.getElementById('bookmarksModal')) closeBookmarksModal();
  });
}

function openBookmarksModal() {
  openModal(document.getElementById('bookmarksModal'));
}

function closeBookmarksModal() {
  closeModal(document.getElementById('bookmarksModal'));
}

// Function to Initialise the Fav App Page
async function initialise() {
  const result = await chrome.storage.local.get(STORAGE_KEYS.FAV_APPS);
  const localfavappsdata = result[STORAGE_KEYS.FAV_APPS] || null;

  if (localfavappsdata) {
    // Migrate legacy "desciption" typo → "description"
    let migrated = false;
    localfavappsdata.favapps.forEach((app) => {
      if ('desciption' in app) {
        app.description = app.desciption;
        delete app.desciption;
        migrated = true;
      }
    });
    if (migrated) {
      chrome.storage.local.set({ [STORAGE_KEYS.FAV_APPS]: localfavappsdata });
    }
    createFavAppsGrid(localfavappsdata);
  } else {
    try {
      const r = await fetch(chrome.runtime.getURL('./favapps.json'));
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const applist = await r.json();
      createFavAppsGrid(applist);
    } catch (error) {
      Toast.error('Could not load default bookmarks.');
      Logger.error('Default favapps.json fetch failed', error);
    }
  }
}

function createFavAppsGrid(applist) {
  const container = document.getElementById('favappscontainer');
  container.innerHTML = '';
  applist.favapps.forEach((p) => {
    const qIdx = p.apphash.indexOf('?');
    const hashname = p.apphash.substring(0, qIdx < 0 ? p.apphash.length : qIdx);
    const hashparam = p.apphash.substring(qIdx < 0 ? p.apphash.length : qIdx + 1, p.apphash.length);
    const urlparamsobj = new URLSearchParams(hashparam);

    let hoverText = hashname + '\n \n';
    let isFirst = true;
    for (const pair of urlparamsobj.entries()) {
      if (isFirst) {
        hoverText = hoverText + 'Parameters:';
        isFirst = false;
      }
      hoverText = hoverText + '\n' + pair[0] + ' -> ' + pair[1];
    }

    const wrapper = document.createElement('div');
    wrapper.className = 'fav-btn-wrapper';
    wrapper.dataset.apphash = p.apphash;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = p.appname;
    btn.id = p.apphash;
    btn.className = 'btn-styled';
    btn.title = hoverText + '\n\nTip: Double-click or press F2 to rename';
    btn.draggable = true;
    btn.dataset.apphash = p.apphash;
    btn.setAttribute(
      'aria-label',
      p.appname + '. Press Enter to open, F2 to rename, Delete to remove.'
    );
    wrapper.appendChild(btn);

    const renameBtn = document.createElement('button');
    renameBtn.type = 'button';
    renameBtn.className = 'fav-rename-btn';
    renameBtn.title = 'Rename bookmark';
    renameBtn.setAttribute('aria-label', 'Rename ' + p.appname);
    renameBtn.innerHTML = '<i class="fa-solid fa-pen"></i>';
    renameBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      enableInlineRename(p.apphash, p.appname, btn);
    });
    wrapper.appendChild(renameBtn);

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'fav-delete-btn';
    delBtn.title = 'Remove bookmark';
    delBtn.setAttribute('aria-label', 'Remove ' + p.appname);
    delBtn.innerHTML = '<i class="fa-solid fa-trash-can"></i>';
    delBtn.dataset.apphash = p.apphash;
    delBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      deleteSingleBookmark(this.dataset.apphash);
    });
    wrapper.appendChild(delBtn);

    container.appendChild(wrapper);

    // Drag event handlers
    btn.addEventListener('dragstart', handleBookmarkDragStart);
    btn.addEventListener('dragend', handleBookmarkDragEnd);

    wrapper.addEventListener('dragover', handleBookmarkDragOver);
    wrapper.addEventListener('dragleave', handleBookmarkDragLeave);
    wrapper.addEventListener('drop', handleBookmarkDrop);

    // Rename event handler
    btn.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      enableInlineRename(p.apphash, p.appname, btn);
    });

    btn.addEventListener('keydown', (e) => {
      if (e.key === 'F2') {
        e.preventDefault();
        enableInlineRename(p.apphash, p.appname, btn);
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        deleteSingleBookmark(p.apphash);
        return;
      }

      if (!(e.ctrlKey || e.metaKey)) return;

      if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        e.preventDefault();
        moveBookmarkByStep(p.apphash, -1);
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        e.preventDefault();
        moveBookmarkByStep(p.apphash, 1);
      }
    });

    if (p.apphash) {
      btn.addEventListener('click', btnHashChanger);
    }
  });
  Logger.info('Favorite apps grid loaded', { count: applist.favapps.length });
}

async function btnAddToFavClick() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tabs || !tabs[0]) return;
  const url = tabs[0].url;
  const apptitle = tabs[0].title;

  if (url.indexOf('#') <= 0) return;
  if (!url.includes('/sap/bc/ui2/flp') && !url.includes('/sap/bc/ui5_ui5/ui2/')) return;

  const currenthash = url.substring(url.indexOf('#'));
  const hashname = currenthash.substring(
    1,
    currenthash.indexOf('?') < 0 ? currenthash.length : currenthash.indexOf('?')
  );

  try {
    const result = await chrome.storage.local.get(STORAGE_KEYS.FAV_APPS);
    const localfavappsdata = result[STORAGE_KEYS.FAV_APPS] || {
      favapps: [{ appname: 'Home', apphash: '#Shell-home', description: 'Launchpad Home' }],
    };

    const alreadyExists = localfavappsdata.favapps.some((app) => app.apphash === currenthash);
    if (alreadyExists) {
      Toast.warning('This app is already bookmarked');
      return;
    }

    localfavappsdata.favapps.push({
      appname: apptitle,
      apphash: currenthash,
      description: hashname,
    });
    Logger.info('Bookmark added', { app: apptitle, hash: currenthash });

    await chrome.storage.local.set({ [STORAGE_KEYS.FAV_APPS]: localfavappsdata });
    await initialise();
  } catch (error) {
    Toast.error('Failed to save bookmark.');
    Logger.error('Bookmark add failed', error);
  }
}

// Upload Favorite Apps Click Action
function uploadFavAppsClick() {
  const fileChooser = document.createElement('input');
  fileChooser.type = 'file';
  fileChooser.accept = '.json';
  fileChooser.addEventListener('change', function () {
    const favappsfile = this.files[0];

    if (favappsfile.size > 1024 * 1024) {
      Toast.error('File size exceeds 1MB');
      return;
    }

    if (!favappsfile.name.endsWith('.json')) {
      Toast.error('Please upload a valid JSON file');
      return;
    }

    const reader = new FileReader();
    reader.onload = async (e) => {
      const filedata = e.target.result;

      try {
        const parsed = JSON.parse(filedata);

        const structureCheck = Validators.favAppsStructure(parsed);
        if (!structureCheck.valid) {
          Toast.error(structureCheck.error);
          return;
        }

        await chrome.storage.local.set({ [STORAGE_KEYS.FAV_APPS]: parsed });
        await initialise();
        Toast.success('Favorite apps uploaded successfully');
        Logger.info('Favorite apps file uploaded');
      } catch (error) {
        Toast.error('Invalid JSON file: ' + error.message);
        Logger.error('Favorite apps file parsing failed', error);
      }
    };
    reader.readAsText(favappsfile);
  });
  fileChooser.click();
}

async function getCurrentURL() {
  try {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tabs || !tabs[0]) return;
    FavAppsModule.currentUrl = tabs[0].url;
  } catch (err) {
    Logger.warn('Active tab query failed', err);
  }
}

async function btnHashChanger(e) {
  try {
    await chrome.runtime.sendMessage({
      message: 'hashchanger',
      hash: e.currentTarget.id,
      currenturl: FavAppsModule.currentUrl,
    });
    Logger.info('Hash navigation triggered');
  } catch (err) {
    Logger.warn('Hash navigation message failed', err);
  }
}

// ── Drag-to-Reorder Handlers ────────────────────────────
let draggedAppHash = null;

function handleBookmarkDragStart(e) {
  draggedAppHash = this.dataset.apphash;
  this.parentElement.classList.add('dragging');
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', draggedAppHash);
}

function handleBookmarkDragEnd(_e) {
  this.parentElement.classList.remove('dragging');
  document.querySelectorAll('.fav-btn-wrapper').forEach((w) => {
    w.classList.remove('dragging-over');
  });
  draggedAppHash = null;
}

function handleBookmarkDragOver(e) {
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  this.classList.add('dragging-over');
}

function handleBookmarkDragLeave(e) {
  if (e.target === this) {
    this.classList.remove('dragging-over');
  }
}

async function handleBookmarkDrop(e) {
  e.preventDefault();
  e.stopPropagation();
  this.classList.remove('dragging-over');

  const targetAppHash = this.dataset.apphash;
  if (draggedAppHash && draggedAppHash !== targetAppHash) {
    await reorderBookmarks(draggedAppHash, targetAppHash);
  }
  draggedAppHash = null;
}

// ── Reorder Bookmarks ──────────────────────────────────
async function reorderBookmarks(draggedHash, targetHash) {
  try {
    const result = await chrome.storage.local.get(STORAGE_KEYS.FAV_APPS);
    const localfavappsdata = result[STORAGE_KEYS.FAV_APPS];
    if (!localfavappsdata) return;

    const favapps = localfavappsdata.favapps;
    const draggedIdx = favapps.findIndex((app) => app.apphash === draggedHash);
    const targetIdx = favapps.findIndex((app) => app.apphash === targetHash);

    if (draggedIdx === -1 || targetIdx === -1) return;

    // Remove dragged item and insert at target position
    const [draggedApp] = favapps.splice(draggedIdx, 1);
    favapps.splice(targetIdx, 0, draggedApp);

    await chrome.storage.local.set({ [STORAGE_KEYS.FAV_APPS]: localfavappsdata });
    await initialise();
    Logger.info('Bookmark reordered', { from: draggedHash, to: targetHash });
  } catch (error) {
    Toast.error('Failed to reorder bookmark.');
    Logger.error('Bookmark reorder failed', error);
  }
}

async function moveBookmarkByStep(appHash, step) {
  try {
    const result = await chrome.storage.local.get(STORAGE_KEYS.FAV_APPS);
    const localfavappsdata = result[STORAGE_KEYS.FAV_APPS];
    if (!localfavappsdata) return;

    const favapps = localfavappsdata.favapps;
    const currentIdx = favapps.findIndex((app) => app.apphash === appHash);
    if (currentIdx === -1) return;

    const targetIdx = currentIdx + step;
    if (targetIdx < 0 || targetIdx >= favapps.length) return;

    const [moved] = favapps.splice(currentIdx, 1);
    favapps.splice(targetIdx, 0, moved);

    await chrome.storage.local.set({ [STORAGE_KEYS.FAV_APPS]: localfavappsdata });
    await initialise();
  } catch (error) {
    Toast.error('Failed to move bookmark.');
    Logger.error('Bookmark keyboard move failed', error);
  }
}

// ── Inline Rename Handlers ─────────────────────────────
function enableInlineRename(appHash, appName, buttonEl) {
  const editInput = document.createElement('input');
  editInput.type = 'text';
  editInput.className = 'btn-edit-mode';
  editInput.value = appName;
  editInput.dataset.apphash = appHash;
  editInput.dataset.originalName = appName;

  const wrapper = buttonEl.parentElement;
  wrapper.replaceChild(editInput, buttonEl);

  editInput.focus();
  editInput.select();

  let isHandled = false;

  const commit = () => {
    if (isHandled) return;
    isHandled = true;
    editInput.removeEventListener('keydown', handleKeyDown);
    finishRename(appHash, editInput);
  };

  const cancel = () => {
    if (isHandled) return;
    isHandled = true;
    editInput.removeEventListener('keydown', handleKeyDown);
    cancelRename(editInput, appName, appHash);
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      cancel();
    }
  };

  editInput.addEventListener('keydown', handleKeyDown);
}

function finishRename(appHash, editInput) {
  const newName = editInput.value.trim();
  const originalName = editInput.dataset.originalName;

  if (!newName) {
    Toast.error('Bookmark name cannot be empty');
    cancelRename(editInput, originalName, appHash);
    return;
  }

  if (newName.length > 50) {
    Toast.error('Bookmark name must be 50 characters or fewer');
    cancelRename(editInput, originalName, appHash);
    return;
  }

  if (newName !== originalName) {
    cancelRename(editInput, newName, appHash);
    saveBookmarkName(appHash, newName).catch(() => {});
  } else {
    cancelRename(editInput, originalName, appHash);
  }
}

function cancelRename(editInput, displayName, appHash) {
  if (!editInput.parentElement) return;

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = displayName;
  btn.id = appHash;
  btn.className = 'btn-styled';
  btn.title = displayName + '\n\nTip: Double-click or press F2 to rename';
  btn.draggable = true;
  btn.dataset.apphash = appHash;

  editInput.parentElement.replaceChild(btn, editInput);

  btn.addEventListener('dragstart', handleBookmarkDragStart);
  btn.addEventListener('dragend', handleBookmarkDragEnd);
  btn.addEventListener('dblclick', (e) => {
    e.stopPropagation();
    enableInlineRename(appHash, displayName, btn);
  });
  btn.addEventListener('keydown', (e) => {
    if (e.key === 'F2') {
      e.preventDefault();
      enableInlineRename(appHash, displayName, btn);
      return;
    }

    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      deleteSingleBookmark(appHash);
      return;
    }

    if (!(e.ctrlKey || e.metaKey)) return;

    if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      moveBookmarkByStep(appHash, -1);
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      moveBookmarkByStep(appHash, 1);
    }
  });
  btn.addEventListener('click', btnHashChanger);
}

// ── Save Bookmark Name ─────────────────────────────────
async function saveBookmarkName(appHash, newName) {
  try {
    const result = await chrome.storage.local.get(STORAGE_KEYS.FAV_APPS);
    const localfavappsdata = result[STORAGE_KEYS.FAV_APPS];
    if (!localfavappsdata) return;

    const app = localfavappsdata.favapps.find((a) => a.apphash === appHash);
    if (app) {
      app.appname = newName;
      await chrome.storage.local.set({ [STORAGE_KEYS.FAV_APPS]: localfavappsdata });
      await initialise();
      Toast.success('Bookmark renamed');
      Logger.info('Bookmark renamed', { hash: appHash, name: newName });
    }
  } catch (error) {
    Toast.error('Failed to rename bookmark.');
    Logger.error('Bookmark rename failed', error);
  }
}

/**
 * Add a bookmark programmatically.
 * @param {{ appname: string, apphash: string, description?: string }} entry
 * @returns {Promise<{ success: boolean, reason?: string }>}
 */
export async function addBookmark({ appname, apphash, description }) {
  if (!appname || !apphash) {
    return { success: false, reason: 'Missing app name or hash' };
  }

  try {
    const result = await chrome.storage.local.get(STORAGE_KEYS.FAV_APPS);
    const localfavappsdata = result[STORAGE_KEYS.FAV_APPS] || {
      favapps: [{ appname: 'Home', apphash: '#Shell-home', description: 'Launchpad Home' }],
    };

    const alreadyExists = localfavappsdata.favapps.some((app) => app.apphash === apphash);
    if (alreadyExists) {
      Toast.warning('Bookmark already exists');
      return { success: false, reason: 'duplicate' };
    }

    localfavappsdata.favapps.push({
      appname,
      apphash,
      description: description || '',
    });

    await chrome.storage.local.set({ [STORAGE_KEYS.FAV_APPS]: localfavappsdata });
    await initialise();
    Toast.success('Bookmark added');
    Logger.info('Bookmark added via App Info', { app: appname, hash: apphash });
    return { success: true };
  } catch (error) {
    Toast.error('Failed to save bookmark.');
    Logger.error('Bookmark add failed', error);
    return { success: false, reason: 'error' };
  }
}

// Check if current page is a Fiori App -> Disable AddtoFav Button if not
async function checkFioriPage() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tabs || !tabs[0]) return;
  const url = tabs[0].url;
  const isFiori = url.includes('/sap/bc/ui2/flp') || url.includes('/sap/bc/ui5_ui5/ui2/');
  const btn = document.getElementById('btnAddToFav');
  const favBtns = document.querySelectorAll('#favappscontainer .btn-styled');

  if (isFiori) {
    btn.disabled = false;
    btn.classList.remove('blockbuttondisabled');
    btn.classList.add('blockbutton');
    btn.title = 'Add current Fiori app to Favorites';
  } else {
    btn.disabled = true;
    btn.classList.remove('blockbutton');
    btn.classList.add('blockbuttondisabled');
    btn.title = 'Navigate to a Fiori Launchpad page to use bookmarks';
  }

  favBtns.forEach((b) => {
    b.disabled = !isFiori;
    if (isFiori) {
      b.classList.remove('blockbuttondisabled');
    } else {
      b.classList.add('blockbuttondisabled');
      b.title = 'Navigate to a Fiori Launchpad page to use bookmarks';
    }
  });
}

async function btnResetFavClick() {
  const defaultData = {
    favapps: [{ appname: 'Home', apphash: '#Shell-home', description: 'Launchpad Home' }],
  };
  try {
    await chrome.storage.local.set({ [STORAGE_KEYS.FAV_APPS]: defaultData });
    await initialise();
    Logger.info('Bookmarks reset to default');
  } catch (error) {
    Toast.error('Failed to reset bookmarks.');
    Logger.error('Bookmark reset failed', error);
  }
}

async function deleteSingleBookmark(apphash) {
  try {
    const result = await chrome.storage.local.get(STORAGE_KEYS.FAV_APPS);
    const localfavappsdata = result[STORAGE_KEYS.FAV_APPS];
    if (!localfavappsdata) return;
    localfavappsdata.favapps = localfavappsdata.favapps.filter((app) => app.apphash !== apphash);
    await chrome.storage.local.set({ [STORAGE_KEYS.FAV_APPS]: localfavappsdata });
    await initialise();
    Logger.info('Bookmark deleted', { hash: apphash });
  } catch (error) {
    Toast.error('Failed to delete bookmark.');
    Logger.error('Bookmark delete failed', error);
  }
}

async function btnDownloadFavAppTemplateClick() {
  const result = await chrome.storage.local.get(STORAGE_KEYS.FAV_APPS);
  const stored = result[STORAGE_KEYS.FAV_APPS];

  const isInitial =
    !stored || (stored.favapps.length === 1 && stored.favapps[0].apphash === '#Shell-home');

  if (isInitial) {
    const templateObj = {
      favapps: [
        { appname: 'Home', apphash: '#Shell-home' },
        { appname: '<App Desc>', apphash: '<#AppHash>' },
      ],
    };
    await downloadJson(JSON.stringify(templateObj, null, 2), 'FavApp_Template.json');
  } else {
    await downloadJson(JSON.stringify(stored, null, 2), 'FavApp_Bookmarks.json');
  }
}
