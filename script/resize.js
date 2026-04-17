/**
 * resize.js
 * Drag-to-resize for Fiori Tools Extension popup.
 *
 * How it works:
 *   1. User drags the grip in the bottom-right corner.
 *   2. Body width/height update in real-time → Chrome popup window follows.
 *   3. Final dimensions are written to localStorage key "popupSize".
 *   4. On next open, index.html's inline <head> script reads those values and
 *      sets CSS custom properties (--saved-w / --saved-h) before first paint,
 *      so the popup opens at the saved size with no flash.
 */

;(function () {
  'use strict';

  var MIN_W = 400,  MAX_W = 780;
  var MIN_H = 260,  MAX_H = 580;

  document.addEventListener('DOMContentLoaded', function () {

    var handle     = document.getElementById('resizeHandle');
    var dragging   = false;
    var startX, startY, startW, startH;

    /* ── Start drag ── */
    handle.addEventListener('mousedown', function (e) {
      dragging = true;
      startX   = e.clientX;
      startY   = e.clientY;
      startW   = document.body.offsetWidth;
      startH   = document.body.offsetHeight;

      /* Prevent text selection while dragging */
      document.body.style.userSelect    = 'none';
      document.body.style.pointerEvents = 'none';
      handle.style.pointerEvents        = 'auto'; /* keep handle responsive */

      e.preventDefault();
    });

    /* ── Update size during drag ── */
    window.addEventListener('mousemove', function (e) {
      if (!dragging) return;

      var newW = clamp(startW + (e.clientX - startX), MIN_W, MAX_W);
      var newH = clamp(startH + (e.clientY - startY), MIN_H, MAX_H);

      document.body.style.width  = newW + 'px';
      document.body.style.height = newH + 'px';
    });

    /* ── End drag ── */
    window.addEventListener('mouseup', function () {
      if (!dragging) return;
      dragging = false;

      document.body.style.userSelect    = '';
      document.body.style.pointerEvents = '';
      handle.style.pointerEvents        = '';

      /* Persist so the popup reopens at the same size */
      try {
        localStorage.setItem('popupSize', JSON.stringify({
          w: document.body.offsetWidth,
          h: document.body.offsetHeight
        }));
      } catch (e) {}
    });

  });

  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

}());
