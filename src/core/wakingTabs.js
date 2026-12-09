// Waking a snoozed tab is two steps: create the browser tab, then remove the
// entry from storage. Removing first loses the tab if the create fails or the
// MV3 worker is killed in between; creating first can open it twice when two
// wakeups overlap. So an entry is marked `wakingSince` (kept in storage) while
// its tab is created, then removed on success or unmarked on failure. A fresh
// mark makes other wakeups skip the entry; a mark older than `staleMs` means
// the worker died mid-wakeup, and the entry is woken again rather than lost,
// unless its tab was already opened: `wakingTabId` is written right after a
// create succeeds, and a stale mark without one is treated as delivered when
// a tab with its url is open (`isDelivered`). Never-lose wins a tie: with no
// id and no open tab, the entry is woken again.
//
// Pure functions: callers read storage, apply these, and write it back.

const sameEntry = (a, b) => a && b && a.url === b.url && a.when === b.when;

export function isWaking(tab, now, staleMs) {
  return (
    tab != null &&
    typeof tab.wakingSince === 'number' &&
    Math.abs(now - tab.wakingSince) < staleMs
  );
}

/*
  Marks every stored entry matching `readyTabs` (and not already being woken)
  as waking. A periodic entry is rescheduled now, in the same write, and its
  waking copy drops `period`, so a retried wakeup never reschedules it twice.
  Returns the new storage array and the marked entries, in order.
*/
export function beginWaking(
  snoozedTabs,
  readyTabs,
  now,
  staleMs,
  calcNextOccurrence,
  isDelivered = () => false
) {
  const tabs = [];
  const waking = [];
  const rescheduled = [];
  const delivered = [];

  for (const tab of snoozedTabs) {
    const isReady =
      tab &&
      !isWaking(tab, now, staleMs) &&
      readyTabs.some(ready => sameEntry(ready, tab));

    if (!isReady) {
      tabs.push(tab);
      continue;
    }

    // A stale mark whose tab was opened before the worker died: done.
    if (
      typeof tab.wakingSince === 'number' &&
      (tab.wakingTabId != null || isDelivered(tab))
    ) {
      delivered.push(tab);
      continue;
    }

    const { period, wakingSince, wakingTabId, ...rest } = tab;
    const marked = { ...rest, wakingSince: now };
    tabs.push(marked);
    waking.push(marked);

    if (period) {
      try {
        rescheduled.push({
          ...rest,
          period,
          when: calcNextOccurrence(period).getTime(),
        });
      } catch (error) {
        console.error('Failed to reschedule periodic tab:', error);
      }
    }
  }

  return { tabs: tabs.concat(rescheduled), waking, delivered };
}

/*
  Records that the tab for `entry` was created (one write, right after the
  create), so a worker killed before finishWaking does not open it again.
*/
export function markCreated(snoozedTabs, entry, tabId) {
  return snoozedTabs.map(tab =>
    tab && sameEntry(tab, entry) && tab.wakingSince === entry.wakingSince
      ? { ...tab, wakingTabId: tabId ?? true }
      : tab
  );
}

/*
  `created[i]` says whether the tab for `waking[i]` was created. Created
  entries leave storage; failed ones lose their mark and are retried by the
  next wakeup. Entries changed or removed meanwhile are left as they are.
*/
export function finishWaking(snoozedTabs, waking, created) {
  const outcomeFor = tab => {
    const index = waking.findIndex(
      entry => sameEntry(entry, tab) && entry.wakingSince === tab.wakingSince
    );
    return index === -1 ? null : Boolean(created[index]);
  };

  const tabs = [];
  for (const tab of snoozedTabs) {
    const outcome = tab ? outcomeFor(tab) : null;
    if (outcome === true) {
      continue;
    }
    if (outcome === false) {
      const { wakingSince, ...rest } = tab;
      tabs.push(rest);
      continue;
    }
    tabs.push(tab);
  }
  return tabs;
}
