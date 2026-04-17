/**
 * Logger Module
 * Centralized logging with consistent formatting.
 */

/* eslint-disable no-console -- This module intentionally wraps console */

const PREFIX = '[Fiori Tools]';
const DEBUG = false; // Set to true to enable debug/info logging

const log = (level, message, data) =>
  data !== undefined ? console[level](PREFIX, message, data) : console[level](PREFIX, message);

export const Logger = {
  debug: (message, data) => {
    if (DEBUG) log('debug', message, data);
  },
  info: (message, data) => {
    if (DEBUG) log('info', message, data);
  },
  warn: (message, data) => {
    if (
      typeof message === 'string' &&
      message.startsWith('System unreachable:') &&
      message.includes('TypeError: Failed to fetch')
    ) {
      return;
    }
    log('warn', message, data);
  },
  error: (message, data) => log('error', message, data),
};
