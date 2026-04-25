/**
 * main.js — Application entry point.
 * Single DOMContentLoaded bootstrap that calls each feature module's init().
 */

import { initTabNav } from './templatenav.js';
import { initResize } from './resize.js';
import { initAutoLogin } from './autologin.js';
import { initFavoriteApps } from './favoriteapps.js';
import { initManageConfig } from './manageconfig.js';
import { initAppInfo } from './appinfo.js';
import { initSystemHealth } from './systemhealth.js';
import { initTCodeLookup } from './tcodelookup.js';
import { initIntentBuilder } from './intentbuilder.js';
import { initODataTester } from './odatatester.js';
import { initHelpModals } from './helpmodal.js';
import { initFullscreen } from './fullscreen.js';

document.addEventListener('DOMContentLoaded', () => {
  const lazyInitializers = {
    'tab-apps': initFavoriteApps,
    'tab-appinfo': initAppInfo,
    'tab-tcode': initTCodeLookup,
    'tab-intent': initIntentBuilder,
    'tab-odata': initODataTester,
  };
  const initializedTabs = new Set();

  function initializeTab(panelId) {
    if (!panelId || initializedTabs.has(panelId)) return;
    const initFn = lazyInitializers[panelId];
    if (!initFn) return;
    initFn();
    initializedTabs.add(panelId);
  }

  initTabNav({ onTabActivated: initializeTab });
  initResize();
  initAutoLogin();
  initSystemHealth();
  initManageConfig();
  initHelpModals();
  initFullscreen();

  const activePanel = document.querySelector('.bhoechie-tab-content.active')?.id;
  initializeTab(activePanel);
});
