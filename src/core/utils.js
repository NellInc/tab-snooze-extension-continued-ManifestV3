// @flow
import chromep from 'chrome-promise';
import { APP_BASE_PATH, BACKGROUND_PATH } from '../paths';
export { calcNextOccurrenceForPeriod } from './period';

// Adding chrome manually to global scope, for ESLint
/* global chrome */

export function isBackgroundScript() {
  const hashPath = window.location.hash.substring(1);
  return hashPath === BACKGROUND_PATH;
}

export function isMacOS() {
  return navigator.platform.toUpperCase().indexOf('MAC') >= 0;
}

/*
    Create tabs and call callback() when they are all created.
*/
export function createTabs(
  tabInfos: Array<SnoozedTab>,
  makeActive: boolean
): Promise<Array<ChromeTab>> {
  const allTabsCreatedPromise = Promise.all(
    tabInfos.map(tabInfo =>
      chromep.tabs.create({
        url: tabInfo.url,
        active: makeActive,
      })
    )
  );

  return allTabsCreatedPromise;
}

export async function createCenteredWindow(
  path: string,
  width: number,
  height: number
) {
  const newWindow = await chromep.windows.create({
    type: 'popup',
    state: 'normal',
    url: APP_BASE_PATH + path,
    left: Math.round((window.screen.width - width) / 2),
    top: Math.round((window.screen.height - height) / 3),
    width,
    height,
    focused: true,
  });

  chromep.windows.update(newWindow.id, { focused: true });
}

export async function createTab(path: string) {
  if (!path.startsWith('http')) {
    path = APP_BASE_PATH + path;
  }

  const newTab = await chromep.tabs.create({
    url: path,
    active: true,
  });

  chromep.windows.update(newTab.windowId, { focused: true });
}

/* 
  Show desktop notification for the given tabs,
  and make the jumpToTab active, if notification is clicked.
*/
export async function notifyUserAboutNewTabs(
  tabs: Array<SnoozedTab>,
  jumpToTab: ChromeTab
) {
  const message = tabs.map(tab => tab.title).join('\n');

  const title =
    'Tab Snooze woke up ' +
    (tabs.length > 1 ? `${tabs.length} tabs` : 'a tab'); // plural handling
  // Console log
  console.log(title);

  const faviconUrl = tabs[0].favicon;
  let faviconURI;

  if (faviconUrl) {
    try {
      faviconURI = await imageUrlToBase64(faviconUrl);
    } catch (error) {
      // ignore failed attempts to download image
    }
  }

  // if failed to fetch favicon (CORS is annoying!)
  if (!faviconURI) {
    faviconURI = 'images/extension_icon_128.png';
  }

  // Desktop notification
  const createdNotifId = await chromep.notifications.create('', {
    type: 'basic',
    title,
    message,
    iconUrl: faviconURI,
  });

  // chrome.windows.update(jumpToTab.windowId, {drawAttention: true});

  chrome.notifications.onClicked.addListener(function makeTabActive(
    notifId
  ) {
    if (notifId === createdNotifId) {
      chromep.tabs.update(jumpToTab.id, { active: true });
      chromep.windows.update(jumpToTab.windowId, {
        focused: true,
      });

      chromep.notifications.clear(createdNotifId);
      chrome.notifications.onClicked.removeListener(makeTabActive);
    }
  });
}

export function addMinutes(date: Date, minutes: number) {
  return new Date(date.getTime() + minutes * 60000);
}

export async function getActiveTab() {
  const tabs = await chromep.tabs.query({
    active: true,
    currentWindow: true,
  });
  return tabs[0];
}

export const compareTabs = (tab1: SnoozedTab, tab2: SnoozedTab) =>
  tab1.when === tab2.when
    ? tab1.sleepStart - tab2.sleepStart
    : tab1.when - tab2.when;

export const areTabsEqual = (tab1: SnoozedTab, tab2: SnoozedTab) =>
  tab1.url === tab2.url && tab1.when === tab2.when;

export function ordinalNum(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

/**
 * Returns how many snooze events occured consecutively, with no more
 * than 10s between them.
 */
export function countConsecutiveSnoozes(
  snoozedTabs: Array<SnoozedTab>,
  consecutiveSnoozeTimeout: number
): number {
  // Sort tabs by sleep start. Most recently snoozed first.
  // Use slice() to avoid mutating the original array
  const sortedTabs = [...snoozedTabs].sort((tabA, tabB) => tabB.sleepStart - tabA.sleepStart);

  for (let i = 0; i < sortedTabs.length; i++) {
    const previousTime =
      i === 0 ? Date.now() : sortedTabs[i - 1].sleepStart;
    const timeGap = previousTime - sortedTabs[i].sleepStart;

    if (timeGap > consecutiveSnoozeTimeout) {
      return i;
    }
  }

  return sortedTabs.length;
}

export function getRecentlySnoozedTab(
  snoozedTabs: Array<SnoozedTab>
): SnoozedTab {
  // Sort tabs by sleep start. Most recently snoozed first.
  // Use spread to avoid mutating the original array
  const sortedTabs = [...snoozedTabs].sort((tabA, tabB) => tabB.sleepStart - tabA.sleepStart);

  return sortedTabs[0];
}

export function getFirstTabToWakeup(
  snoozedTabs: Array<SnoozedTab>
): SnoozedTab {
  // Sort tabs by wakeup time. Earliest first.
  // Use spread to avoid mutating the original array
  const sortedTabs = [...snoozedTabs].sort((tabA, tabB) => tabA.when - tabB.when);

  return sortedTabs[0];
}

export async function imageUrlToBase64(url: string): Promise<string> {
  // if already base64 encoded, just return url.
  if (url.startsWith('data:')) {
    return url;
  }

  const response = await fetch(url);

  if (!response.body) {
    throw new Error('No body in response');
  }

  const base64 = await response.body
    .getReader()
    .read()
    .then(result =>
      btoa(String.fromCharCode.apply(null, result.value))
    );

  const type = response.headers.get('Content-Type');

  if (!type) {
    throw new Error('Failed to get content type');
  }

  const dataURI = 'data:' + type + ';base64,' + base64;

  return dataURI;
}

export const IS_BETA = process.env.REACT_APP_IS_BETA === 'true';
export const APP_VERSION = chrome.runtime.getManifest().version;
