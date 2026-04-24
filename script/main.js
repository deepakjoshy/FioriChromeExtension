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
  initTabNav();
  initResize();
  initAutoLogin();
  initFavoriteApps();
  initManageConfig();
  initAppInfo();
  initSystemHealth();
  initTCodeLookup();
  initIntentBuilder();
  initODataTester();
  initHelpModals();
  initFullscreen();
});
