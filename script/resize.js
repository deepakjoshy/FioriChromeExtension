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
  const bottomHandle = document.getElementById('resizeHandle');
  const rightHandle  = document.getElementById('resizeHandleRight');
  const cornerHandle = document.getElementById('resizeHandleCorner');

  let mode = null; // 'h' | 'w' | 'both'
  let startX, startY, startW, startH;

  function beginDrag(e, resizeMode) {
    mode   = resizeMode;
    startX = e.clientX;
    startY = e.clientY;
    startW = document.body.offsetWidth;
    startH = document.body.offsetHeight;
    document.body.style.userSelect = 'none';
    e.preventDefault();
  }

  bottomHandle.addEventListener('mousedown', (e) => beginDrag(e, 'h'));
  rightHandle.addEventListener('mousedown',  (e) => beginDrag(e, 'w'));
  cornerHandle.addEventListener('mousedown', (e) => beginDrag(e, 'both'));

  window.addEventListener('mousemove', (e) => {
    if (!mode) return;
    if (mode === 'h' || mode === 'both') {
      document.body.style.height = clamp(startH + (e.clientY - startY), MIN_H, MAX_H) + 'px';
    }
    if (mode === 'w' || mode === 'both') {
      document.body.style.width = clamp(startW + (e.clientX - startX), MIN_W, MAX_W) + 'px';
    }
  });

  window.addEventListener('mouseup', () => {
    if (!mode) return;
    mode = null;
    document.body.style.userSelect = '';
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
