/**
 * Input Validators
 * Centralized validation logic.
 */

const Validators = {
  /**
   * Validate a URL — must be HTTPS (localhost allowed for dev).
   * @param {string} value
   * @returns {{ valid: boolean, error?: string }}
   */
  url(value) {
    if (!value || typeof value !== 'string') {
      return { valid: false, error: 'URL is required' };
    }
    try {
      const parsed = new URL(value);
      if (parsed.protocol !== 'https:' && !parsed.hostname.includes('localhost')) {
        return { valid: false, error: 'URL must use HTTPS to protect credentials' };
      }
      return { valid: true };
    } catch {
      return { valid: false, error: 'Invalid URL format' };
    }
  },

  /**
   * Validate a username.
   * @param {string} value
   * @returns {{ valid: boolean, error?: string }}
   */
  username(value) {
    if (!value || typeof value !== 'string') {
      return { valid: false, error: 'Username is required' };
    }
    if (value.length < 3) {
      return { valid: false, error: 'Username must be at least 3 characters' };
    }
    if (!/^[a-zA-Z0-9._-]+$/.test(value)) {
      return {
        valid: false,
        error: 'Username can only contain letters, numbers, dots, dashes, and underscores',
      };
    }
    return { valid: true };
  },

  /**
   * Validate a JSON string.
   * @param {string} value
   * @returns {{ valid: boolean, error?: string }}
   */
  json(value) {
    try {
      JSON.parse(value);
      return { valid: true };
    } catch (e) {
      return { valid: false, error: 'Invalid JSON: ' + e.message };
    }
  },

  /**
   * Validate a system ID — uppercase alphanumeric + underscore, max 10 chars.
   * @param {string} value
   * @returns {{ valid: boolean, error?: string }}
   */
  systemId(value) {
    if (!value || typeof value !== 'string') {
      return { valid: false, error: 'System ID is required' };
    }
    if (value.length > 10) {
      return { valid: false, error: 'System ID must be 10 characters or fewer' };
    }
    if (!/^[A-Z0-9_]+$/.test(value)) {
      return {
        valid: false,
        error: 'System ID must contain only uppercase letters, numbers, and underscores',
      };
    }
    return { valid: true };
  },

  /**
   * Validate a password — must not be empty.
   * @param {string} value
   * @returns {{ valid: boolean, error?: string }}
   */
  password(value) {
    if (value === null || value === undefined || typeof value !== 'string' || value.length === 0) {
      return { valid: false, error: 'Password is required' };
    }
    return { valid: true };
  },

  /**
   * Validate an uploaded settings JSON structure.
   * Expected shape: { system: [{ sys_id, url, users: [{ username, password }] }] }
   * @param {*} parsed - The parsed JSON value
   * @returns {{ valid: boolean, error?: string }}
   */
  settingsStructure(parsed) {
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { valid: false, error: 'Settings must be a JSON object' };
    }
    if (!Array.isArray(parsed.system)) {
      return { valid: false, error: 'Settings must contain a "system" array' };
    }
    for (let i = 0; i < parsed.system.length; i++) {
      const sys = parsed.system[i];
      if (!sys || typeof sys !== 'object') {
        return { valid: false, error: `System #${i + 1} is not a valid object` };
      }
      if (typeof sys.sys_id !== 'string' || !sys.sys_id) {
        return { valid: false, error: `System #${i + 1} is missing a "sys_id"` };
      }
      if (typeof sys.url !== 'string') {
        return { valid: false, error: `System "${sys.sys_id}" is missing a "url"` };
      }
      if (!Array.isArray(sys.users)) {
        return { valid: false, error: `System "${sys.sys_id}" must have a "users" array` };
      }
      for (let j = 0; j < sys.users.length; j++) {
        const user = sys.users[j];
        if (!user || typeof user !== 'object') {
          return { valid: false, error: `User #${j + 1} in "${sys.sys_id}" is not a valid object` };
        }
        if (typeof user.username !== 'string' || !user.username) {
          return {
            valid: false,
            error: `User #${j + 1} in "${sys.sys_id}" is missing a "username"`,
          };
        }
        if (typeof user.password !== 'string') {
          return {
            valid: false,
            error: `User "${user.username}" in "${sys.sys_id}" is missing a "password"`,
          };
        }
      }
    }
    return { valid: true };
  },

  /**
   * Validate an uploaded favorite-apps JSON structure.
   * Expected shape: { favapps: [{ appname, apphash }] }
   * Rejects dangerous hash values (e.g. javascript: URIs).
   * @param {*} parsed - The parsed JSON value
   * @returns {{ valid: boolean, error?: string }}
   */
  favAppsStructure(parsed) {
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { valid: false, error: 'File must be a JSON object' };
    }
    if (!Array.isArray(parsed.favapps)) {
      return { valid: false, error: 'File must contain a "favapps" array' };
    }
    for (let i = 0; i < parsed.favapps.length; i++) {
      const app = parsed.favapps[i];
      if (!app || typeof app !== 'object') {
        return { valid: false, error: `Bookmark #${i + 1} is not a valid object` };
      }
      if (typeof app.appname !== 'string' || !app.appname) {
        return { valid: false, error: `Bookmark #${i + 1} is missing an "appname"` };
      }
      if (typeof app.apphash !== 'string' || !app.apphash) {
        return { valid: false, error: `Bookmark #${i + 1} is missing an "apphash"` };
      }
      // Block dangerous URI schemes
      const hashLower = app.apphash.trim().toLowerCase();
      if (
        hashLower.startsWith('javascript:') ||
        hashLower.startsWith('data:') ||
        hashLower.startsWith('vbscript:')
      ) {
        return { valid: false, error: `Bookmark #${i + 1} contains a forbidden URI scheme` };
      }
    }
    return { valid: true };
  },

  /**
   * Validate an app name.
   * @param {string} value
   * @returns {{ valid: boolean, error?: string }}
   */
  appname(value) {
    if (!value || typeof value !== 'string') {
      return { valid: false, error: 'App name is required' };
    }
    if (value.trim().length === 0) {
      return { valid: false, error: 'App name cannot be empty' };
    }
    if (value.length > 50) {
      return { valid: false, error: 'App name must be 50 characters or fewer' };
    }
    return { valid: true };
  },
};

export default Validators;
