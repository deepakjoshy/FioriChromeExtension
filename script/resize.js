/**
 * resize.js
 * Drag-to-resize for Fiori Tools Extension popup.
 *
 * How it works:
 *   1. User drags the grip in the bottom-right corner.
 *   2. Body width/height update in real-time → Chrome popup window follows.
 *   3. Final dimensions are written to chrome.storage.local key "popupSize".
 *   4. On next open, popup-init.js reads those values and sets CSS custom
 *      properties (--saved-w / --saved-h), so the popup opens at the saved
 *      size with minimal flash.
 */

import { STORAGE_KEYS } from './constants.js';

const MIN_W = 400;
const MAX_W = 780;
const MIN_H = 260;
const MAX_H = 580;

const clamp = (val, min, max) => Math.max(min, Math.min(max, val));

export function initResize() {
  const handle = document.getElementById('resizeHandle');
  let dragging = false;
  let startX, startY, startW, startH;

  /* ── Start drag ── */
  handle.addEventListener('mousedown', (e) => {
    dragging = true;
    startX = e.clientX;
    startY = e.clientY;
    startW = document.body.offsetWidth;
    startH = document.body.offsetHeight;

    /* Prevent text selection while dragging */
    document.body.style.userSelect = 'none';
    document.body.style.pointerEvents = 'none';
    handle.style.pointerEvents = 'auto'; /* keep handle responsive */

    e.preventDefault();
  });

  /* ── Update size during drag ── */
  window.addEventListener('mousemove', (e) => {
    if (!dragging) return;

    const newW = clamp(startW + (e.clientX - startX), MIN_W, MAX_W);
    const newH = clamp(startH + (e.clientY - startY), MIN_H, MAX_H);

    document.body.style.width = newW + 'px';
    document.body.style.height = newH + 'px';
  });

  /* ── End drag ── */
  window.addEventListener('mouseup', () => {
    if (!dragging) return;
    dragging = false;

    document.body.style.userSelect = '';
    document.body.style.pointerEvents = '';
    handle.style.pointerEvents = '';

    /* Persist so the popup reopens at the same size */
    try {
      chrome.storage.local.set({
        [STORAGE_KEYS.POPUP_SIZE]: {
          w: document.body.offsetWidth,
          h: document.body.offsetHeight,
        },
      });
    } catch {
      /* storage write failed — non-critical */
    }
  });
}
