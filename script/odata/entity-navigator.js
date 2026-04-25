/**
 * entity-navigator.js — Modal UI: clickable $metadata graph.
 *
 * Composes a live OData URL via $expand chains + $select picks as the user drills.
 * On Apply, hands {path, select, expand} back to the caller (OData Tester) which
 * fills the request panel and closes the modal.
 *
 * Path model: an array of segments, each
 *   { setName?, navName?, typeFqn, key?, selected: Set<propName> }
 * The first segment carries setName (no navName). Each subsequent segment carries
 * navName (no setName). typeFqn is always populated so the right pane can render.
 */

import { openModal, closeModal } from '../modal.js';
import { getOrFetchMetadata } from './metadata-cache.js';
import { composeRequest, previewUrl } from './url-composer.js';
import { Toast } from '../notification.js';
import { Logger } from '../logger.js';

let onApplyCallback = null;
let graph = null;
let path = []; // navigation segments
let serviceRootAbs = '';

export function initEntityNavigator({ onApply }) {
  onApplyCallback = onApply;

  const overlay = document.getElementById('odataNavigatorModal');
  if (!overlay) return;

  document.getElementById('btnNavigatorClose').addEventListener('click', () => closeModal(overlay));
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) closeModal(overlay);
  });

  document.getElementById('btnNavigatorRefresh').addEventListener('click', () => {
    if (serviceRootAbs) loadGraph(serviceRootAbs, true);
  });

  document.getElementById('btnNavigatorCopy').addEventListener('click', () => {
    const url = previewText();
    if (!url) return;
    navigator.clipboard.writeText(url).then(
      () => Toast.success('URL copied'),
      () => Toast.error('Copy failed')
    );
  });

  document.getElementById('btnNavigatorApply').addEventListener('click', () => {
    if (!path.length || !onApplyCallback) return;
    const composed = compose();
    if (!composed) return;
    onApplyCallback(composed);
    closeModal(overlay);
  });

  // Delegated click handlers for tree, breadcrumb, nav-prop chips, props
  document.getElementById('navigatorTree').addEventListener('click', (e) => {
    const item = e.target.closest('[data-set]');
    if (!item) return;
    selectRootSet(item.dataset.set, item.dataset.type);
  });

  document.getElementById('navigatorBreadcrumb').addEventListener('click', (e) => {
    const crumb = e.target.closest('[data-crumb-index]');
    if (crumb) {
      const idx = parseInt(crumb.dataset.crumbIndex, 10);
      truncatePathTo(idx);
      return;
    }
  });

  document.getElementById('navigatorBreadcrumb').addEventListener('input', (e) => {
    const keyInput = e.target.closest('[data-key-index]');
    if (!keyInput) return;
    const idx = parseInt(keyInput.dataset.keyIndex, 10);
    const seg = path[idx];
    if (!seg) return;
    const field = keyInput.dataset.keyField;
    if (field) {
      if (!seg.keyParts) seg.keyParts = {};
      seg.keyParts[field] = keyInput.value;
    } else {
      // Type has no declared keys — fall back to single freeform string.
      seg.key = keyInput.value;
    }
    renderPreview();
  });

  document.getElementById('navigatorDetail').addEventListener('click', (e) => {
    const navChip = e.target.closest('[data-nav-prop]');
    if (navChip) {
      drillIntoNav(navChip.dataset.navProp, navChip.dataset.target, navChip.dataset.cardinality);
      return;
    }
  });

  document.getElementById('navigatorDetail').addEventListener('change', (e) => {
    const propBox = e.target.closest('input[type="checkbox"][data-prop]');
    if (propBox) {
      const seg = path[path.length - 1];
      if (!seg) return;
      if (propBox.checked) seg.selected.add(propBox.dataset.prop);
      else seg.selected.delete(propBox.dataset.prop);
      renderPreview();
    }
  });
}

/** Open the modal and load metadata for the given absolute service root URL. */
export async function openEntityNavigator(serviceRootUrl) {
  const overlay = document.getElementById('odataNavigatorModal');
  if (!overlay) return;

  serviceRootAbs = serviceRootUrl.replace(/\/+$/, '');
  path = [];
  graph = null;

  document.getElementById('navigatorServiceRoot').textContent = serviceRootAbs;
  renderTree();
  renderDetail();
  renderBreadcrumb();
  renderPreview();
  openModal(overlay);

  await loadGraph(serviceRootAbs, false);
}

