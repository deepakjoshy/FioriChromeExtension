/**
 * html-utils.js — escape helpers for safely inserting strings into HTML.
 */

/**
 * Escape a string for safe insertion into HTML content and attributes.
 * Prevents XSS from API response data.
 */
export function esc(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Sanitize a URL for use in href attributes.
 * Only allows http/https to prevent javascript: injection.
 */
export function safeHref(url) {
  if (!url) return '';
  const escaped = esc(url);
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return escaped;
    }
  } catch {
    /* invalid URL — fall through to empty string */
  }
  return '';
}

/**
 * Encode a value for safe interpolation into OData URL segments.
 * Wraps encodeURIComponent and also escapes single quotes (OData literal delimiter).
 */
export function encParam(value) {
  return encodeURIComponent(String(value)).replace(/'/g, '%27');
}
