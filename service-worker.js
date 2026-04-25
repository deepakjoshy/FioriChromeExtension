/**
 * service-worker.js
 * Background service worker for Fiori Tools (MV3 module worker).
 */

import { Logger } from './script/logger.js';

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  switch (msg.message) {
  case 'AutoLoginClick':
    handleAutoLoginClick(msg, sendResponse);
    return true; // keep the channel open for the async response

  case 'hashchanger':
    handleHashChanger(msg);
    sendResponse('');
    return false;

  case 'PingSystem':
    handlePingSystem(msg, sendResponse);
    return true; // async response

  case 'ODataRequest':
    handleODataRequest(msg, sendResponse);
    return true; // async response

  case 'ODataCancel':
    handleODataCancel(msg, sendResponse);
    return false;

  default:
    sendResponse('');
    return false;
  }
});

async function handleAutoLoginClick(msg, sendResponse) {
  Logger.info('Auto-login initiated for', msg.origin);

  try {
    const existingTabs = await chrome.tabs.query({ url: msg.origin + '/*' });
    if (existingTabs.length > 0) {
      Logger.info('Closing existing tab(s) for origin', existingTabs.length);
      await Promise.all(
        existingTabs.map((t) =>
          chrome.tabs.remove(t.id).catch((err) => Logger.warn('Could not close tab', err.message))
        )
      );
    }
  } catch (err) {
    Logger.warn('Tab query failed', err.message);
  }

  let createdTab;
  try {
    createdTab = await chrome.tabs.create({ active: true, url: msg.url });
  } catch (err) {
    Logger.error('Tab creation failed', err);
    sendResponse({ message: 'Tab creation failed' });
    return;
  }
  Logger.info('New tab created', createdTab.id);

  const config = {
    username: msg.username,
    password: msg.password,
    language: msg.language,
  };
  msg.password = '';
  const scrub = () => {
    config.password = '';
  };

  try {
    await waitForTabComplete(createdTab.id, 30000);
  } catch (err) {
    scrub();
    Logger.warn('Tab load wait failed', err.message);
    sendResponse({ message: err.message });
    return;
  }

  Logger.info('Tab loaded, injecting login script');
  try {
    await chrome.scripting.executeScript({
      target: { tabId: createdTab.id },
      func: executeLogonScript,
      args: [config],
    });
    sendResponse({ message: 'Login script injected' });
  } catch (err) {
    sendResponse({ message: 'Script injection failed: ' + err.message });
  } finally {
    scrub();
  }
}

function waitForTabComplete(tabId, timeoutMs) {
  return new Promise((resolve, reject) => {
    const timeoutId = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(onUpdated);
      reject(new Error('Tab load timed out'));
    }, timeoutMs);

    function onUpdated(updatedTabId, changeInfo) {
      if (updatedTabId !== tabId) return;
      if (changeInfo.status !== 'complete') return;
      chrome.tabs.onUpdated.removeListener(onUpdated);
      clearTimeout(timeoutId);
      resolve();
    }

    chrome.tabs.onUpdated.addListener(onUpdated);
  });
}

async function handlePingSystem(msg, sendResponse) {
  const url = msg && msg.url;
  const timeoutMs = typeof msg.timeoutMs === 'number' ? msg.timeoutMs : 8000;

  if (!url) {
    sendResponse({ ok: false, error: 'missing url' });
    return;
  }

  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    sendResponse({ ok: false, error: 'invalid url' });
    return;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    sendResponse({ ok: false, error: 'unsupported protocol' });
    return;
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  const start = Date.now();

  try {
    // `mode: 'no-cors'` makes the response opaque, but the promise still
    // resolves on any successful network exchange. That is exactly what
    // a reachability check needs — we don't care about the response body,
    // just whether the server answered. Network errors (DNS, TLS, refused,
    // timeout) continue to reject the promise.
    const response = await fetch(url, {
      method: 'GET',
      mode: 'no-cors',
      cache: 'no-store',
      redirect: 'follow',
      credentials: 'omit',
      signal: controller.signal,
    });
    const latency = Date.now() - start;
    // In no-cors, status is 0 and type is 'opaque'; resolution == reachable.
    sendResponse({ ok: true, status: response.status || null, latency });
  } catch (err) {
    const latency = Date.now() - start;
    const isAbort = err && err.name === 'AbortError';
    const errName = (err && err.name) || 'Error';
    const errMsg = (err && err.message) || 'network error';
    Logger.warn('Ping failed for ' + url + ' · ' + errName + ': ' + errMsg);
    sendResponse({
      ok: false,
      error: isAbort ? 'timeout' : errName + ': ' + errMsg,
      latency,
    });
  } finally {
    clearTimeout(timeoutId);
  }
}

