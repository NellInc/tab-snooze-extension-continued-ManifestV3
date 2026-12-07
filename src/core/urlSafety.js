/* global chrome */

const MAX_URL_LENGTH = 8192;
const ALLOWED_EXTERNAL_PROTOCOLS = new Set(['http:', 'https:', 'ftp:', 'file:']);
const EXT_PROTO = 'chrome-extension:';

export function getOwnExtensionOrigin() {
  try {
    if (
      typeof chrome !== 'undefined' &&
      chrome &&
      chrome.runtime &&
      typeof chrome.runtime.getURL === 'function'
    ) {
      const rootUrl = chrome.runtime.getURL('');
      if (typeof rootUrl === 'string' && rootUrl.indexOf(EXT_PROTO) === 0) {
        return new URL(rootUrl).origin;
      }
    }
    if (
      typeof chrome !== 'undefined' &&
      chrome &&
      chrome.runtime &&
      typeof chrome.runtime.id === 'string' &&
      chrome.runtime.id.length > 0
    ) {
      return EXT_PROTO + '//' + chrome.runtime.id;
    }
  } catch (err) {
    // Ignore environment lookup errors in unit tests.
  }
  return null;
}

export function isOwnTodoExtensionUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || rawUrl.length === 0 || rawUrl.length > MAX_URL_LENGTH) {
    return false;
  }

  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch (err) {
    return false;
  }

  if (parsed.protocol !== EXT_PROTO) {
    return false;
  }

  const ownOrigin = getOwnExtensionOrigin();
  if (!ownOrigin || parsed.origin !== ownOrigin) {
    return false;
  }

  if (parsed.pathname !== '/index.html') {
    return false;
  }

  const hash = parsed.hash || '';
  return (
    hash === '#todo' ||
    hash.startsWith('#todo?') ||
    hash === '#/todo' ||
    hash.startsWith('#/todo?')
  );
}

export function isSnoozeableUrl(rawUrl) {
  if (typeof rawUrl !== 'string') {
    return false;
  }

  const trimmed = rawUrl.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_URL_LENGTH) {
    return false;
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch (err) {
    return false;
  }

  if (ALLOWED_EXTERNAL_PROTOCOLS.has(parsed.protocol)) {
    return true;
  }

  return isOwnTodoExtensionUrl(trimmed);
}

export function isWakeableUrl(rawUrl) {
  return isSnoozeableUrl(rawUrl);
}

export function isSameSnoozeEntry(a, b) {
  if (!a || !b) {
    return false;
  }
  if (a.id && b.id) {
    return a.id === b.id;
  }
  if (a.url !== b.url || a.when !== b.when) {
    return false;
  }
  if (
    typeof a.sleepStart === 'number' &&
    typeof b.sleepStart === 'number' &&
    a.sleepStart !== b.sleepStart
  ) {
    return false;
  }
  return true;
}
