/**
 * helpmodal.js
 * Shared wiring for per-tab Help modals.
 *
 * Convention:
 *   - Help trigger button:  <button data-help-target="myHelpModal">…</button>
 *   - Close buttons inside: <button data-help-close>…</button>
 *   - Overlay element:      <div id="myHelpModal" class="modal-overlay help-modal">…</div>
 *
 * Backdrop click on any .modal-overlay.help-modal closes it.
 */

import { openModal, closeModal } from './modal.js';

export function initHelpModals() {
  document.querySelectorAll('[data-help-target]').forEach((btn) => {
    const overlay = document.getElementById(btn.dataset.helpTarget);
    if (!overlay) return;
    btn.addEventListener('click', () => openModal(overlay));
  });

  document.querySelectorAll('[data-help-close]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const overlay = btn.closest('.modal-overlay');
      if (overlay) closeModal(overlay);
    });
  });

  document.querySelectorAll('.modal-overlay.help-modal').forEach((overlay) => {
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) closeModal(overlay);
    });
  });
}
