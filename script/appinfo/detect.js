/**
 * detect.js — Heuristics for identifying the Fiori App ID of the current tab.
 * Handles DOM probing in the target page (MAIN world) and builds search
 * candidates for api.lookupAppIdFromCandidates.
 */

import { Logger } from '../logger.js';

export function findDirectAppId(...values) {
  for (const value of values) {
    if (!value) continue;
    const match = String(value).match(/\bF\d{4}\b/i);
    if (match) {
      return match[0].toUpperCase();
    }
  }
  return '';
}

export function parseIntentFromHash(hash) {
  if (!hash) return { semanticObject: '', action: '' };

  const trimmedHash = String(hash).replace(/^#/, '');
  const intentPart = trimmedHash.split('?')[0] || '';
  const dashIndex = intentPart.indexOf('-');
  if (dashIndex <= 0) {
    return { semanticObject: intentPart, action: '' };
  }

  return {
    semanticObject: intentPart.slice(0, dashIndex),
    action: intentPart.slice(dashIndex + 1),
  };
}

export function normalizeCandidate(value) {
  const trimmed = String(value || '').trim();
  return trimmed.length > 120 ? trimmed.slice(0, 120) : trimmed;
}

export function buildSearchCandidates(context) {
  const candidates = [];
  const pushCandidate = (value) => {
    const normalized = normalizeCandidate(value);
    if (!normalized || candidates.includes(normalized)) return;
    candidates.push(normalized);
  };

  pushCandidate(
    findDirectAppId(
      context.pageAppId,
      context.url,
      context.title,
      context.sapAppId,
      context.componentName
    )
  );
  if (context.semanticObject && context.action) {
    pushCandidate(context.semanticObject + '-' + context.action);
  }
  pushCandidate(context.pageAppTitle);
  pushCandidate(context.technicalComponentId);
  pushCandidate(context.supportComponent);
  pushCandidate(context.semanticObject);
  pushCandidate(context.sapAppId);
  pushCandidate(context.componentName);
  pushCandidate(context.title);

  return candidates.filter(Boolean);
}

export async function probeRuntimeContext(tabId) {
  try {
    const frameResults = await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      world: 'MAIN',
      func: () => {
        function normalizeText(value) {
          return String(value || '')
            .replace(/\s+/g, ' ')
            .trim();
        }

        function textFromSelectors(selectors, root) {
          for (const selector of selectors) {
            const node = (root || document).querySelector(selector);
            const text = normalizeText(node?.textContent);
            if (text) {
              return text;
            }
          }
          return '';
        }

        function findAboutContainers() {
          const containers = [...document.querySelectorAll('[id*="aboutDialog"]')];
          return containers.length > 0 ? containers : [document.body];
        }

        function findAboutDialogValue(labelText) {
          const containers = findAboutContainers();

          for (const container of containers) {
            const labelNodes = container.querySelectorAll(
              '.sapUiFormCLElement .sapMLabel, .sapUiFormCLElement [class*="sapMLabel"]'
            );

            for (const labelNode of labelNodes) {
              const normalizedLabel = normalizeText(labelNode.textContent).replace(/:\s*$/, '');
              if (normalizedLabel !== labelText) continue;

              const element = labelNode.closest('.sapUiFormCLElement');
              if (!element) continue;

              const valueNode = element.querySelector('.sapMText');
              const valueText = normalizeText(valueNode?.textContent);
              if (valueText) {
                return valueText;
              }
            }
          }

          return '';
        }

        function findAppIdFromAboutText() {
          const containers = findAboutContainers();
          for (const container of containers) {
            const fullText = normalizeText(container.textContent);
            if (!fullText) continue;

            const labeledMatch = fullText.match(/\bID\s*:?\s*(F\d{4})\b/i);
            if (labeledMatch) {
              return labeledMatch[1].toUpperCase();
            }

            const fallbackMatch = fullText.match(/\b(F\d{4})\b/i);
            if (fallbackMatch) {
              return fallbackMatch[1].toUpperCase();
            }
          }

          return '';
        }

        const data = {
          frameHref: location.href,
          href: location.href,
          title: document.title,
          hash: location.hash,
          semanticObject: '',
          action: '',
          pageAppId: '',
          pageAppTitle: '',
          supportComponent: '',
          technicalComponentId: '',
          sapAppId: '',
          componentName: '',
        };

        const hashText = (location.hash || '').replace(/^#/, '');
        const intentPart = hashText.split('?')[0] || '';
        const dashIndex = intentPart.indexOf('-');
        if (dashIndex > 0) {
          data.semanticObject = intentPart.slice(0, dashIndex);
          data.action = intentPart.slice(dashIndex + 1);
        } else {
          data.semanticObject = intentPart;
        }

        data.pageAppId =
          textFromSelectors(
            [
              '#aboutDialogFragment--appInfoAppIdText',
              '[id$="appInfoAppIdText"]',
              '[data-sap-ui$="appInfoAppIdText"]',
              '[id*="appInfoAppIdText"]',
            ],
            document
          ) ||
          findAboutDialogValue('ID') ||
          findAppIdFromAboutText();
        data.pageAppTitle =
          textFromSelectors(
            [
              '#aboutDialogFragment--appInfoAppTitleText',
              '[id$="appInfoAppTitleText"]',
              '[data-sap-ui$="appInfoAppTitleText"]',
              '[id*="appInfoAppTitleText"]',
            ],
            document
          ) || findAboutDialogValue('Title');
        data.supportComponent =
          textFromSelectors(
            [
              '#aboutDialogFragment--appInfoAppSupportInfoText',
              '[id$="appInfoAppSupportInfoText"]',
              '[data-sap-ui$="appInfoAppSupportInfoText"]',
              '[id*="appInfoAppSupportInfoText"]',
            ],
            document
          ) || findAboutDialogValue('Component');
        data.technicalComponentId =
          textFromSelectors(
            [
              '#aboutDialogFragment--appInfoTechnicalAppComponentIdText',
              '[id$="appInfoTechnicalAppComponentIdText"]',
              '[data-sap-ui$="appInfoTechnicalAppComponentIdText"]',
              '[id*="appInfoTechnicalAppComponentIdText"]',
            ],
            document
          ) || findAboutDialogValue('Technical Component ID');

        const currentApp =
          globalThis.sap?.ushell?.Container?.getService?.(
            'AppLifeCycle'
          )?.getCurrentApplication?.() || null;
        const componentInstance = currentApp?.componentInstance || null;

        try {
          data.sapAppId = componentInstance?.getManifestEntry?.('sap.app')?.id || '';
        } catch {
          data.sapAppId = '';
        }

        try {
          data.componentName = componentInstance?.getMetadata?.().getComponentName?.() || '';
        } catch {
          data.componentName = '';
        }

        return data;
      },
    });

    const runtimes = frameResults.map((entry) => entry.result).filter(Boolean);
    const runtimeWithDirectId = runtimes.find((entry) => /^F\d{4}$/i.test(entry.pageAppId || ''));

    if (runtimeWithDirectId) {
      return runtimeWithDirectId;
    }

    if (runtimes.length === 0) {
      return null;
    }

    return runtimes.reduce(
      (merged, entry) => ({
        frameHref: merged.frameHref || entry.frameHref || '',
        href: merged.href || entry.href || '',
        title: merged.title || entry.title || '',
        hash: merged.hash || entry.hash || '',
        semanticObject: merged.semanticObject || entry.semanticObject || '',
        action: merged.action || entry.action || '',
        pageAppId: merged.pageAppId || entry.pageAppId || '',
        pageAppTitle: merged.pageAppTitle || entry.pageAppTitle || '',
        supportComponent: merged.supportComponent || entry.supportComponent || '',
        technicalComponentId: merged.technicalComponentId || entry.technicalComponentId || '',
        sapAppId: merged.sapAppId || entry.sapAppId || '',
        componentName: merged.componentName || entry.componentName || '',
      }),
      {
        frameHref: '',
        href: '',
        title: '',
        hash: '',
        semanticObject: '',
        action: '',
        pageAppId: '',
        pageAppTitle: '',
        supportComponent: '',
        technicalComponentId: '',
        sapAppId: '',
        componentName: '',
      }
    );
  } catch (error) {
    Logger.warn('Current-tab runtime probe failed', error);
    return null;
  }
}

