// Tab Snooze Extension - Service Worker (Manifest V3)
// This file is the only background runtime in MV3.

/* global chrome */

import { calcNextOccurrenceForPeriod } from './period';
import {
  isSnoozeableUrl,
  isWakeableUrl,
  isSameSnoozeEntry,
} from './urlSafety';

export const STORAGE_KEY_SNOOZED_TABS = 'snoozedTabs';
export const STORAGE_KEY_SETTINGS = 'settings';

export const WAKEUP_TABS_ALARM_NAME = 'WAKEUP_TABS_ALARM';
const REPEAT_LAST_SNOOZE_TIMEOUT_MS = 10 * 60 * 1000;
const WAKEUP_COALESCE_WINDOW_MS = 5 * 1000;
const WAKEUP_RETRY_DELAY_MS = 60 * 1000;
const POST_UNLOCK_SETTLE_MS = 15 * 1000;

const BADGE_HIDDEN = 'hidden';
const BADGE_DUE_TODAY = 'due_today';
const BADGE_TOTAL_SNOOZED = 'total_snoozed';

const DEFAULT_SETTINGS = {
  badge: BADGE_HIDDEN,
  playNotificationSound: false,
  showNotifications: true,
};

let storageQueue = Promise.resolve();
let internalStorageWrites = 0;
let wakeupInProgress = false;
let offscreenCreatePromise = null;

function withStorageLock(task) {
  const next = storageQueue.then(task, task);
  storageQueue = next.catch(() => {});
  return next;
}

async function writeSnoozedTabsInternal(tabs) {
  internalStorageWrites += 1;
  try {
    await chrome.storage.local.set({
      [STORAGE_KEY_SNOOZED_TABS]: tabs,
    });
  } finally {
    setTimeout(() => {
      internalStorageWrites = Math.max(0, internalStorageWrites - 1);
    }, 0);
  }
}

export function sanitizeRawSnoozedTabs(rawSnoozedTabs, now = Date.now()) {
  let entries = [];
  let needsWrite = false;

  if (Array.isArray(rawSnoozedTabs)) {
    entries = rawSnoozedTabs.filter(Boolean);
    needsWrite = entries.length !== rawSnoozedTabs.length;
  } else if (typeof rawSnoozedTabs === 'object' && rawSnoozedTabs !== null) {
    entries = Object.values(rawSnoozedTabs)
      .filter(Boolean)
      .map(tab => ({
        ...tab,
        when: typeof tab.when === 'number' ? tab.when : tab.wakeUpTime,
      }));
    needsWrite = true;
  } else if (rawSnoozedTabs !== undefined) {
    needsWrite = true;
  }

  const beforeLength = entries.length;
  const mapped = entries.map(tab => {
    let tabNeedsWrite = false;

    const url = typeof tab.url === 'string' ? tab.url.trim() : '';
    if (url !== tab.url) {
      tabNeedsWrite = true;
    }

    let when = tab.when;
    if (typeof when !== 'number' && typeof tab.wakeUpTime === 'number') {
      when = tab.wakeUpTime;
      tabNeedsWrite = true;
    }
    if (!Number.isFinite(when)) {
      tabNeedsWrite = true;
    }

    const sleepStart =
      typeof tab.sleepStart === 'number' && Number.isFinite(tab.sleepStart)
        ? tab.sleepStart
        : now;
    if (sleepStart !== tab.sleepStart) {
      tabNeedsWrite = true;
    }

    const title =
      typeof tab.title === 'string' && tab.title.length > 0
        ? tab.title
        : url || 'Untitled';
    if (title !== tab.title) {
      tabNeedsWrite = true;
    }

    const favicon = typeof tab.favicon === 'string' ? tab.favicon : '';
    if (favicon !== tab.favicon) {
      tabNeedsWrite = true;
    }

    return {
      tab: {
        ...tab,
        title,
        url,
        favicon,
        sleepStart,
        when,
      },
      tabNeedsWrite,
    };
  });

  if (mapped.some(({ tabNeedsWrite }) => tabNeedsWrite)) {
    needsWrite = true;
  }

  const normalized = mapped
    .map(({ tab }) => tab)
    .filter(tab => isWakeableUrl(tab.url) && Number.isFinite(tab.when));

  if (normalized.length !== beforeLength) {
    needsWrite = true;
  }

  return { normalized, needsWrite };
}

