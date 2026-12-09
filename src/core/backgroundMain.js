// Tab Snooze Extension - Service Worker (Manifest V3)
// This file is the only background runtime in MV3.

// Adding chrome manually to global scope, for ESLint
/* global chrome */

import { calcNextOccurrenceForPeriod } from './period';
import { beginWaking, finishWaking, isWaking, markCreated } from './wakingTabs';

const STORAGE_KEY_SNOOZED_TABS = 'snoozedTabs';
const STORAGE_KEY_SETTINGS = 'settings';

const WAKEUP_TABS_ALARM_NAME = 'WAKEUP_TABS_ALARM';
const REPEAT_LAST_SNOOZE_TIMEOUT_MS = 10 * 60 * 1000;
const WAKEUP_THRESHOLD_MS = 60 * 1000;

const BADGE_HIDDEN = 'hidden';
const BADGE_DUE_TODAY = 'due_today';
const BADGE_TOTAL_SNOOZED = 'total_snoozed';

const DEFAULT_SETTINGS = {
  badge: BADGE_HIDDEN,
  playNotificationSound: false,
  showNotifications: true,
};

let wakeupThresholdUntil = 0;
let wakeupInProgress = false;

chrome.runtime.onInstalled.addListener(async (details) => {
  console.log('Tab Snooze installed/updated:', details.reason);
  await initBackgroundState();
});

chrome.runtime.onStartup.addListener(async () => {
  await initBackgroundState();
});

async function initBackgroundState() {
  try {
    // Clear any stale alarms from older MV3 implementations.
    await chrome.alarms.clearAll();

    await normalizeSnoozedTabsStorage();
    await scheduleWakeupAlarm('auto');
    await updateBadge();
  } catch (error) {
    console.error('Failed to init background state:', error);
  }
}

