// Restore saved popup size BEFORE first paint to avoid layout flash.
// chrome.storage.local is async, so we apply dimensions as soon as the
// promise resolves. The CSS defaults (540 × 340) cover the brief gap.
//
// NOTE: This file is loaded as a classic <script> (not a module), so it
// cannot import from constants.js. The storage key 'popupSize' is kept
// in sync with STORAGE_KEYS.POPUP_SIZE in constants.js.
(() => {
  try {
    if (new URLSearchParams(window.location.search).get('mode') === 'maximized') {
      document.documentElement.classList.add('maximized-mode');
      return;
    }

    chrome.storage.local.get('popupSize').then((result) => {
      const s = result.popupSize;
      if (s && s.w && s.h) {
        document.documentElement.style.setProperty('--saved-w', s.w + 'px');
        document.documentElement.style.setProperty('--saved-h', s.h + 'px');
      }
    });
  } catch {
    /* storage unavailable — use CSS defaults */
  }
})();
