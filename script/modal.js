/**
 * modal.js
 * Accessibility helper for modal dialogs.
 *
 * Exposes openModal() / closeModal() which:
 *   - Toggle the .active class on the overlay
 *   - Save and restore focus to the element that had focus before opening
 *   - Trap Tab / Shift+Tab inside the modal while open
 *   - Close on Escape (topmost modal only, so nested dialogs work)
 *
 * The caller is still responsible for wiring click-outside-to-close on the
 * overlay backdrop, since that behavior varies per modal (e.g. the confirm
 * dialog intentionally cannot be dismissed by backdrop click).
 */

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

const stack = [];

function initializeModalAriaState() {
  document.querySelectorAll('.modal-overlay').forEach((overlay) => {
    const isActive = overlay.classList.contains('active');
    overlay.setAttribute('aria-hidden', isActive ? 'false' : 'true');
    if (!overlay.getAttribute('role')) overlay.setAttribute('role', 'dialog');
    if (!overlay.getAttribute('aria-modal')) overlay.setAttribute('aria-modal', 'true');
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initializeModalAriaState, { once: true });
} else {
  initializeModalAriaState();
}

function getFocusable(root) {
  return Array.from(root.querySelectorAll(FOCUSABLE)).filter(
    (el) => el.offsetParent !== null || el === document.activeElement
  );
}

function onKeydown(e) {
  const top = stack[stack.length - 1];
  if (!top) return;

  if (e.key === 'Escape') {
    e.stopPropagation();
    closeModal(top.overlay);
    return;
  }

  if (e.key !== 'Tab') return;

  const focusables = getFocusable(top.overlay);
  if (focusables.length === 0) {
    e.preventDefault();
    return;
  }

  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  const active = document.activeElement;

  if (e.shiftKey && active === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && active === last) {
    e.preventDefault();
    first.focus();
  }
}

export function openModal(overlay) {
  if (!overlay || stack.some((entry) => entry.overlay === overlay)) return;

  const previouslyFocused = document.activeElement;
  overlay.classList.add('active');

  // Ensure ARIA attributes are present even if HTML author forgot them.
  if (!overlay.getAttribute('role')) overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-hidden', 'false');

  stack.push({ overlay, previouslyFocused });

  if (stack.length === 1) {
    document.addEventListener('keydown', onKeydown, true);
  }

  // Move focus to the first focusable element inside the modal.
  const focusables = getFocusable(overlay);
  const target = focusables[0] || overlay;
  if (target === overlay && !overlay.hasAttribute('tabindex')) {
    overlay.setAttribute('tabindex', '-1');
  }
  // Defer focus so any opening transitions don't steal it back.
  requestAnimationFrame(() => target.focus());
}

export function closeModal(overlay) {
  if (!overlay) return;
  const idx = stack.findIndex((entry) => entry.overlay === overlay);
  if (idx === -1) return;

  const [entry] = stack.splice(idx, 1);
  overlay.classList.remove('active');
  overlay.setAttribute('aria-hidden', 'true');

  if (stack.length === 0) {
    document.removeEventListener('keydown', onKeydown, true);
  }

  const prev = entry.previouslyFocused;
  if (prev && typeof prev.focus === 'function' && document.contains(prev)) {
    requestAnimationFrame(() => prev.focus());
  }
}

export function isModalOpen(overlay) {
  return stack.some((entry) => entry.overlay === overlay);
}
