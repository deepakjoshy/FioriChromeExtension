/**
 * history.js — App ID history persisted in chrome.storage.local.
 */

import { Logger } from '../logger.js';
import { STORAGE_KEYS } from '../constants.js';

const MAX_HISTORY = 10;

export async function getAppIdHistory() {
  try {
    const result = await chrome.storage.local.get(STORAGE_KEYS.APP_HISTORY);
    return result[STORAGE_KEYS.APP_HISTORY] || [];
  } catch (error) {
    Logger.warn('Unable to read App ID history', error);
    return [];
  }
}

export async function saveAppIdHistory(history) {
  try {
    await chrome.storage.local.set({ [STORAGE_KEYS.APP_HISTORY]: history });
  } catch (error) {
    Logger.warn('Unable to save App ID history', error);
  }
}

export async function addAppIdToHistory(appId) {
  const history = await getAppIdHistory();
  const normalizedAppId = appId.toUpperCase();

  const existingIndex = history.indexOf(normalizedAppId);
  if (existingIndex !== -1) {
    history.splice(existingIndex, 1);
  }

  history.unshift(normalizedAppId);
  if (history.length > MAX_HISTORY) {
    history.length = MAX_HISTORY;
  }

  await saveAppIdHistory(history);
  return history;
}

export async function populateAppIdHistoryDatalist(datalistEl) {
  const history = await getAppIdHistory();
  datalistEl.innerHTML = '';
  history.forEach((appId) => {
    const option = document.createElement('option');
    option.value = appId;
    datalistEl.appendChild(option);
  });
}
