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
  LAST_ACTIVE_TAB: 'lastActiveTab',
  ODATA_TESTER: 'odataTesterData',
  ODATA_DRAFT: 'odataTesterDraft',
  ODATA_ENV: 'odataEnvVars',
  ODATA_METADATA_CACHE: 'odataMetadataCache',
};

export const ODATA_HISTORY_LIMIT = 30;

// Headers that must never be persisted (history / draft). Matched case-insensitively.
export const ODATA_SENSITIVE_HEADERS = [
  'authorization',
  'proxy-authorization',
  'cookie',
  'set-cookie',
  'x-csrf-token',
  'x-api-key',
  'api-key',
  'x-auth-token',
  'x-access-token',
];

// ── API endpoints ────────────────────────────────────
export const API_BASE =
  'https://fioriappslibrary.hana.ondemand.com/sap/fix/externalViewer/services/SingleApp.xsodata';

// ── Misc ─────────────────────────────────────────────
export const FETCH_TIMEOUT_MS = 30000;
export const LOG_PREFIX = '[Fiori Tools]';