async function readAndNormalizeSnoozedTabsUnlocked() {
  const { snoozedTabs } = await chrome.storage.local.get([
    STORAGE_KEY_SNOOZED_TABS,
  ]);
  const { normalized, needsWrite } = sanitizeRawSnoozedTabs(snoozedTabs);

  if (needsWrite) {
    await writeSnoozedTabsInternal(normalized);
  }

  return normalized;
}

export async function normalizeSnoozedTabsStorage() {
  return withStorageLock(() => readAndNormalizeSnoozedTabsUnlocked());
}

export async function initBackgroundState() {
  try {
    await normalizeSnoozedTabsStorage();
    await scheduleWakeupAlarm('auto');
    await updateBadge();
  } catch (error) {
    console.error('Failed to init background state:', error);
  }
}

export async function reconcileColdStartState() {
  try {
    const snoozedTabs = await normalizeSnoozedTabsStorage();
    if (snoozedTabs.length === 0) {
      return;
    }
    const existingAlarm = await chrome.alarms.get(WAKEUP_TABS_ALARM_NAME);
    const earliest = Math.min(...snoozedTabs.map(tab => tab.when));
    if (!existingAlarm || earliest <= Date.now()) {
      await scheduleWakeupAlarm('auto');
    }
  } catch (error) {
    console.warn('Cold-start alarm reconciliation failed:', error);
  }
}

export async function handleIdleStateChange(state) {
  if (state === 'locked') {
    await cancelWakeupAlarm();
    return;
  }

  if (state === 'active') {
    const snoozedTabs = await normalizeSnoozedTabsStorage();
    if (snoozedTabs.length > 0) {
      const earliest = Math.min(...snoozedTabs.map(tab => tab.when));
      if (earliest <= Date.now() + POST_UNLOCK_SETTLE_MS) {
        await chrome.alarms.clear(WAKEUP_TABS_ALARM_NAME);
        chrome.alarms.create(WAKEUP_TABS_ALARM_NAME, {
          when: Date.now() + POST_UNLOCK_SETTLE_MS,
        });
      } else {
        await scheduleWakeupAlarm('auto');
      }
    } else {
      await cancelWakeupAlarm();
    }
    await updateBadge();
  }
}

export async function handleRepeatLastSnooze() {
  try {
    const snoozedTabs = await normalizeSnoozedTabsStorage();
    const lastSnooze = getMostRecentlySnoozedTab(snoozedTabs);

    if (
      !lastSnooze ||
      Date.now() - lastSnooze.sleepStart > REPEAT_LAST_SNOOZE_TIMEOUT_MS
    ) {
      return;
    }

    let wakeupTime = lastSnooze.when;
    if (lastSnooze.period) {
      wakeupTime = calcNextOccurrenceForPeriod(lastSnooze.period).getTime();
    }

    if (!Number.isFinite(wakeupTime) || wakeupTime <= Date.now()) {
      return;
    }

    const [activeTab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });
    if (!activeTab) {
      return;
    }

    await snoozeTab(activeTab, {
      wakeupTime,
      period: lastSnooze.period,
      type: lastSnooze.type,
      closeTab: true,
    });
  } catch (error) {
    console.error('Error repeating last snooze:', error);
  }
}

