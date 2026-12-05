// @flow
import chromep from 'chrome-promise';

export const STORAGE_KEY_SNOOZED_TABS = 'snoozedTabs';

export async function getSnoozedTabs(): Promise<Array<SnoozedTab>> {
  const { snoozedTabs } = await chromep.storage.local.get(
    STORAGE_KEY_SNOOZED_TABS
  );

  return snoozedTabs || [];
}

export function saveSnoozedTabs(
  snoozedTabs: Array<SnoozedTab>
): Promise<void> {
  return chromep.storage.local.set({
    [STORAGE_KEY_SNOOZED_TABS]: snoozedTabs,
  });
}