async function loadGraph(rootUrl, force) {
  const treeEl = document.getElementById('navigatorTree');
  treeEl.innerHTML =
    '<div class="navigator-loading"><i class="fa-solid fa-spinner fa-spin"></i> Loading $metadata…</div>';

  try {
    if (force) {
      const { invalidate } = await import('./metadata-cache.js');
      invalidate(rootUrl);
    }
    graph = await getOrFetchMetadata(rootUrl);
    if (!graph || graph.entitySets.length === 0) {
      treeEl.innerHTML = '<div class="navigator-empty">No entity sets found in $metadata.</div>';
      return;
    }
    renderTree();
  } catch (err) {
    Logger.warn('Navigator metadata load failed', err);
    treeEl.innerHTML =
      '<div class="navigator-error"><i class="fa-solid fa-triangle-exclamation"></i> ' +
      'Failed to load $metadata. Check the service URL and your session.</div>';
  }
}

// ── Path mutations ──────────────────────────────────────

function selectRootSet(setName, typeFqn) {
  const keyFields = graph?.types[typeFqn]?.keys || [];
  const keyParts = {};
  keyFields.forEach((k) => {
    keyParts[k] = '';
  });
  path = [
    {
      setName,
      typeFqn,
      keyParts,
      selected: new Set(),
    },
  ];
  renderBreadcrumb();
  renderDetail();
  renderPreview();
  highlightActiveSet(setName);
}

function drillIntoNav(navName, targetType, cardinality) {
  if (!path.length) return;
  // For 0..N navs, seed keyParts from the target type so the user can pick a
  // specific child entity (drill-down syntax). For 1..1 navs, no key is valid
  // — the segment is always traversed via $expand.
  const keyFields = (cardinality === 'N' && graph?.types[targetType]?.keys) || [];
  const keyParts = {};
  keyFields.forEach((k) => {
    keyParts[k] = '';
  });
  path.push({
    navName,
    typeFqn: targetType,
    cardinality, // '1' | 'N'
    keyParts,
    selected: new Set(),
  });
  renderBreadcrumb();
  renderDetail();
  renderPreview();
}

function truncatePathTo(index) {
  if (index < 0 || index >= path.length) return;
  path = path.slice(0, index + 1);
  renderBreadcrumb();
  renderDetail();
  renderPreview();
}

// ── Renderers ───────────────────────────────────────────

function renderTree() {
  const treeEl = document.getElementById('navigatorTree');
  if (!graph) {
    return;
  }
  treeEl.innerHTML = '';
  const sorted = [...graph.entitySets].sort((a, b) => a.name.localeCompare(b.name));
  sorted.forEach((s) => {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'navigator-tree-item';
    item.dataset.set = s.name;
    item.dataset.type = s.type;
    item.title = s.type;
    item.innerHTML = `<i class="fa-solid fa-table" aria-hidden="true"></i><span>${esc(s.name)}</span>`;
    treeEl.appendChild(item);
  });
  highlightActiveSet(path[0]?.setName);
}

function highlightActiveSet(setName) {
  document.querySelectorAll('#navigatorTree .navigator-tree-item').forEach((el) => {
    el.classList.toggle('active', el.dataset.set === setName);
  });
}

function renderBreadcrumb() {
  const bcEl = document.getElementById('navigatorBreadcrumb');
  if (!path.length) {
    bcEl.innerHTML = '<span class="navigator-bc-hint">Pick an entity set to begin →</span>';
    return;
  }
  bcEl.innerHTML = path
    .map((seg, i) => {
      const label = i === 0 ? seg.setName : seg.navName;
      const cardinalityNote = seg.cardinality === 'N' ? ' (N)' : '';
      const sep = i > 0 ? '<span class="navigator-bc-sep">›</span>' : '';
      const segmentBtn = `<button type="button" class="navigator-bc-segment" data-crumb-index="${i}" title="${esc(seg.typeFqn)}">${esc(label)}${cardinalityNote}</button>`;
      return sep + segmentBtn + renderKeyInputs(seg, i);
    })
    .join('');
}