// Track in-flight OData requests by client-supplied ID so ODataCancel can abort them.
const inflightODataRequests = new Map();

// Derive the OData service root URL from an arbitrary OData URL.
// Prefers SAP pattern `…/sap/opu/odata/<ns>/<svc>`; falls back to stripping the last
// path segment. Returns a URL ending with '/'.
function deriveServiceRoot(rawUrl) {
  try {
    const u = new URL(rawUrl);
    const sap = u.pathname.match(/^(.*\/sap\/opu\/odata\/[^/]+\/[^/]+)(\/.*)?$/);
    if (sap) return u.origin + sap[1] + '/';
    // Strip entity-key segment like `EntitySet('K')`, then strip last path segment
    const noKey = u.pathname.replace(/\([^)]*\)\/?$/, '');
    const trimmed = noKey.replace(/\/[^/]*\/?$/, '/');
    return u.origin + (trimmed || '/');
  } catch {
    return rawUrl.split('?')[0].replace(/\/[^/]*$/, '/');
  }
}

function hasHeader(headers, name) {
  const lower = name.toLowerCase();
  return Object.keys(headers).some((k) => k.toLowerCase() === lower);
}

function handleODataCancel(msg, sendResponse) {
  const id = msg.id;
  const controller = id !== null && id !== undefined ? inflightODataRequests.get(id) : null;
  if (controller) {
    controller.abort();
    inflightODataRequests.delete(id);
    sendResponse({ ok: true, cancelled: true });
  } else {
    sendResponse({ ok: false });
  }
}

async function handleODataRequest(msg, sendResponse) {
  const { url, method = 'GET', headers: extraHeaders = {}, body, id } = msg;
  if (!url) { sendResponse({ ok: false, error: 'No URL provided' }); return; }

  const fetchHeaders = { 'X-Requested-With': 'XMLHttpRequest', ...extraHeaders };
  if (!hasHeader(fetchHeaders, 'Accept')) fetchHeaders['Accept'] = 'application/json';

  // Auto-fetch CSRF token for write ops — unless the caller already supplied one.
  if (method !== 'GET' && method !== 'HEAD' && !hasHeader(fetchHeaders, 'X-CSRF-Token')) {
    try {
      const serviceRoot = deriveServiceRoot(url);
      const csrfRes = await fetch(serviceRoot, {
        credentials: 'include',
        headers: { ...fetchHeaders, 'X-CSRF-Token': 'Fetch' },
      });
      const token = csrfRes.headers.get('x-csrf-token');
      if (token && token.toLowerCase() !== 'unsafe') fetchHeaders['X-CSRF-Token'] = token;
    } catch {
      // proceed without CSRF token
    }
  }

  if (body && method !== 'GET' && method !== 'DELETE' && !hasHeader(fetchHeaders, 'Content-Type')) {
    fetchHeaders['Content-Type'] = 'application/json';
  }

  const controller = new AbortController();
  if (id !== null && id !== undefined) inflightODataRequests.set(id, controller);
  const timeoutId = setTimeout(() => controller.abort(), 30000);
  const start = Date.now();

  try {
    const fetchOptions = {
      method,
      credentials: 'include',
      headers: fetchHeaders,
      signal: controller.signal,
    };
    if (body && method !== 'GET' && method !== 'DELETE') fetchOptions.body = body;

    const response = await fetch(url, fetchOptions);
    const latency = Date.now() - start;
    const responseBody = await response.text();

    const responseHeaders = {};
    response.headers.forEach((val, key) => { responseHeaders[key] = val; });

    sendResponse({
      ok: response.ok,
      status: response.status,
      statusText: response.statusText,
      latency,
      body: responseBody,
      headers: responseHeaders,
    });
  } catch (err) {
    const latency = Date.now() - start;
    const cancelled = err?.name === 'AbortError';
    sendResponse({
      ok: false,
      cancelled,
      error: cancelled ? (latency >= 30000 ? 'Request timed out' : 'Cancelled') : err.message,
      latency,
    });
  } finally {
    clearTimeout(timeoutId);
    if (id !== null && id !== undefined) inflightODataRequests.delete(id);
  }
}