export async function snoozeTab(tab, config) {
  try {
    const { wakeupTime, period, type, closeTab = true } = config || {};

    if (!tab || !tab.url || !isSnoozeableUrl(tab.url)) {
      return false;
    }

    if (!Number.isFinite(wakeupTime)) {
      throw new Error('Invalid wakeup time');
    }

    await withStorageLock(async () => {
      const snoozedTabs = await readAndNormalizeSnoozedTabsUnlocked();
      snoozedTabs.push({
        url: tab.url.trim(),
        title: tab.title || tab.url.trim(),
        favicon: tab.favIconUrl || '',
        type: type || 'manual',
        sleepStart: Date.now(),
        when: wakeupTime,
        period,
      });
      await writeSnoozedTabsInternal(snoozedTabs);
    });

    await scheduleWakeupAlarm('auto');
    await updateBadge();

    if (closeTab && typeof tab.id === 'number') {
      try {
        await chrome.tabs.remove(tab.id);
      } catch (removeError) {
        console.warn('Tab may have been closed manually:', removeError);
      }
    }

    return true;
  } catch (error) {
    console.error('Error snoozing tab:', error);
    throw error;
  }
}

async function openWakingTabsResilient(tabsToOpen) {
  const openedEntries = [];
  const failedEntries = [];
  const createdTabs = [];

  if (tabsToOpen.length === 0) {
    return { openedEntries, failedEntries, createdTabs };
  }

  let targetWindowId = null;
  if (chrome.windows && typeof chrome.windows.getAll === 'function') {
    try {
      const normalWindows = await chrome.windows.getAll({
        windowTypes: ['normal'],
      });
      if (Array.isArray(normalWindows) && normalWindows.length > 0) {
        const focusedWin = normalWindows.find(w => w.focused) || normalWindows[0];
        targetWindowId = focusedWin.id;
      }
    } catch (winErr) {
      // Fall back to default tabs.create behavior
    }
  }

  for (let i = 0; i < tabsToOpen.length; i += 1) {
    const entry = tabsToOpen[i];
    if (!isWakeableUrl(entry.url)) {
      continue;
    }

    try {
      if (
        targetWindowId == null &&
        chrome.windows &&
        typeof chrome.windows.create === 'function' &&
        createdTabs.length === 0
      ) {
        const win = await chrome.windows.create({
          url: entry.url,
          focused: false,
          type: 'normal',
        });
        targetWindowId = win && typeof win.id === 'number' ? win.id : null;
        const firstTab =
          win && Array.isArray(win.tabs) && win.tabs[0]
            ? win.tabs[0]
            : { id: undefined, windowId: targetWindowId, url: entry.url };
        createdTabs.push(firstTab);
        openedEntries.push(entry);
        continue;
      }

      const createProps = {
        url: entry.url,
        active: false,
      };
      if (typeof targetWindowId === 'number') {
        createProps.windowId = targetWindowId;
      }

      const created = await chrome.tabs.create(createProps);
      if (targetWindowId == null && created && typeof created.windowId === 'number') {
        targetWindowId = created.windowId;
      }
      createdTabs.push(created);
      openedEntries.push(entry);
    } catch (error) {
      console.error('Failed to create waking tab, queuing retry:', error);
      failedEntries.push(entry);
    }
  }

  return { openedEntries, failedEntries, createdTabs };
}

