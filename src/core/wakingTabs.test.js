import { beginWaking, finishWaking, isWaking } from './wakingTabs';

const STALE_MS = 60 * 1000;
const NOW = 1_000_000_000_000;

const tab = (url, when, extra = {}) => ({
  url,
  title: url,
  favicon: '',
  sleepStart: when - 1000,
  when,
  ...extra,
});

const nextAt = time => () => new Date(time);

describe('waking snoozed tabs', () => {
  test('ready tabs stay in storage, marked waking, until their tab is created', () => {
    const stored = [tab('a', NOW - 10), tab('b', NOW + 10 * STALE_MS)];
    const { tabs, waking } = beginWaking(stored, [stored[0]], NOW, STALE_MS);

    expect(waking).toHaveLength(1);
    expect(tabs).toHaveLength(2);
    expect(tabs[0]).toMatchObject({ url: 'a', wakingSince: NOW });
    expect(tabs[1]).toEqual(stored[1]);
  });

  test('a created tab is removed; a failed create is kept and becomes ready again', () => {
    const stored = [tab('a', NOW - 10), tab('b', NOW - 20)];
    const { tabs, waking } = beginWaking(stored, stored, NOW, STALE_MS);

    const settled = finishWaking(tabs, waking, [true, false]);

    expect(settled).toHaveLength(1);
    expect(settled[0].url).toBe('b');
    expect(settled[0].wakingSince).toBeUndefined();
    expect(isWaking(settled[0], NOW, STALE_MS)).toBe(false);
  });

  test('a fresh waking mark blocks a second wakeup; a stale one (worker killed) does not', () => {
    const stored = [tab('a', NOW - 10)];
    const first = beginWaking(stored, stored, NOW, STALE_MS);

    const again = beginWaking(first.tabs, first.tabs, NOW + 1000, STALE_MS);
    expect(again.waking).toHaveLength(0);

    const recovered = beginWaking(
      first.tabs,
      first.tabs,
      NOW + STALE_MS + 1,
      STALE_MS
    );
    expect(recovered.waking).toHaveLength(1);
    expect(recovered.tabs).toHaveLength(1);
  });

  test('a periodic tab is rescheduled once, even if its wakeup is retried', () => {
    const period = { type: 'daily', hour: 9 };
    const stored = [tab('p', NOW - 10, { period })];
    const next = NOW + 24 * 3600 * 1000;

    const first = beginWaking(stored, stored, NOW, STALE_MS, nextAt(next));
    expect(first.tabs).toHaveLength(2);
    expect(first.tabs.filter(t => t.period)).toEqual([
      expect.objectContaining({ url: 'p', when: next, period }),
    ]);
    expect(first.tabs.find(t => t.period).wakingSince).toBeUndefined();

    const failed = finishWaking(first.tabs, first.waking, [false]);
    const retry = beginWaking(
      failed,
      failed.filter(t => t.when <= NOW),
      NOW + 1000,
      STALE_MS,
      nextAt(next)
    );
    expect(retry.waking).toHaveLength(1);
    expect(retry.tabs).toHaveLength(2);
  });

  test('finishWaking leaves entries changed meanwhile untouched', () => {
    const stored = [tab('a', NOW - 10)];
    const { waking } = beginWaking(stored, stored, NOW, STALE_MS);
    const userAdded = tab('c', NOW + 5000);

    // The options page deleted 'a' while the tab was being created.
    expect(finishWaking([userAdded], waking, [true])).toEqual([userAdded]);
  });
});
