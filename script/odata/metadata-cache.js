/**
 * metadata-cache.js — Shared $metadata cache for OData Tester features.
 *
 * Two consumer paths today:
 *  - Path-input autocomplete needs entity-set NAMES.
 *  - Entity Navigator needs the full parsed graph.
 *
 * Both share one fetch + one cache entry per service-root URL.
 */

import { parseMetadata } from './metadata-parser.js';

const STALE_MS = 5 * 60 * 1000;

// rootUrl (absolute, no trailing slash) → { graph, fetchedAt, fetching, error }
const cache = new Map();

export function getCachedEntry(rootUrl) {
  return cache.get(normalize(rootUrl)) || null;
}

/**
 * Returns the cached graph if fresh; otherwise fetches `$metadata`,
 * parses it, stores it, and returns the new graph.
 *
 * Throws if the fetch fails or the response is empty.
 */
export async function getOrFetchMetadata(rootUrl) {
  const key = normalize(rootUrl);
  if (!key) throw new Error('Missing service root URL');

  let entry = cache.get(key);
  if (!entry) {
    entry = { graph: null, fetchedAt: 0, fetching: false, error: null };
    cache.set(key, entry);
  }

  const fresh = entry.graph && entry.fetchedAt && Date.now() - entry.fetchedAt < STALE_MS;
  if (fresh) return entry.graph;

  // Coalesce concurrent calls
  if (entry.fetching && entry.pending) return entry.pending;

  entry.fetching = true;
  entry.error = null;
  entry.pending = (async () => {
    try {
      const res = await chrome.runtime.sendMessage({
        message: 'ODataRequest',
        url: key + '/$metadata',
        method: 'GET',
        headers: { Accept: 'application/xml, text/xml, */*' },
      });
      if (!res?.ok) throw new Error(res?.error || 'HTTP ' + (res?.status || '?'));
      if (!res.body) throw new Error('Empty $metadata response');
      const graph = parseMetadata(res.body);
      entry.graph = graph;
      entry.fetchedAt = Date.now();
      return graph;
    } catch (err) {
      entry.error = err;
      throw err;
    } finally {
      entry.fetching = false;
      entry.pending = null;
    }
  })();

  return entry.pending;
}

/** Convenience for the path-input autocomplete — never throws. */
export function getCachedEntitySetNames(rootUrl) {
  const entry = cache.get(normalize(rootUrl));
  if (!entry?.graph) return [];
  return entry.graph.entitySets.map((s) => s.name).sort();
}

export function invalidate(rootUrl) {
  cache.delete(normalize(rootUrl));
}

function normalize(url) {
  if (!url) return '';
  return String(url).replace(/\/+$/, '');
}