async function normalizeSnoozedTabsStorage() {
  const { snoozedTabs } = await chrome.storage.local.get([
    STORAGE_KEY_SNOOZED_TABS,
  ]);

  // Handle both V2 object format and V3 array format.
  let normalized = [];
  let needsWrite = false;

  if (Array.isArray(snoozedTabs)) {
    normalized = snoozedTabs.filter(Boolean);
    needsWrite = normalized.length !== snoozedTabs.length;
  } else if (typeof snoozedTabs === 'object' && snoozedTabs !== null) {
    normalized = Object.values(snoozedTabs)
      .filter(Boolean)
      .map(tab => ({
        ...tab,
        when: tab.when || tab.wakeUpTime,
      }));
    needsWrite = true;
  }

  // Ensure minimum schema, drop invalid entries.
  const now = Date.now();
  const beforeLength = normalized.length;
  const mapped = normalized.map(tab => {
    let tabNeedsWrite = false;

    const url = tab.url || '';
    if (url !== tab.url) {
      tabNeedsWrite = true;
    }

    let when = tab.when;
    if (typeof when !== 'number' && typeof tab.wakeUpTime === 'number') {
      when = tab.wakeUpTime;
      tabNeedsWrite = true;
    }

    if (typeof when !== 'number') {
      tabNeedsWrite = true;
    }

    const sleepStart =
      typeof tab.sleepStart === 'number' ? tab.sleepStart : now;
    if (sleepStart !== tab.sleepStart) {
      tabNeedsWrite = true;
    }

    const title = tab.title || url || 'Untitled';
    if (title !== tab.title) {
      tabNeedsWrite = true;
    }

    const favicon = tab.favicon || '';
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

  needsWrite ||= mapped.some(({ tabNeedsWrite }) => tabNeedsWrite);
  normalized = mapped
    .map(({ tab }) => tab)
    .filter(tab => tab.url && Number.isFinite(tab.when));

  if (normalized.length !== beforeLength) {
    needsWrite = true;
  }

  if (needsWrite) {
    await chrome.storage.local.set({
      [STORAGE_KEY_SNOOZED_TABS]: normalized,
    });
  }

  return normalized;
}

// Command listeners for keyboard shortcuts
chrome.commands.onCommand.addListener(async (command) => {
  switch (command) {
    case '_execute_action':
      // This is handled by the popup automatically
      break;
    case 'new_todo_page':
      await chrome.tabs.create({ url: chrome.runtime.getURL('index.html#todo') });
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

// Action click handler (for browser action clicks when popup is not open)
chrome.action.onClicked.addListener(async (tab) => {
  // This will typically open the popup, but we can handle cases where popup fails
  console.log('Action clicked for tab:', tab.title);
});

// Alarm listeners for snoozed tabs
chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === WAKEUP_TABS_ALARM_NAME) {
    await wakeupReadyTabs();
    await scheduleWakeupAlarm('auto');
  }
});

// Storage change listener
chrome.storage.onChanged.addListener((changes, namespace) => {
  if (namespace !== 'local') {
    return;
  }

  // Storage changes should keep badge and alarm in sync.
  const snoozedTabsChanged = Boolean(changes[STORAGE_KEY_SNOOZED_TABS]);
  const settingsChanged = Boolean(changes[STORAGE_KEY_SETTINGS]);

  if (snoozedTabsChanged) {
    normalizeSnoozedTabsStorage()
      .then(() => scheduleWakeupAlarm('auto'))
      .catch(err => console.error('Failed to sync alarms:', err));
  }

  if (snoozedTabsChanged || settingsChanged) {
    updateBadge().catch(err =>
      console.error('Failed to update badge:', err)
    );
  }
});

// Idle state listener
chrome.idle.onStateChanged.addListener((state) => {
  // After waking from sleep, alarms may not fire reliably. Reschedule shortly.
  if (state === 'active') {
    scheduleWakeupAlarm('1min').catch(err =>
      console.error('Failed to schedule wakeup after idle:', err)
    );
  } else {
    cancelWakeupAlarm().catch(err =>
      console.error('Failed to cancel wakeup alarm:', err)
    );
  }
});

// Notification click handler
chrome.notifications.onClicked.addListener(async (notificationId) => {
  if (!notificationId || !notificationId.startsWith('wakeup_')) {
    return;
  }

  await chrome.notifications.clear(notificationId);

  // Notification id format: wakeup_<tabId>_<ts>
  const parts = notificationId.split('_');
  if (parts.length >= 3) {
    const tabId = parseInt(parts[1], 10);
    if (Number.isFinite(tabId)) {
      await focusTab(tabId);
      return;
    }
  }

  // Fallback: open sleeping tabs page.
  await chrome.tabs.create({
    url: chrome.runtime.getURL('index.html#options/sleeping-tabs'),
  });
});

async function handleRepeatLastSnooze() {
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

async function snoozeTab(tab, config) {
  try {
    const { wakeupTime, period, type, closeTab = true } = config || {};

    if (!tab || !tab.url) {
      return;
    }

    // Cannot snooze internal/system tabs.
    if (
      tab.url.startsWith('chrome://') ||
      tab.url.startsWith('about:') ||
      tab.url.startsWith('chrome-extension://')
    ) {
      return;
    }

    if (!Number.isFinite(wakeupTime)) {
      throw new Error('Invalid wakeup time');
    }

    const snoozedTabs = await normalizeSnoozedTabsStorage();

    snoozedTabs.push({
      url: tab.url,
      title: tab.title || tab.url,
      favicon: tab.favIconUrl || '',
      type: type || 'manual',
      sleepStart: Date.now(),
      when: wakeupTime,
      period,
    });

    await chrome.storage.local.set({
      [STORAGE_KEY_SNOOZED_TABS]: snoozedTabs,
    });

    await scheduleWakeupAlarm('auto');
    await updateBadge();

    if (closeTab) {
      try {
        await chrome.tabs.remove(tab.id);
      } catch (removeError) {
        console.warn('Tab may have been closed manually:', removeError);
      }
    }
  } catch (error) {
    console.error('Error snoozing tab:', error);
    throw error; // Re-throw for caller to handle
  }
}

async function wakeupReadyTabs() {
  if (wakeupInProgress) {
    return;
  }

  wakeupInProgress = true;
  try {
    const now = Date.now();
    if (now <= wakeupThresholdUntil) {
      return;
    }

    wakeupThresholdUntil = now + WAKEUP_THRESHOLD_MS;

    let snoozedTabs = await normalizeSnoozedTabsStorage();
    const settings = await getSettings();

    const readyTabs = snoozedTabs.filter(
      tab => tab && tab.when <= wakeupThresholdUntil
    );

    // Mark waking tabs in storage (not remove them), to avoid double wakeups
    // without losing a tab whose create fails or whose worker is killed.
    // A mark older than WAKEUP_THRESHOLD_MS is from a killed worker and is
    // woken again here (see wakingTabs.js).
    // A stale mark with no recorded tab id: the worker may have died between
    // the create and its record, so a tab already open at that url counts.
    let openUrls = new Set();
    if (
      readyTabs.some(
        tab =>
          typeof tab.wakingSince === 'number' &&
          tab.wakingTabId == null &&
          !isWaking(tab, now, WAKEUP_THRESHOLD_MS)
      )
    ) {
      try {
        const open = await chrome.tabs.query({});
        openUrls = new Set(open.flatMap(tab => [tab.url, tab.pendingUrl]));
      } catch (error) {
        console.error('Could not list open tabs; waking stale tabs again:', error);
      }
    }

    const { tabs: markedTabs, waking, delivered } = beginWaking(
      snoozedTabs,
      readyTabs,
      now,
      WAKEUP_THRESHOLD_MS,
      calcNextOccurrenceForPeriod,
      tab => openUrls.has(tab.url)
    );

    if (waking.length === 0 && delivered.length === 0) {
      return;
    }

    await chrome.storage.local.set({
      [STORAGE_KEY_SNOOZED_TABS]: markedTabs,
    });

    const createdTabs = [];
    const created = [];
    for (const tab of waking) {
      try {
        const createdTab = await chrome.tabs.create({
          url: tab.url,
          active: false,
        });
        createdTabs.push(createdTab);
        created.push(true);
        // One write, so a worker killed before finishWaking does not open it twice.
        try {
          await chrome.storage.local.set({
            [STORAGE_KEY_SNOOZED_TABS]: markCreated(
              await normalizeSnoozedTabsStorage(),
              tab,
              createdTab?.id
            ),
          });
        } catch (error) {
          console.error('Failed to record the woken tab:', error);
        }
      } catch (error) {
        console.error('Failed to create tab, will retry:', error);
        created.push(false);
      }
    }

    // Re-read: the options page may have changed storage meanwhile.
    snoozedTabs = await normalizeSnoozedTabsStorage();
    await chrome.storage.local.set({
      [STORAGE_KEY_SNOOZED_TABS]: finishWaking(snoozedTabs, waking, created),
    });

    await updateBadge();

    const wokenTabs = waking.filter((tab, index) => created[index]);
    if (wokenTabs.length === 0) {
      return;
    }

    if (settings.showNotifications) {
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
          (wokenTabs.length > 1 ? `${wokenTabs.length} tabs` : 'a tab'),
        message: buildWakeupMessage(wokenTabs),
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

async function scheduleWakeupAlarm(when) {
  await cancelWakeupAlarm();

  if (when === '1min') {
    chrome.alarms.create(WAKEUP_TABS_ALARM_NAME, {
      when: Date.now() + WAKEUP_THRESHOLD_MS,
    });
    return;
  }

  const snoozedTabs = await normalizeSnoozedTabsStorage();
  if (snoozedTabs.length === 0) {
    return;
  }

  const alarmTime = Math.min(...snoozedTabs.map(tab => tab.when));
  chrome.alarms.create(WAKEUP_TABS_ALARM_NAME, {
    when: alarmTime,
  });
}

async function cancelWakeupAlarm() {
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

async function updateBadge() {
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
  } else {
    text = '';
  }

  if (text === '0') {
    text = '';
  }

  await chrome.action.setBadgeBackgroundColor({ color: '#4DCAF2' });
  await chrome.action.setBadgeText({ text });
}

async function playWakeupSound() {
  if (!chrome.offscreen) {
    return;
  }

  const hasDoc = await chrome.offscreen.hasDocument();
  if (!hasDoc) {
    await chrome.offscreen.createDocument({
      url: 'offscreen.html',
      reasons: ['AUDIO_PLAYBACK'],
      justification: 'Play Tab Snooze notification sounds.',
    });
  }

  await chrome.runtime.sendMessage({
    target: 'offscreen',
    action: 'playSound',
    sound: 'sounds/wakeup_notification.mp3',
  });
}

console.log('Tab Snooze service worker loaded');
