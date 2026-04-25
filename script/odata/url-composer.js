/**
 * url-composer.js — Pure helpers that turn an Entity Navigator path into
 * an OData {path, select, expand} request triple.
 *
 * Path segment shape:
 *   { setName?, navName?, typeFqn, key?, selected: Set<propName> | string[] }
 * The first segment carries setName (no navName). Each subsequent segment carries
 * navName (no setName).
 */

/**
 * Compose a {path, select, expand} triple from the navigator's path stack.
 * Returns null if the path is empty or has no root entity set.
 *
 * Two URL forms get mixed depending on which navigation segments have keys:
 *   - Drill-down:  /SalesOrderSet('1')/to_Items('10')/to_Material
 *     Used while consecutive N-cardinality segments have keys filled.
 *   - $expand:     ?$expand=to_X/to_Y
 *     Used for the rest of the chain after the first segment that either
 *     (a) has no key filled, or (b) is 1..1 (can't be keyed).
 *
 * - path:   /<rootSet>(<key>)?/(nav('k'))…
 *           Keys come from `seg.keyParts` (object form) or `seg.key` (legacy).
 * - expand: navName chain joined with '/' for the post-drill tail.
 * - select: properties on the deepest drilled segment are unqualified;
 *           properties on $expand-tail segments are prefixed by their nav path
 *           relative to the drill end. Properties on segments that have been
 *           drilled past (i.e. earlier than the deepest drill) are dropped —
 *           they are not part of the response.
 */
export function composeRequest(path) {
  if (!Array.isArray(path) || path.length === 0) return null;
  const root = path[0];
  if (!root || !root.setName) return null;

  // Walk forward from index 1 collecting drilled segments.
  // A segment is drilled iff it is N-cardinality AND has a non-empty keyExpr.
  let drillEnd = 0;
  for (let i = 1; i < path.length; i++) {
    const seg = path[i];
    if (!seg || seg.cardinality !== 'N') break;
    if (!buildKeyExpr(seg)) break;
    drillEnd = i;
  }

  // Build URL path: root + drilled nav segments
  let pathStr = '/' + root.setName;
  const rootKey = buildKeyExpr(root);
  if (rootKey) pathStr += '(' + rootKey + ')';
  for (let i = 1; i <= drillEnd; i++) {
    const seg = path[i];
    pathStr += '/' + seg.navName + '(' + buildKeyExpr(seg) + ')';
  }

  // Build $expand from segments after the drill end
  const expandParts = path
    .slice(drillEnd + 1)
    .map((s) => s.navName)
    .filter(Boolean);
  const expand = expandParts.join('/');

  // Build $select: deepest drilled segment unqualified; tail segments qualified.
  // Earlier (drilled-past) segments contribute nothing.
  const selectParts = [];
  for (let i = drillEnd; i < path.length; i++) {
    const picks = toArray(path[i].selected);
    if (picks.length === 0) continue;
    const prefix = path
      .slice(drillEnd + 1, i + 1)
      .map((s) => s.navName)
      .join('/');
    picks.forEach((propName) => {
      selectParts.push(prefix ? prefix + '/' + propName : propName);
    });
  }
  const select = selectParts.join(',');

  return { path: pathStr, select, expand };
}

/**
 * Render a preview URL string from a composed triple. Returns '' if null/empty.
 * URI-encodes $select and $expand values.
 */
export function previewUrl(composed) {
  if (!composed || !composed.path) return '';
  const params = [];
  if (composed.select) params.push('$select=' + encodeURIComponent(composed.select));
  if (composed.expand) params.push('$expand=' + encodeURIComponent(composed.expand));
  return composed.path + (params.length ? '?' + params.join('&') : '');
}

/**
 * Format a single raw key value for the OData URL.
 *   - Composite keys (containing '=') and already-quoted strings pass through.
 *   - Numeric keys stay bare.
 *   - Otherwise wrap in single quotes and double up internal single quotes.
 */
export function formatKey(raw) {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith("'") || trimmed.includes('=')) return trimmed;
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) return trimmed;
  return "'" + trimmed.replace(/'/g, "''") + "'";
}

/**
 * Build the key expression that goes inside the parentheses on an entity-set URL.
 *
 * Sources, in priority order:
 *   1. `seg.keyParts` — object `{Field: value, ...}`. Empty values are dropped.
 *      One non-empty entry → bare formatted value, e.g. `'OR123'` or `42`.
 *      Multiple non-empty entries → composite, e.g. `Field1='x',Field2=1`.
 *   2. `seg.key` — single string (legacy / power-user paste-through).
 *
 * Returns '' when no key can be assembled.
 */
export function buildKeyExpr(seg) {
  if (seg && seg.keyParts && typeof seg.keyParts === 'object') {
    const entries = Object.entries(seg.keyParts).filter(([, v]) => String(v ?? '').trim() !== '');
    if (entries.length === 0) return '';
    if (entries.length === 1) return formatKey(entries[0][1]);
    return entries.map(([k, v]) => k + '=' + formatKey(v)).join(',');
  }
  if (seg && seg.key) return formatKey(seg.key);
  return '';
}

function toArray(s) {
  if (!s) return [];
  if (Array.isArray(s)) return s;
  if (typeof s.values === 'function') return Array.from(s);
  return [];
}
