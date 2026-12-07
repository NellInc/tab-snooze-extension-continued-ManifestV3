// @flow
import chromep from 'chrome-promise';
import { isWakeableUrl } from './urlSafety';

export const STORAGE_KEY_SNOOZED_TABS = 'snoozedTabs';

let snoozedTabsQueue: Promise<any> = Promise.resolve();

function withSnoozedTabsLock<T>(task: () => Promise<T>): Promise<T> {
  const next = snoozedTabsQueue.then(task, task);
  snoozedTabsQueue = next.catch(() => {});
  return next;
}

export function normalizeReadSnoozedTabs(raw: any): Array<SnoozedTab> {
  let list = [];
  if (Array.isArray(raw)) {
    list = raw.filter(Boolean);
  } else if (typeof raw === 'object' && raw !== null) {
    list = Object.values(raw)
      .filter(Boolean)
      .map((item: any) => ({
        ...item,
        when: typeof item.when === 'number' ? item.when : item.wakeUpTime,
      }));
  }

  return list.filter(
    (tab: any) =>
      tab &&
      typeof tab.url === 'string' &&
      isWakeableUrl(tab.url) &&
      Number.isFinite(tab.when)
  );
}

export async function getSnoozedTabs(): Promise<Array<SnoozedTab>> {
  const { snoozedTabs } = await chromep.storage.local.get(
    STORAGE_KEY_SNOOZED_TABS
  );

  return normalizeReadSnoozedTabs(snoozedTabs);
}

export function saveSnoozedTabs(
  snoozedTabs: Array<SnoozedTab>
): Promise<void> {
  return chromep.storage.local.set({
    [STORAGE_KEY_SNOOZED_TABS]: normalizeReadSnoozedTabs(snoozedTabs),
  });
}

export function updateSnoozedTabs(
  updater: (Array<SnoozedTab>) => Array<SnoozedTab>
): Promise<Array<SnoozedTab>> {
  return withSnoozedTabsLock(async () => {
    const current = await getSnoozedTabs();
    const updated = normalizeReadSnoozedTabs(updater(current));
    await chromep.storage.local.set({
      [STORAGE_KEY_SNOOZED_TABS]: updated,
    });
    return updated;
  });
}
