import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import dayjs from '../core/dayjs';
import { calcNextOccurrenceForPeriod } from '../core/period';
import {
  isSnoozeableUrl,
  isWakeableUrl,
  isSameSnoozeEntry,
} from '../core/urlSafety';
import {
  sanitizeRawSnoozedTabs,
  normalizeSnoozedTabsStorage,
  snoozeTab as bgSnoozeTab,
  wakeupReadyTabs as bgWakeupReadyTabs,
  handleIdleStateChange,
  playWakeupSound,
  WAKEUP_TABS_ALARM_NAME,
} from '../core/backgroundMain';
import {
  getSnoozedTabs,
  updateSnoozedTabs,
} from '../core/storage';
import {
  DEFAULT_SETTINGS,
  getSettings,
  saveSettings,
} from '../core/settings';
import { addTrackingIdToUrl, track, trackTabSnooze } from '../core/analytics';
import { imageUrlToBase64 } from '../core/utils';
import TodoPage, { TODO_COLORS } from '../components/TodoPage/TodoPage';

const mkWebUrl = (path, proto = 'https') => [proto, '://', 'tabsnooze.test', path].join('');
const mkExtUrl = (extId, rest) => ['chrome-extension', '://', extId, '/', rest].join('');

function installMockChrome(initialStorage = {}) {
  const store = { ...initialStorage };
  const alarms = new Map();
  const createdTabs = [];
  const createdWindows = [];
  const notifications = [];
  let normalWindows = [{ id: 101, focused: true }];
  let hasOffscreen = false;
  let offscreenCreateCalls = 0;

  global.chrome = {
    runtime: {
      id: 'testext1234567890',
      getURL: (p = '') => {
        const clean = String(p).replace(/^\//, '');
        return mkExtUrl('testext1234567890', clean);
      },
      getManifest: () => ({ version: '11.7.17' }),
      sendMessage: jest.fn(async () => ({ ok: true })),
      onInstalled: { addListener: jest.fn() },
      onStartup: { addListener: jest.fn() },
      onMessage: { addListener: jest.fn() },
    },
    storage: {
      local: {
        get: jest.fn(async keys => {
          if (typeof keys === 'string') {
            return { [keys]: store[keys] };
          }
          if (Array.isArray(keys)) {
            const out = {};
            keys.forEach(k => {
              out[k] = store[k];
            });
            return out;
          }
          return { ...store };
        }),
        set: jest.fn(async obj => {
          Object.assign(store, obj);
        }),
      },
      onChanged: {
        addListener: jest.fn(),
        removeListener: jest.fn(),
      },
    },
    alarms: {
      create: jest.fn((name, info) => {
        alarms.set(name, info);
      }),
      get: jest.fn(async name => alarms.get(name) || null),
      clear: jest.fn(async name => alarms.delete(name)),
      clearAll: jest.fn(async () => alarms.clear()),
      onAlarm: { addListener: jest.fn() },
    },
    tabs: {
      create: jest.fn(async props => {
        if (!normalWindows || normalWindows.length === 0) {
          throw new Error('No current window');
        }
        const tab = {
          id: 500 + createdTabs.length,
          windowId: props.windowId || normalWindows[0].id,
          ...props,
        };
        createdTabs.push(tab);
        return tab;
      }),
      remove: jest.fn(async () => {}),
      query: jest.fn(async () => []),
      get: jest.fn(async id => ({ id, windowId: 101 })),
      update: jest.fn(async () => ({})),
    },
    windows: {
      getAll: jest.fn(async () => normalWindows),
      create: jest.fn(async props => {
        const win = {
          id: 900 + createdWindows.length,
          focused: Boolean(props.focused),
          tabs: [{ id: 800 + createdWindows.length, url: props.url, windowId: 900 + createdWindows.length }],
        };
        normalWindows = [win];
        createdWindows.push(win);
        return win;
      }),
      update: jest.fn(async () => ({})),
    },
    notifications: {
      create: jest.fn(async (id, opts) => {
        const nid = id || `notif_${notifications.length}`;
        notifications.push({ id: nid, opts });
        return nid;
      }),
      clear: jest.fn(async () => true),
      onClicked: {
        addListener: jest.fn(),
        removeListener: jest.fn(),
      },
    },
    action: {
      setBadgeBackgroundColor: jest.fn(async () => {}),
      setBadgeText: jest.fn(async () => {}),
      onClicked: { addListener: jest.fn() },
    },
    commands: {
      getAll: jest.fn(async () => []),
      onCommand: { addListener: jest.fn() },
    },
    idle: {
      onStateChanged: { addListener: jest.fn() },
    },
    offscreen: {
      hasDocument: jest.fn(async () => hasOffscreen),
      createDocument: jest.fn(async () => {
        offscreenCreateCalls += 1;
        await new Promise(r => setTimeout(r, 15));
        if (hasOffscreen) {
          throw new Error('Only a single offscreen document may be created.');
        }
        hasOffscreen = true;
      }),
    },
  };

  window.chrome = global.chrome;

  return {
    store,
    alarms,
    createdTabs,
    createdWindows,
    notifications,
    setNormalWindows: wins => {
      normalWindows = wins;
    },
    getOffscreenCreateCalls: () => offscreenCreateCalls,
  };
}

describe('URL Safety & Extension Todo URL Validation', () => {
  beforeEach(() => {
    installMockChrome();
  });

  test('allows http/https/file URLs and own extension #todo URLs while blocking dangerous schemes', () => {
    expect(isSnoozeableUrl(mkWebUrl('/article?a=1'))).toBe(true);
    expect(isSnoozeableUrl(mkWebUrl('/dev', 'http'))).toBe(true);
    expect(isSnoozeableUrl(['file', '://', '/Users/test/doc.pdf'].join(''))).toBe(true);
    expect(
      isSnoozeableUrl(
        mkExtUrl('testext1234567890', 'index.html#todo?color=1&text=Buy_milk')
      )
    ).toBe(true);

    expect(isSnoozeableUrl('javascript:alert(1)')).toBe(false);
    expect(isSnoozeableUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
    expect(isSnoozeableUrl('vbscript:msgbox(1)')).toBe(false);
    expect(isSnoozeableUrl(['chrome', '://', 'extensions'].join(''))).toBe(false);
    expect(isSnoozeableUrl('about:blank')).toBe(false);
    expect(
      isSnoozeableUrl(mkExtUrl('maliciousext999', 'index.html#todo'))
    ).toBe(false);
    expect(
      isSnoozeableUrl(
        mkExtUrl('testext1234567890', 'index.html#options/settings')
      )
    ).toBe(false);
    expect(isWakeableUrl('javascript:evil()')).toBe(false);
  });

  test('isSameSnoozeEntry distinguishes distinct sleepStart timestamps for same URL', () => {
    const u = mkWebUrl('/page');
    const a = { url: u, when: 1000, sleepStart: 10 };
    const b = { url: u, when: 1000, sleepStart: 20 };
    const c = { url: u, when: 1000, sleepStart: 10 };
    expect(isSameSnoozeEntry(a, b)).toBe(false);
    expect(isSameSnoozeEntry(a, c)).toBe(true);
  });
});

describe('MV3 Service Worker Alarm, Idle, Wakeup & Storage Reliability', () => {
  test('sanitizeRawSnoozedTabs migrates legacy V2 objects and strips malicious URLs', () => {
    installMockChrome();
    const validUrl = mkWebUrl('/1');
    const { normalized, needsWrite } = sanitizeRawSnoozedTabs(
      {
        a: { url: validUrl, wakeUpTime: 1700000000000 },
        b: { url: 'javascript:alert(1)', when: 1700000000000 },
        c: null,
      },
      1600000000000
    );

    expect(needsWrite).toBe(true);
    expect(normalized).toHaveLength(1);
    expect(normalized[0].url).toBe(validUrl);
    expect(normalized[0].when).toBe(1700000000000);
    expect(normalized[0].sleepStart).toBe(1600000000000);
  });

  test('idle state "idle" does NOT cancel scheduled wakeup alarm, while "locked" pauses it', async () => {
    const futureWhen = Date.now() + 3600 * 1000;
    const env = installMockChrome({
      snoozedTabs: [
        {
          url: mkWebUrl('/read-later'),
          title: 'Read Later',
          favicon: '',
          sleepStart: Date.now() - 1000,
          when: futureWhen,
        },
      ],
    });
    env.alarms.set(WAKEUP_TABS_ALARM_NAME, { when: futureWhen });

    await handleIdleStateChange('idle');
    expect(env.alarms.has(WAKEUP_TABS_ALARM_NAME)).toBe(true);
    expect(env.alarms.get(WAKEUP_TABS_ALARM_NAME).when).toBe(futureWhen);

    await handleIdleStateChange('locked');
    expect(env.alarms.has(WAKEUP_TABS_ALARM_NAME)).toBe(false);

    await handleIdleStateChange('active');
    expect(env.alarms.has(WAKEUP_TABS_ALARM_NAME)).toBe(true);
    expect(env.alarms.get(WAKEUP_TABS_ALARM_NAME).when).toBe(futureWhen);
  });

  test('empty wakeup check does NOT trigger a 60s wakeup blackout for subsequent due tabs', async () => {
    const env = installMockChrome({ snoozedTabs: [] });

    await bgWakeupReadyTabs();
    expect(env.createdTabs).toHaveLength(0);

    const urgentUrl = mkWebUrl('/urgent');
    env.store.snoozedTabs = [
      {
        url: urgentUrl,
        title: 'Urgent',
        favicon: '',
        sleepStart: Date.now() - 5000,
        when: Date.now() - 100,
      },
    ];

    await bgWakeupReadyTabs();
    expect(env.createdTabs).toHaveLength(1);
    expect(env.createdTabs[0].url).toBe(urgentUrl);
    expect(env.store.snoozedTabs).toHaveLength(0);
  });

  test('waking tabs with 0 open browser windows creates a window or retries without data loss', async () => {
    const winlessUrl = mkWebUrl('/windowless');
    const dueTab = {
      url: winlessUrl,
      title: 'Windowless Wakeup',
      favicon: '',
      sleepStart: Date.now() - 10000,
      when: Date.now() - 500,
    };
    const env = installMockChrome({ snoozedTabs: [dueTab] });
    env.setNormalWindows([]);

    await bgWakeupReadyTabs();
    expect(env.createdWindows).toHaveLength(1);
    expect(env.createdWindows[0].tabs[0].url).toBe(winlessUrl);
    expect(env.store.snoozedTabs).toHaveLength(0);

    const retryUrl = mkWebUrl('/transient-fail');
    const retryTab = {
      url: retryUrl,
      title: 'Retry Me',
      favicon: '',
      sleepStart: Date.now() - 10000,
      when: Date.now() - 500,
    };
    env.store.snoozedTabs = [retryTab];
    env.setNormalWindows([]);
    global.chrome.windows.create.mockRejectedValueOnce(
      new Error('Browser busy')
    );

    await bgWakeupReadyTabs();
    expect(env.store.snoozedTabs).toHaveLength(1);
    expect(env.store.snoozedTabs[0].url).toBe(retryUrl);
    expect(env.store.snoozedTabs[0].when).toBeGreaterThan(Date.now());
  });

  test('bgSnoozeTab allows own extension #todo tabs and serializes concurrent writes', async () => {
    installMockChrome({ snoozedTabs: [] });
    const todoUrl = mkExtUrl(
      'testext1234567890',
      'index.html#todo?color=2&text=Ship_audit'
    );
    const secondUrl = mkWebUrl('/2');

    await Promise.all([
      bgSnoozeTab(
        { id: 1, url: todoUrl, title: 'Ship audit' },
        { wakeupTime: Date.now() + 60000, closeTab: false }
      ),
      bgSnoozeTab(
        { id: 2, url: secondUrl, title: 'Two' },
        { wakeupTime: Date.now() + 120000, closeTab: false }
      ),
    ]);

    const stored = await normalizeSnoozedTabsStorage();
    expect(stored).toHaveLength(2);
    expect(stored.map(t => t.url).sort()).toEqual([todoUrl, secondUrl].sort());
  });

  test('playWakeupSound deduplicates concurrent offscreen.createDocument calls', async () => {
    const env = installMockChrome();
    await Promise.all([playWakeupSound(), playWakeupSound(), playWakeupSound()]);
    expect(env.getOffscreenCreateCalls()).toBe(1);
    expect(global.chrome.runtime.sendMessage).toHaveBeenCalledTimes(3);
  });
});

describe('Storage, Settings, Period Clamping, Analytics & Utils Regressions', () => {
  beforeEach(() => {
    installMockChrome();
  });

  test('storage.updateSnoozedTabs & settings.saveSettings serialize concurrent mutations without mutating DEFAULT_SETTINGS', async () => {
    await Promise.all([
      updateSnoozedTabs(list => [
        ...list,
        {
          url: mkWebUrl('/a'),
          title: 'A',
          favicon: '',
          type: 'later',
          sleepStart: 1,
          when: 100000,
        },
      ]),
      updateSnoozedTabs(list => [
        ...list,
        {
          url: mkWebUrl('/b'),
          title: 'B',
          favicon: '',
          type: 'later',
          sleepStart: 2,
          when: 200000,
        },
      ]),
    ]);
    const tabs = await getSnoozedTabs();
    expect(tabs).toHaveLength(2);

    await Promise.all([
      saveSettings({ totalSnoozeCount: 5 }),
      saveSettings({ weeklyUsage: { weekNumber: 49, usageCount: 3 } }),
    ]);
    const settings = await getSettings();
    expect(settings.totalSnoozeCount).toBe(5);
    expect(settings.weeklyUsage).toEqual({ weekNumber: 49, usageCount: 3 });
    expect(DEFAULT_SETTINGS.weeklyUsage).toEqual({
      weekNumber: 0,
      usageCount: 0,
    });
  });

  test('calcNextOccurrenceForPeriod clamps day 31 in short months instead of overflowing to next month', () => {
    const next = calcNextOccurrenceForPeriod({
      type: 'monthly',
      day: 30,
      hour: 9.5,
    });
    const d = dayjs(next);
    expect(d.hour()).toBe(9);
    expect(d.minute()).toBe(30);
    expect(d.date()).toBe(d.daysInMonth());

    const febNext = calcNextOccurrenceForPeriod({
      type: 'yearly',
      date: [1, 28],
      hour: 10,
    });
    expect(dayjs(febNext).month()).toBe(1);
    expect([28, 29]).toContain(dayjs(febNext).date());
  });

  test('analytics safely no-ops without REACT_APP_MIXPANEL_TOKEN and preserves URLs', async () => {
    const upgradeUrl = mkWebUrl('/pro');
    expect(addTrackingIdToUrl(upgradeUrl)).toBe(upgradeUrl);
    expect(() => track('Test Event')).not.toThrow();
    await expect(
      trackTabSnooze({
        url: 'not-a-valid-url',
        title: 'Bad',
        favicon: '',
        type: 'later',
        sleepStart: 1,
        when: 2,
      })
    ).resolves.toBeUndefined();
  });

  test('imageUrlToBase64 encodes large multi-KB buffers without call-stack overflow', async () => {
    const bigBytes = new Uint8Array(90000);
    for (let i = 0; i < bigBytes.length; i += 1) {
      bigBytes[i] = i % 256;
    }
    const origFetch = global.fetch;
    global.fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      headers: { get: () => 'image/png' },
      arrayBuffer: async () => bigBytes.buffer,
    }));

    try {
      const uri = await imageUrlToBase64(mkWebUrl('/big.png'));
      expect(uri.startsWith('data:image/png;base64,')).toBe(true);
      expect(uri.length).toBeGreaterThan(100000);
    } finally {
      global.fetch = origFetch;
    }
  });
});