function renderDetail() {
  const detailEl = document.getElementById('navigatorDetail');
  if (!path.length) {
    detailEl.innerHTML =
      '<div class="navigator-detail-empty"><i class="fa-solid fa-arrow-left"></i> Select an entity set on the left to see its properties and navigation.</div>';
    return;
  }
  const seg = path[path.length - 1];
  const type = graph?.types[seg.typeFqn];
  if (!type) {
    detailEl.innerHTML = `<div class="navigator-detail-empty">Type <code>${esc(seg.typeFqn)}</code> not found in $metadata.</div>`;
    return;
  }

  const propsHtml = type.properties
    .map((p) => {
      const checked = seg.selected.has(p.name) ? 'checked' : '';
      const isKey = type.keys.includes(p.name);
      return `
      <label class="navigator-prop">
        <input type="checkbox" data-prop="${esc(p.name)}" ${checked} />
        <span class="navigator-prop-name">${esc(p.name)}${isKey ? ' <i class="fa-solid fa-key navigator-key-icon" title="Key"></i>' : ''}</span>
        <span class="navigator-prop-type">${esc(p.type)}</span>
      </label>
    `;
    })
    .join('');

  const navsHtml =
    type.navProps.length === 0
      ? '<p class="navigator-section-empty">No navigation properties.</p>'
      : type.navProps
          .map(
            (np) => `
        <button type="button" class="navigator-nav-chip"
                data-nav-prop="${esc(np.name)}"
                data-target="${esc(np.target)}"
                data-cardinality="${esc(np.cardinality)}"
                title="→ ${esc(np.target)}">
          <span class="navigator-nav-name">${esc(np.name)}</span>
          <span class="navigator-nav-card">${np.cardinality === 'N' ? '0..N' : '1..1'}</span>
          <i class="fa-solid fa-arrow-right" aria-hidden="true"></i>
        </button>
      `
          )
          .join('');

  detailEl.innerHTML = `
    <div class="navigator-detail-header">
      <span class="navigator-detail-title">${esc(seg.typeFqn)}</span>
      <span class="navigator-detail-meta">${type.properties.length} properties · ${type.navProps.length} navigations</span>
    </div>

    <p class="navigator-section-label">Properties (check to add to $select)</p>
    <div class="navigator-prop-list">${propsHtml}</div>

    <p class="navigator-section-label">Navigation</p>
    <div class="navigator-nav-list">${navsHtml}</div>
  `;
}

function renderPreview() {
  const previewEl = document.getElementById('navigatorPreview');
  const applyBtn = document.getElementById('btnNavigatorApply');
  const copyBtn = document.getElementById('btnNavigatorCopy');

  const composed = compose();
  if (!composed) {
    previewEl.textContent = '— no path selected —';
    applyBtn.disabled = true;
    copyBtn.disabled = true;
    return;
  }
  previewEl.textContent = previewText();
  applyBtn.disabled = false;
  copyBtn.disabled = false;
}

// ── URL composition delegates to url-composer ───────────

function compose() {
  return composeRequest(path);
}

function previewText() {
  return previewUrl(compose());
}

function needsKey(index) {
  // Root segment always allows a key. Intermediate segments allow a key only
  // when the navigation is 0..N — keying a 1..1 nav is invalid OData.
  if (index === 0) return true;
  return path[index]?.cardinality === 'N';
}

function renderKeyInputs(seg, index) {
  if (!needsKey(index)) return '';
  const keyFields = seg.keyParts ? Object.keys(seg.keyParts) : [];

  if (keyFields.length === 0) {
    // Type with no declared keys (rare) — keep a single freeform box for power users.
    return `<input class="navigator-bc-key" data-key-index="${index}" placeholder="key" value="${esc(seg.key || '')}" title="Composite syntax: Field='x',Field2=1" />`;
  }

  return keyFields
    .map((field) => {
      const value = seg.keyParts[field] ?? '';
      return `<input
      class="navigator-bc-key"
      data-key-index="${index}"
      data-key-field="${esc(field)}"
      placeholder="${esc(field)}"
      value="${esc(value)}"
      title="${esc(field)}"
    />`;
    })
    .join('');
}

// ── HTML escape ────────────────────────────────────────

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
