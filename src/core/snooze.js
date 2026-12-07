// @flow
import { getSnoozedTabs, updateSnoozedTabs } from './storage';
import {
  getActiveTab,
  calcNextOccurrenceForPeriod,
  getRecentlySnoozedTab,
  createCenteredWindow,
} from './utils';
import { isSnoozeableUrl } from './urlSafety';
import { trackTabSnooze, track, EVENTS } from './analytics';
import { getSettings, saveSettings } from './settings';
import { scheduleWakeupAlarm } from './wakeup';
import chromep from 'chrome-promise';
import { FIRST_SNOOZE_PATH, RATE_TS_PATH } from '../paths';
import { incrementWeeklyUsage } from './license';

export async function snoozeTab(
  tab: ChromeTab,
  config: SnoozeConfig
): Promise<boolean> {
  if (!tab || !tab.url || !isSnoozeableUrl(tab.url)) {
    return false;
  }

  let { wakeupTime, period, type, closeTab = true } = config;

  if (period) {
    const nextOccurrenceDate = calcNextOccurrenceForPeriod(period);
    wakeupTime = nextOccurrenceDate.getTime();
  }

  if (!wakeupTime || !Number.isFinite(wakeupTime)) {
    throw new Error('No wakeup date and no period given');
  }

  console.log(
    'Snoozing tab until ' + new Date(wakeupTime).toString()
  );

  const snoozedTab: SnoozedTab = {
    url: tab.url.trim(),
    title: tab.title || tab.url.trim(),
    favicon: tab.favIconUrl || '',
    type,
    sleepStart: Date.now(),
    period,
    when: wakeupTime,
  };

  await updateSnoozedTabs(current => [...current, snoozedTab]);

  await scheduleWakeupAlarm('auto');

  trackTabSnooze(snoozedTab);

  let { totalSnoozeCount } = await getSettings();
  totalSnoozeCount++;

  await saveSettings({
    totalSnoozeCount,
  });

  await incrementWeeklyUsage();

  if (totalSnoozeCount === 1) {
    createCenteredWindow(FIRST_SNOOZE_PATH, 830, 485);
  }

  if (totalSnoozeCount === 10) {
    createCenteredWindow(RATE_TS_PATH, 500, 540);
  }

  if (closeTab && typeof tab.id === 'number') {
    await chromep.tabs.remove(tab.id);
  }

  return true;
}

export async function snoozeActiveTab(config: SnoozeConfig): Promise<boolean> {
  const activeTab = await getActiveTab();
  if (!activeTab) {
    return false;
  }
  return snoozeTab(activeTab, config);
}

export async function repeatLastSnooze() {
  const snoozedTabs = await getSnoozedTabs();
  const lastSnooze = getRecentlySnoozedTab(snoozedTabs);

  if (
    !lastSnooze ||
    Date.now() - lastSnooze.sleepStart > 1000 * 60 * 10
  ) {
    return false;
  }

  if (!lastSnooze.period && lastSnooze.when <= Date.now()) {
    return false;
  }

  track(EVENTS.REPEAT_SNOOZE);

  return snoozeActiveTab({
    wakeupTime: lastSnooze.period ? undefined : lastSnooze.when,
    period: lastSnooze.period,
    type: lastSnooze.type,
  });
}

export async function resnoozePeriodicTab(snoozedTab: SnoozedTab) {
  if (!snoozedTab.period) {
    throw new Error(
      'resnoozePeriodicTab received a tab without a period'
    );
  }

  const newWakeupDate = calcNextOccurrenceForPeriod(snoozedTab.period);

  console.log('Re-snoozing tab until ' + newWakeupDate.toString());

  const nextTab: SnoozedTab = {
    ...snoozedTab,
    when: newWakeupDate.getTime(),
  };

  await updateSnoozedTabs(current => [...current, nextTab]);

  await scheduleWakeupAlarm('auto');
}