async function handleHashChanger(msg) {
  Logger.info('Hash change requested', msg.hash);

  const isFiori =
    msg.currenturl &&
    (msg.currenturl.includes('/sap/bc/ui2/flp') ||
      msg.currenturl.includes('/sap/bc/ui5_ui5/ui2/'));
  if (!isFiori) return;

  try {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tabs || !tabs[0]) return;
    await chrome.scripting.executeScript({
      target: { tabId: tabs[0].id },
      // Injected content script — runs in the target page
      func: (hashArg) => {
        const l = location;
        if (l.href.includes('/sap/bc/ui2/flp') || l.href.includes('/sap/bc/ui5_ui5/ui2/')) {
          l.href = l.href.replace(l.hash, hashArg.hash);
        }
      },
      args: [{ hash: msg.hash }],
    });
  } catch (err) {
    Logger.error('Hash change script injection failed', err);
  }
}

// Injected content script — uses var/function intentionally (runs on target page)
/* global window, document, MutationObserver */
function executeLogonScript(config) {
  function setNativeValue(el, value) {
    var nativeInputValueSetter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      'value'
    ).set;
    nativeInputValueSetter.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function setNativeSelect(el, value) {
    el.value = value;
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function tryLogin() {
    var usernameInput = document.getElementById('USERNAME_FIELD-inner');
    var passwordInput = document.getElementById('PASSWORD_FIELD-inner');
    var languageSelect = document.getElementById('LANGUAGE_SELECT');
    var loginButton = document.getElementById('LOGIN_LINK');

    if (loginButton && usernameInput && passwordInput) {
      // When a language is configured, LANGUAGE_SELECT must also be in the DOM
      // before we submit — otherwise the form posts with the default language.
      if (config.language && !languageSelect) return false;
      setNativeValue(usernameInput, config.username);
      setNativeValue(passwordInput, config.password);
      if (config.language && languageSelect) {
        setNativeSelect(languageSelect, config.language);
        // Give the login page time to process the language change before submit.
        setTimeout(function () { loginButton.click(); }, 1500);
      } else {
        loginButton.click();
      }
      return true;
    }

    var usernameInputEP = document.getElementById('logonuidfield');
    var passwordInputEP = document.getElementById('logonpassfield');
    var loginButtonEP = document.getElementsByName('uidPasswordLogon');

    if (loginButtonEP[0] && usernameInputEP && passwordInputEP) {
      setNativeValue(usernameInputEP, config.username);
      setNativeValue(passwordInputEP, config.password);
      loginButtonEP[0].click();
      return true;
    }

    return false;
  }

  if (tryLogin()) return;

  var done = false;
  var observer;
  var timeoutId;

  function finish() {
    if (done) return;
    done = true;
    if (observer) observer.disconnect();
    if (timeoutId) clearTimeout(timeoutId);
  }

  observer = new MutationObserver(function () {
    if (done) return;
    if (tryLogin()) finish();
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });

  timeoutId = setTimeout(function () {
    if (done) return;
    done = true;
    if (observer) observer.disconnect();
    console.warn('[Fiori Tools] No login form found within timeout');
  }, 15000);
}
