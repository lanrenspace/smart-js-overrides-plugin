const STORAGE_KEY = 'overrides';
const MODE_REDIRECT = 'redirect';
const MODE_PATCH = 'patch';

let patchOverrides = [];

chrome.runtime.onInstalled.addListener(syncRulesFromStorage);
chrome.runtime.onStartup.addListener(syncRulesFromStorage);

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === 'resyncRules') {
    syncRulesFromStorage()
      .then(() => sendResponse({ success: true }))
      .catch((error) => sendResponse({ success: false, error: error.message }));
    return true; // Keep the message channel open for async response.
  }
});

chrome.webNavigation.onCompleted.addListener(
  (details) => {
    if (!patchOverrides.length || details.frameId !== 0) {
      return;
    }

    const matching = patchOverrides.filter((item) => item.matcher?.test(details.url));
    matching.forEach((item) => injectPatch(details.tabId, details.frameId, item.code));
  },
  { url: [{ urlContains: '' }] }
);

async function syncRulesFromStorage() {
  const { overrides = [] } = await chrome.storage.local.get(STORAGE_KEY);
  const enabledOverrides = overrides.filter((item) => item.enabled);

  const redirectOverrides = enabledOverrides.filter(
    (item) => (item.type ?? MODE_REDIRECT) === MODE_REDIRECT && item.urlFilter?.trim() && item.code?.trim()
  );

  const patchOnly = enabledOverrides.filter(
    (item) => (item.type ?? MODE_REDIRECT) === MODE_PATCH && (item.pageFilter || item.urlFilter) && item.patchCode?.trim()
  );

  patchOverrides = patchOnly
    .map((item) => ({
      ...item,
      matcher: buildMatcher((item.pageFilter ?? item.urlFilter ?? '').trim()),
      code: item.patchCode ?? item.code ?? ''
    }))
    .filter((item) => item.matcher && item.code);

  await syncRedirectRules(redirectOverrides);
}

async function syncRedirectRules(redirectOverrides) {
  const existingRules = await chrome.declarativeNetRequest.getDynamicRules();
  const removeRuleIds = existingRules.map((rule) => rule.id);

  if (removeRuleIds.length) {
    await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds });
  }

  if (!redirectOverrides.length) {
    return;
  }

  const addRules = redirectOverrides.map((item, index) => ({
    id: item.id ?? index + 1,
    priority: item.priority ?? 1,
    action: {
      type: chrome.declarativeNetRequest.RuleActionType.REDIRECT,
      redirect: {
        url: codeToDataUrl(item.code)
      }
    },
    condition: {
      urlFilter: item.urlFilter,
      resourceTypes: ['script'],
      initiatorDomains: item.initiatorDomains?.length ? item.initiatorDomains : undefined,
      excludedInitiatorDomains: item.excludedInitiatorDomains?.length
        ? item.excludedInitiatorDomains
        : undefined
    }
  }));

  await chrome.declarativeNetRequest.updateDynamicRules({
    addRules
  });
}

function injectPatch(tabId, frameId, code) {
  if (!code) {
    return;
  }

  chrome.scripting
    .executeScript({
      target: { tabId, frameIds: [frameId] },
      func: (userCode) => {
        try {
          // eslint-disable-next-line no-eval
          (0, eval)(userCode);
        } catch (error) {
          console.error('[JS Overrides] 补丁执行失败', error);
        }
      },
      args: [code],
      world: 'MAIN'
    })
    .catch((error) => console.error('[JS Overrides] 注入补丁失败', error));
}

function buildMatcher(pattern) {
  if (!pattern) {
    return null;
  }

  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(escaped);
}

function codeToDataUrl(code) {
  const encoder = new TextEncoder();
  const bytes = encoder.encode(code);
  let binary = '';

  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }

  const base64 = btoa(binary);
  return `data:text/javascript;base64,${base64}`;
}

