// @flow
import chromep from 'chrome-promise';
import { BADGE_HIDDEN } from './badge';

export const STORAGE_KEY_SETTINGS = 'settings';

export const DEFAULT_SETTINGS: Settings = {
  badge: BADGE_HIDDEN,
  playSoundEffects: false,
  playNotificationSound: false,
  showNotifications: true,

  weekStartDay: 1,
  weekEndDay: 6,
  workdayStart: 8,
  workdayEnd: 19,
  laterTodayHoursDelta: 3,
  somedayMonthsDelta: 3,

  version: 3,
  totalSnoozeCount: 0,
  installDate: 0,
  weeklyUsage: {
    weekNumber: 0,
    usageCount: 0,
  },
};

let settingsQueue: Promise<any> = Promise.resolve();

function mergeWithDefaults(rawSettings: any): Settings {
  const src = rawSettings && typeof rawSettings === 'object' ? rawSettings : {};
  return {
    ...DEFAULT_SETTINGS,
    ...src,
    weeklyUsage: {
      ...DEFAULT_SETTINGS.weeklyUsage,
      ...(src.weeklyUsage && typeof src.weeklyUsage === 'object'
        ? src.weeklyUsage
        : {}),
    },
  };
}

export async function getSettings(): Promise<Settings> {
  const { settings } = await chromep.storage.local.get(
    STORAGE_KEY_SETTINGS
  );

  return mergeWithDefaults(settings);
}

export function saveSettings(
  newSettings: $Shape<Settings>
): Promise<void> {
  const next = settingsQueue.then(async () => {
    const currentSettings = await getSettings();
    const merged = mergeWithDefaults({
      ...currentSettings,
      ...newSettings,
      weeklyUsage:
        newSettings && newSettings.weeklyUsage
          ? {
              ...currentSettings.weeklyUsage,
              ...newSettings.weeklyUsage,
            }
          : currentSettings.weeklyUsage,
    });

    await chromep.storage.local.set({
      [STORAGE_KEY_SETTINGS]: merged,
    });
  });

  settingsQueue = next.catch(() => {});
  return next;
}
