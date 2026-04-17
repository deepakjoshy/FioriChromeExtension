/**
 * Shared constants for the Fiori Tools extension.
 * Centralises magic strings so they are defined once.
 */

// ── Chrome storage keys ──────────────────────────────
export const STORAGE_KEYS = {
  SETTINGS: 'settingsdata',
  FAV_APPS: 'favappsdata',
  APP_HISTORY: 'fioriAppInfoHistory',
  POPUP_SIZE: 'popupSize',
};

// ── API endpoints ────────────────────────────────────
export const API_BASE =
  'https://fioriappslibrary.hana.ondemand.com/sap/fix/externalViewer/services/SingleApp.xsodata';

// ── Misc ─────────────────────────────────────────────
export const FETCH_TIMEOUT_MS = 30000;
export const LOG_PREFIX = '[Fiori Tools]';