export async function wakeupReadyTabs() {
  if (wakeupInProgress) {
    return;
  }

  wakeupInProgress = true;
  try {
    const now = Date.now();
    const cutoff = now + WAKEUP_COALESCE_WINDOW_MS;

    const { readyTabs, settings } = await withStorageLock(async () => {
      const currentTabs = await readAndNormalizeSnoozedTabsUnlocked();
      const currentSettings = await getSettings();
      const due = currentTabs.filter(tab => tab && tab.when <= cutoff);
      return { readyTabs: due, settings: currentSettings };
    });

    if (readyTabs.length === 0) {
      return;
    }

    const { openedEntries, failedEntries, createdTabs } =
      await openWakingTabsResilient(readyTabs);

    await withStorageLock(async () => {
      const latestTabs = await readAndNormalizeSnoozedTabsUnlocked();
      const remaining = latestTabs.filter(
        tab => !readyTabs.some(ready => isSameSnoozeEntry(ready, tab))
      );

      for (const tab of openedEntries) {
        if (!tab.period) {
          continue;
        }
        try {
          const nextWakeupTime = calcNextOccurrenceForPeriod(tab.period).getTime();
          remaining.push({
            ...tab,
            when: nextWakeupTime,
          });
        } catch (error) {
          console.error('Failed to reschedule periodic tab:', error);
        }
      }

      const retryWhen = Date.now() + WAKEUP_RETRY_DELAY_MS;
      for (const failedTab of failedEntries) {
        remaining.push({
          ...failedTab,
          when: Math.max(failedTab.when, retryWhen),
        });
      }

      await writeSnoozedTabsInternal(remaining);
    });

    await updateBadge();

    if (openedEntries.length > 0 && settings.showNotifications) {
      const firstTabId = createdTabs[0]?.id;
      const notificationId =
        typeof firstTabId === 'number'
          ? `wakeup_${firstTabId}_${Date.now()}`
          : `wakeup_${Date.now()}`;

      await chrome.notifications.create(notificationId, {
        type: 'basic',
        iconUrl: 'images/extension_icon_128.png',
        title:
          'Tab Snooze woke up ' +
          (openedEntries.length > 1 ? `${openedEntries.length} tabs` : 'a tab'),
        message: buildWakeupMessage(openedEntries),
      });

      if (settings.playNotificationSound) {
        playWakeupSound().catch(err =>
          console.warn('Failed to play wakeup sound:', err)
        );
      }
    }
  } catch (error) {
    console.error('Error waking up tabs:', error);
  } finally {
    wakeupInProgress = false;
  }
}

export async function scheduleWakeupAlarm(when) {
  const snoozedTabs = await normalizeSnoozedTabsStorage();
  if (snoozedTabs.length === 0) {
    await cancelWakeupAlarm();
    return;
  }

  let alarmTime;
  if (when === '1min') {
    alarmTime = Date.now() + WAKEUP_RETRY_DELAY_MS;
  } else {
    const earliest = Math.min(...snoozedTabs.map(tab => tab.when));
    alarmTime = Math.max(earliest, Date.now() + 500);
  }

  await cancelWakeupAlarm();
  chrome.alarms.create(WAKEUP_TABS_ALARM_NAME, {
    when: alarmTime,
  });
}

export async function cancelWakeupAlarm() {
  await chrome.alarms.clear(WAKEUP_TABS_ALARM_NAME);
}

async function focusTab(tabId) {
  try {
    const tab = await chrome.tabs.get(tabId);
    if (tab?.windowId != null) {
      await chrome.windows.update(tab.windowId, { focused: true });
    }
    await chrome.tabs.update(tabId, { active: true });
  } catch (error) {
    console.warn('Failed to focus tab:', error);
  }
}

function getMostRecentlySnoozedTab(snoozedTabs) {
  if (!Array.isArray(snoozedTabs) || snoozedTabs.length === 0) {
    return null;
  }
  return [...snoozedTabs].sort(
    (tabA, tabB) => tabB.sleepStart - tabA.sleepStart
  )[0];
}

function buildWakeupMessage(tabs) {
  const MAX_LINES = 10;
  const lines = tabs
    .slice(0, MAX_LINES)
    .map(tab => tab.title || tab.url || 'Untitled');
  if (tabs.length > MAX_LINES) {
    lines.push(`+${tabs.length - MAX_LINES} more`);
  }
  return lines.join('\n');
}

async function getSettings() {
  const result = await chrome.storage.local.get([STORAGE_KEY_SETTINGS]);
  return {
    ...DEFAULT_SETTINGS,
    ...(result[STORAGE_KEY_SETTINGS] || {}),
  };
}

export async function updateBadge() {
  const [settings, snoozedTabs] = await Promise.all([
    getSettings(),
    normalizeSnoozedTabsStorage(),
  ]);

  let text = '';
  if (settings.badge === BADGE_TOTAL_SNOOZED) {
    text = String(snoozedTabs.length);
  } else if (settings.badge === BADGE_DUE_TODAY) {
    const endOfToday = new Date();
    endOfToday.setHours(23, 59, 59, 999);
    const count = snoozedTabs.filter(tab => tab.when <= endOfToday.getTime())
      .length;
    text = String(count);
  }

  if (text === '0') {
    text = '';
  }

  await chrome.action.setBadgeBackgroundColor({ color: '#4DCAF2' });
  await chrome.action.setBadgeText({ text });
}