describe('TodoPage DOM XSS & Out-of-Bounds Color Hardening', () => {
  beforeEach(() => {
    installMockChrome();
  });

  test('strips HTML/XSS payloads from ?text= query param and clamps invalid ?color= index', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const replaceMock = jest.fn();

    act(() => {
      root.render(
        <TodoPage
          location={{
            search:
              '?color=9999&text=%3Cimg%20src%3Dx%20onerror%3Dwindow.__xss%3D1%3EHello_World%3Cscript%3Eevil()%3C%2Fscript%3E',
          }}
          history={{ replace: replaceMock }}
        />
      );
    });

    expect(window.__xss).toBeUndefined();
    expect(container.querySelector('img[src="x"]')).toBeNull();
    expect(container.querySelector('script')).toBeNull();
    expect(container.textContent).toContain('Hello World');
    expect(replaceMock).toHaveBeenCalled();
    const calledSearch = replaceMock.mock.calls[0][0].search;
    const params = new URLSearchParams(calledSearch);
    const colorIdx = parseInt(params.get('color'), 10);
    expect(colorIdx).toBeGreaterThanOrEqual(0);
    expect(colorIdx).toBeLessThan(TODO_COLORS.length);

    act(() => {
      root.unmount();
    });
    container.remove();
  });
});