export async function ensureAboutDialogOpen(tabId) {
  try {
    const [result] = await chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      func: async () => {
        const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

        function isVisible(element) {
          if (!element) return false;
          if (element.getAttribute('aria-hidden') === 'true') return false;
          if (element.closest('[aria-hidden="true"]')) return false;

          const style = getComputedStyle(element);
          return (
            style.display !== 'none' &&
            style.visibility !== 'hidden' &&
            element.getClientRects().length > 0
          );
        }

        function findClickable(selectors) {
          for (const selector of selectors) {
            const element = document.querySelector(selector);
            if (isVisible(element)) {
              return element;
            }
          }
          return null;
        }

        function findAboutDialog() {
          return findClickable([
            '#aboutDialogFragment--aboutDialog',
            '[id$="aboutDialog"][role="dialog"]',
          ]);
        }

        if (findAboutDialog()) {
          return { opened: false, available: true, reason: 'already-open' };
        }

        const userMenuButton = findClickable([
          '#userActionsMenuHeaderButton',
          '[id$="userActionsMenuHeaderButton"]',
          '[aria-label^="Profile of "]',
          '.sapFAvatar.sapFAvatarFocusable[aria-haspopup="menu"]',
        ]);
        if (!userMenuButton) {
          return { opened: false, available: false, reason: 'menu-button-not-found' };
        }

        userMenuButton.click();

        let aboutButton = null;
        for (let attempt = 0; attempt < 10; attempt += 1) {
          aboutButton = findClickable([
            '#__list6-4-aboutBtn',
            '[id$="aboutBtn"]',
            '[title="About"]',
            '[aria-label*="About"]',
          ]);
          if (aboutButton) break;
          await wait(150);
        }

        if (!aboutButton) {
          return { opened: false, available: false, reason: 'about-button-not-found' };
        }

        aboutButton.click();

        for (let attempt = 0; attempt < 12; attempt += 1) {
          if (findAboutDialog()) {
            return { opened: true, available: true, reason: 'opened' };
          }
          await wait(150);
        }

        return { opened: true, available: false, reason: 'dialog-not-found' };
      },
    });

    return result?.result || null;
  } catch (error) {
    Logger.warn('Failed to open About dialog on current tab', error);
    return null;
  }
}