async function ensureOffscreenDocument() {
  if (await chrome.offscreen.hasDocument()) {
    return;
  }

  if (!offscreenCreatePromise) {
    offscreenCreatePromise = chrome.offscreen
      .createDocument({
        url: 'offscreen.html',
        reasons: ['AUDIO_PLAYBACK'],
        justification: 'Play Tab Snooze notification sounds.',
      })
      .catch(err => {
        if (!String(err && err.message ? err.message : err).includes('single offscreen')) {
          throw err;
        }
      })
      .finally(() => {
        offscreenCreatePromise = null;
      });
  }

  await offscreenCreatePromise;
}

export async function playWakeupSound() {
  if (!chrome.offscreen) {
    return;
  }

  await ensureOffscreenDocument();

  await chrome.runtime.sendMessage({
    target: 'offscreen',
    action: 'playSound',
    sound: 'sounds/wakeup_notification.mp3',
  });
}

export function registerBackgroundListeners() {
  if (typeof chrome === 'undefined' || !chrome.runtime) {
    return;
  }

  chrome.runtime.onInstalled.addListener(async details => {
    console.log('Tab Snooze installed/updated:', details.reason);
    await initBackgroundState();
  });

  chrome.runtime.onStartup.addListener(async () => {
    await initBackgroundState();
  });

  chrome.commands.onCommand.addListener(async command => {
    switch (command) {
      case '_execute_action':
        break;
      case 'new_todo_page':
        await chrome.tabs.create({
          url: chrome.runtime.getURL('index.html#todo'),
        });
        break;
      case 'open_snoozed_list':
        await chrome.tabs.create({
          url: chrome.runtime.getURL('index.html#options/sleeping-tabs'),
        });
        break;
      case 'repeat_last_snooze':
        await handleRepeatLastSnooze();
        break;
      default:
        console.log('Unknown command:', command);
    }
  });

  chrome.action.onClicked.addListener(async tab => {
    console.log('Action clicked for tab:', tab && tab.title);
  });

  chrome.alarms.onAlarm.addListener(async alarm => {
    if (alarm && alarm.name === WAKEUP_TABS_ALARM_NAME) {
      await wakeupReadyTabs();
      await scheduleWakeupAlarm('auto');
    }
  });

  chrome.storage.onChanged.addListener((changes, namespace) => {
    if (namespace !== 'local') {
      return;
    }

    const snoozedTabsChanged = Boolean(changes[STORAGE_KEY_SNOOZED_TABS]);
    const settingsChanged = Boolean(changes[STORAGE_KEY_SETTINGS]);

    if (snoozedTabsChanged && internalStorageWrites === 0) {
      normalizeSnoozedTabsStorage()
        .then(() => scheduleWakeupAlarm('auto'))
        .catch(err => console.error('Failed to sync alarms:', err));
    }

    if ((snoozedTabsChanged && internalStorageWrites === 0) || settingsChanged) {
      updateBadge().catch(err =>
        console.error('Failed to update badge:', err)
      );
    }
  });

  chrome.idle.onStateChanged.addListener(state => {
    handleIdleStateChange(state).catch(err =>
      console.error('Failed to handle idle state change:', err)
    );
  });

  chrome.notifications.onClicked.addListener(async notificationId => {
    if (!notificationId || !notificationId.startsWith('wakeup_')) {
      return;
    }

    await chrome.notifications.clear(notificationId);

    const parts = notificationId.split('_');
    if (parts.length >= 3) {
      const tabId = parseInt(parts[1], 10);
      if (Number.isFinite(tabId)) {
        await focusTab(tabId);
        return;
      }
    }

    await chrome.tabs.create({
      url: chrome.runtime.getURL('index.html#options/sleeping-tabs'),
    });
  });

  reconcileColdStartState();
}

if (typeof process === 'undefined' || process.env.NODE_ENV !== 'test') {
  registerBackgroundListeners();
  console.log('Tab Snooze service worker loaded');
}
