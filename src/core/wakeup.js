// @flow
import { getSnoozedTabs, updateSnoozedTabs } from './storage';
import chromep from 'chrome-promise';
import {
  createTabs,
  notifyUserAboutNewTabs,
  addMinutes,
  areTabsEqual,
  getFirstTabToWakeup,
} from './utils';
import { getSettings } from './settings';
import { playAudio, SOUND_NOTIFICATION } from './audio';
import { resnoozePeriodicTab } from './snooze';

/* global chrome */

const WAKEUP_TABS_ALARM_NAME = 'WAKEUP_TABS_ALARM';

let wakeupThreshold = new Date(0);

export async function deleteSnoozedTabs(
  tabsToDelete: Array<SnoozedTab>
): Promise<void> {
  await updateSnoozedTabs(snoozedTabs => {
    const shouldDeleteTab = tab =>
      tabsToDelete.find(tabToDelete =>
        areTabsEqual(tabToDelete, tab)
      ) != null;

    return snoozedTabs.filter(tab => !shouldDeleteTab(tab));
  });

  await scheduleWakeupAlarm('auto');
}

export async function wakeupTabs(
  tabsToWakeUp: Array<SnoozedTab>,
  makeActive: boolean
): Promise<Array<ChromeTab>> {
  console.log(`Waking up ${tabsToWakeUp.length} tabs`);

  const createdTabs = await createTabs(tabsToWakeUp, makeActive);
  if (createdTabs.length === 0 && tabsToWakeUp.length > 0) {
    return [];
  }

  await deleteSnoozedTabs(tabsToWakeUp);

  const periodicTabs = tabsToWakeUp.filter(tab => tab.period);
  for (const tab of periodicTabs) {
    await resnoozePeriodicTab(tab);
  }

  await scheduleWakeupAlarm('auto');

  return createdTabs;
}

export async function wakeupReadyTabs() {
  const settings = await getSettings();
  const snoozedTabs = await getSnoozedTabs();
  const now = new Date();

  if (now <= wakeupThreshold) {
    return;
  }

  const candidateCutoff = addMinutes(now, 1);
  const readySleepingTabs = snoozedTabs.filter(
    snoozedTab => new Date(snoozedTab.when) <= candidateCutoff
  );

  if (readySleepingTabs.length === 0) {
    return;
  }

  wakeupThreshold = candidateCutoff;
  const createdTabs = await wakeupTabs(readySleepingTabs, false);

  if (createdTabs.length > 0) {
    if (settings.showNotifications) {
      notifyUserAboutNewTabs(readySleepingTabs, createdTabs[0]);
    }

    if (settings.playNotificationSound) {
      playAudio(SOUND_NOTIFICATION);
    }
  }
}

export async function scheduleWakeupAlarm(when: 'auto' | '1min') {
  const snoozedTabs = await getSnoozedTabs();

  if (snoozedTabs.length === 0) {
    await cancelWakeupAlarm();
    return;
  }

  let alarmTime = 0;
  if (when === 'auto') {
    const nextTabToWakeup = getFirstTabToWakeup(snoozedTabs);
    alarmTime = Math.max(nextTabToWakeup.when, Date.now() + 500);
  } else {
    alarmTime = Date.now() + 1000 * 60;
  }

  await cancelWakeupAlarm();
  chrome.alarms.create(WAKEUP_TABS_ALARM_NAME, {
    when: alarmTime,
  });
}

export function cancelWakeupAlarm(): Promise<void> {
  return chromep.alarms.clear(WAKEUP_TABS_ALARM_NAME);
}

export function registerEventListeners() {
  chrome.alarms.onAlarm.addListener(async function(alarm) {
    if (alarm.name === WAKEUP_TABS_ALARM_NAME) {
      await wakeupReadyTabs();
      await scheduleWakeupAlarm('auto');
    }
  });

  chrome.idle.onStateChanged.addListener(newState => {
    if (newState === 'active') {
      scheduleWakeupAlarm('auto');
    } else if (newState === 'locked') {
      cancelWakeupAlarm();
    }
  });
}