export async function closeAboutDialog(tabId) {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      func: () => {
        const closeButton = document.querySelector(
          '#aboutDialogFragment--aboutDialogCloseButton, [id$="aboutDialogCloseButton"]'
        );
        closeButton?.click();
      },
    });
  } catch (error) {
    Logger.warn('Failed to close About dialog on current tab', error);
  }
}

export async function getCurrentTabContext() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  const activeTab = tabs?.[0];
  if (!activeTab?.id) {
    throw new Error('No active tab found');
  }

  const url = activeTab.url || '';
  const title = activeTab.title || '';
  const isLikelyFioriPage =
    url.includes('/sap/bc/ui2/flp') ||
    url.includes('/sap/bc/ui5_ui5/ui2/') ||
    url.includes('/sap/bc/ui5_ui5/sap/');

  const hash = (() => {
    try {
      return url ? new URL(url).hash : '';
    } catch {
      return '';
    }
  })();

  let runtime = null;
  if (isLikelyFioriPage) {
    runtime = await probeRuntimeContext(activeTab.id);

    let openedAboutDialog = false;
    if (!/^F\d{4}$/i.test(runtime?.pageAppId || '')) {
      const aboutDialogState = await ensureAboutDialogOpen(activeTab.id);
      openedAboutDialog = Boolean(aboutDialogState?.opened);

      if (aboutDialogState?.available) {
        runtime = (await probeRuntimeContext(activeTab.id)) || runtime;
      }
    }

    if (openedAboutDialog) {
      await closeAboutDialog(activeTab.id);
    }
  }

  const parsedIntent = parseIntentFromHash(runtime?.hash || hash);

  return {
    tabId: activeTab.id,
    url,
    title,
    isLikelyFioriPage,
    hash,
    semanticObject: runtime?.semanticObject || parsedIntent.semanticObject,
    action: runtime?.action || parsedIntent.action,
    pageAppId: runtime?.pageAppId || '',
    pageAppTitle: runtime?.pageAppTitle || '',
    supportComponent: runtime?.supportComponent || '',
    technicalComponentId: runtime?.technicalComponentId || '',
    sapAppId: runtime?.sapAppId || '',
    componentName: runtime?.componentName || '',
  };
}
