// @flow
import mixpanel from 'mixpanel-browser';
import { getSnoozedTabs } from './storage';
import { APP_VERSION } from './utils';

export const EVENTS = {
  EXT_INSTALLED: 'Extension Install',
  EXT_UPDATED: 'Extension Update',
  EXT_UNINSTALLED: 'Extension Uninstall',
  TAB_SNOOZE: 'Tab Snooze',
  REPEAT_SNOOZE: 'Repeat Snooze',
  NEW_TODO: 'New Todo',
  SLEEPING_TABS_VIEW: 'Sleeping Tabs View',
  SETTINGS_VIEW: 'Settings View',
};

const MIXPANEL_TOKEN =
  typeof process !== 'undefined' &&
  process.env &&
  typeof process.env.REACT_APP_MIXPANEL_TOKEN === 'string'
    ? process.env.REACT_APP_MIXPANEL_TOKEN.trim()
    : '';

let mixpanelInitialized = false;
if (MIXPANEL_TOKEN.length > 0) {
  try {
    mixpanel.init(MIXPANEL_TOKEN);
    mixpanelInitialized = true;
  } catch (err) {
    console.warn('Mixpanel initialization skipped:', err);
  }
}

export async function trackTabSnooze(snoozedTab: SnoozedTab) {
  if (!mixpanelInitialized) {
    return;
  }

  try {
    const snoozedTabs = await getSnoozedTabs();
    let hostname = 'extension';
    try {
      hostname = new URL(snoozedTab.url).hostname || snoozedTab.url;
    } catch (err) {
      hostname = 'unknown';
    }

    track(EVENTS.TAB_SNOOZE, {
      'Snooze Type': snoozedTab.type,
      'Sleeping Tabs': snoozedTabs.length,
      'Snoozed Domain': hostname,
    });
    if (mixpanel.people) {
      mixpanel.people.increment('tabs snoozed');
      mixpanel.people.set({
        'Sleeping Tabs': snoozedTabs.length,
      });
    }
  } catch (err) {
    console.warn('Failed to track snooze event:', err);
  }
}

export function track(eventName: string, properties?: Object = {}) {
  if (!mixpanelInitialized) {
    return;
  }
  try {
    mixpanel.track(eventName, {
      'App Version': APP_VERSION,
      ...properties,
    });
  } catch (err) {
    console.warn('Failed to track analytics event:', err);
  }
}

export function addTrackingIdToUrl(url: string) {
  if (!mixpanelInitialized || typeof mixpanel.get_distinct_id !== 'function') {
    return url;
  }

  let tid;
  try {
    tid = mixpanel.get_distinct_id();
  } catch (err) {
    return url;
  }

  if (!tid || typeof tid !== 'string') {
    return url;
  }

  try {
    const parsed = new URL(url);
    parsed.searchParams.set('tid', tid);
    return parsed.toString();
  } catch (error) {
    const sep = url.includes('?') ? '&' : '?';
    return `${url}${sep}tid=${encodeURIComponent(tid)}`;
  }
}
