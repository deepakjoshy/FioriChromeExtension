/**
 * fullscreen.js
 * Opens the extension UI in a full browser tab for extra workspace.
 */

export function initFullscreen() {
  const openMaximizedBtn = document.getElementById('btnOpenMaximized');
  if (!openMaximizedBtn) return;

  const isMaximizedMode = new URLSearchParams(window.location.search).get('mode') === 'maximized';
  if (isMaximizedMode) {
    openMaximizedBtn.setAttribute('aria-hidden', 'true');
    openMaximizedBtn.style.display = 'none';
    return;
  }

  openMaximizedBtn.addEventListener('click', async () => {
    const targetUrl = chrome.runtime.getURL('index.html?mode=maximized');

    try {
      await chrome.tabs.create({ url: targetUrl });
      window.close();
    } catch {
      window.open(targetUrl, '_blank', 'noopener,noreferrer');
    }
  });
}
