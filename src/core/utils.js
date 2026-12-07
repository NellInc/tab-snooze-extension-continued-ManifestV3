// @flow
import chromep from 'chrome-promise';
import { APP_BASE_PATH, BACKGROUND_PATH } from '../paths';
import { isWakeableUrl, isSameSnoozeEntry } from './urlSafety';
export { calcNextOccurrenceForPeriod } from './period';

/* global chrome */

export function isBackgroundScript() {
  if (typeof window === 'undefined' || !window.location) {
    return false;
  }
  const hashPath = window.location.hash.substring(1);
  return hashPath === BACKGROUND_PATH;
}

export function isMacOS() {
  if (typeof navigator === 'undefined' || !navigator.platform) {
    return false;
  }
  return navigator.platform.toUpperCase().indexOf('MAC') >= 0;
}

export async function createTabs(
  tabInfos: Array<SnoozedTab>,
  makeActive: boolean
): Promise<Array<ChromeTab>> {
  const createdTabs: Array<ChromeTab> = [];
  for (let i = 0; i < tabInfos.length; i++) {
    const tabInfo = tabInfos[i];
    if (!tabInfo || !isWakeableUrl(tabInfo.url)) {
      continue;
    }
    try {
      const created = await chromep.tabs.create({
        url: tabInfo.url,
        active: makeActive && i === 0,
      });
      if (created) {
        createdTabs.push(created);
      }
    } catch (err) {
      console.error('Failed to open tab:', err);
    }
  }
  return createdTabs;
}

export async function createCenteredWindow(
  path: string,
  width: number,
  height: number
) {
  const screenW =
    typeof window !== 'undefined' && window.screen ? window.screen.width : 1280;
  const screenH =
    typeof window !== 'undefined' && window.screen ? window.screen.height : 800;

  const newWindow = await chromep.windows.create({
    type: 'popup',
    state: 'normal',
    url: APP_BASE_PATH + path,
    left: Math.round((screenW - width) / 2),
    top: Math.round((screenH - height) / 3),
    width,
    height,
    focused: true,
  });

  if (newWindow && typeof newWindow.id === 'number') {
    chromep.windows.update(newWindow.id, { focused: true });
  }
}

export async function createTab(path: string) {
  if (!path.startsWith('http')) {
    path = APP_BASE_PATH + path;
  }

  const newTab = await chromep.tabs.create({
    url: path,
    active: true,
  });

  if (newTab && typeof newTab.windowId === 'number') {
    chromep.windows.update(newTab.windowId, { focused: true });
  }
}

export async function notifyUserAboutNewTabs(
  tabs: Array<SnoozedTab>,
  jumpToTab: ?ChromeTab
) {
  if (!tabs || tabs.length === 0) {
    return;
  }

  const message = tabs.map(tab => tab.title).join('\n');
  const title =
    'Tab Snooze woke up ' +
    (tabs.length > 1 ? `${tabs.length} tabs` : 'a tab');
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

  if (!faviconURI) {
    faviconURI = 'images/extension_icon_128.png';
  }

  const createdNotifId = await chromep.notifications.create('', {
    type: 'basic',
    title,
    message,
    iconUrl: faviconURI,
  });

  chrome.notifications.onClicked.addListener(function makeTabActive(
    notifId
  ) {
    if (notifId === createdNotifId) {
      if (jumpToTab && typeof jumpToTab.id === 'number') {
        chromep.tabs.update(jumpToTab.id, { active: true });
        if (typeof jumpToTab.windowId === 'number') {
          chromep.windows.update(jumpToTab.windowId, {
            focused: true,
          });
        }
      }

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
  isSameSnoozeEntry(tab1, tab2);

export function ordinalNum(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

export function countConsecutiveSnoozes(
  snoozedTabs: Array<SnoozedTab>,
  consecutiveSnoozeTimeout: number
): number {
  const sortedTabs = [...snoozedTabs].sort(
    (tabA, tabB) => tabB.sleepStart - tabA.sleepStart
  );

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
  const sortedTabs = [...snoozedTabs].sort(
    (tabA, tabB) => tabB.sleepStart - tabA.sleepStart
  );

  return sortedTabs[0];
}

export function getFirstTabToWakeup(
  snoozedTabs: Array<SnoozedTab>
): SnoozedTab {
  const sortedTabs = [...snoozedTabs].sort(
    (tabA, tabB) => tabA.when - tabB.when
  );

  return sortedTabs[0];
}

export async function imageUrlToBase64(url: string): Promise<string> {
  if (url.startsWith('data:')) {
    return url;
  }

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Image fetch failed with status ${response.status}`);
  }

  const type = response.headers.get('Content-Type');
  if (!type) {
    throw new Error('Failed to get content type');
  }

  const arrayBuf = await response.arrayBuffer();
  const bytes = new Uint8Array(arrayBuf);
  const CHUNK_SIZE = 0x8000;
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += CHUNK_SIZE) {
    const slice = bytes.subarray(offset, offset + CHUNK_SIZE);
    binary += String.fromCharCode.apply(null, Array.from(slice));
  }

  return `data:${type};base64,${btoa(binary)}`;
}

export const IS_BETA = process.env.REACT_APP_IS_BETA === 'true';
export const APP_VERSION =
  typeof chrome !== 'undefined' &&
  chrome &&
  chrome.runtime &&
  typeof chrome.runtime.getManifest === 'function'
    ? chrome.runtime.getManifest().version
    : '0.0.0';
