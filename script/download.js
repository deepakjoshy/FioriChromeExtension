/**
 * download.js
 * Safe file-download helper. Revokes the object URL only after
 * chrome.downloads.onChanged reports the download finished, which
 * eliminates the race with the immediate revoke inside the callback.
 */

export async function downloadJson(jsonStr, filename) {
  const blob = new Blob([jsonStr], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  try {
    const downloadId = await chrome.downloads.download({ url, filename });
    await waitForDownload(downloadId);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function waitForDownload(downloadId) {
  return new Promise((resolve) => {
    const onChanged = (delta) => {
      if (delta.id !== downloadId || !delta.state) return;
      const next = delta.state.current;
      if (next === 'complete' || next === 'interrupted') {
        chrome.downloads.onChanged.removeListener(onChanged);
        resolve();
      }
    };
    chrome.downloads.onChanged.addListener(onChanged);
  });
}
