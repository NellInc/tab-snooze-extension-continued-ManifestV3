/* global chrome */

// Drives the service worker's alarm handler against an in-memory chrome mock.

function installChromeMock(initialTabs, createTab) {
  const store = { snoozedTabs: initialTabs, settings: { showNotifications: false } };
  const listeners = {};
  const on = name => ({ addListener: fn => (listeners[name] = fn) });

  global.chrome = {
    runtime: { onInstalled: on('installed'), onStartup: on('startup'), getURL: p => p },
    commands: { onCommand: on('command') },
    action: {
      onClicked: on('clicked'),
      setBadgeBackgroundColor: async () => {},
      setBadgeText: async () => {},
    },
    alarms: { onAlarm: on('alarm'), create: () => {}, clear: async () => {}, clearAll: async () => {} },
    storage: {
      onChanged: on('storage'),
      local: {
        get: async keys =>
          Object.fromEntries(keys.map(key => [key, JSON.parse(JSON.stringify(store[key] ?? null))])),
        set: async values => Object.assign(store, JSON.parse(JSON.stringify(values))),
      },
    },
    idle: { onStateChanged: on('idle') },
    notifications: { onClicked: on('notification'), create: async () => {} },
    tabs: { create: createTab },
  };
  return { store, listeners };
}

const due = url => ({ url, title: url, favicon: '', sleepStart: 1, when: Date.now() - 1000 });

afterEach(() => {
  jest.restoreAllMocks();
  jest.resetModules();
  delete global.chrome;
});

test('a tab whose create fails stays snoozed instead of being lost', async () => {
  const { store, listeners } = installChromeMock([due('https://a.example/')], async () => {
    throw new Error('No current window');
  });
  require('./backgroundMain');

  await listeners.alarm({ name: 'WAKEUP_TABS_ALARM' });

  expect(store.snoozedTabs).toHaveLength(1);
  expect(store.snoozedTabs[0].url).toBe('https://a.example/');
  expect(store.snoozedTabs[0].wakingSince).toBeUndefined();
});

test('a created tab leaves storage, and is created once', async () => {
  const created = [];
  const { store, listeners } = installChromeMock([due('https://b.example/')], async args => {
    created.push(args.url);
    return { id: created.length };
  });
  require('./backgroundMain');

  await listeners.alarm({ name: 'WAKEUP_TABS_ALARM' });
  await listeners.alarm({ name: 'WAKEUP_TABS_ALARM' });

  expect(created).toEqual(['https://b.example/']);
  expect(store.snoozedTabs).toEqual([]);
});

test('a waking mark left by a killed worker is woken again once it is stale', async () => {
  const stale = { ...due('https://c.example/'), wakingSince: Date.now() - 2 * 60 * 1000 };
  const created = [];
  const { store, listeners } = installChromeMock([stale], async args => {
    created.push(args.url);
    return { id: 1 };
  });
  require('./backgroundMain');

  await listeners.alarm({ name: 'WAKEUP_TABS_ALARM' });

  expect(created).toEqual(['https://c.example/']);
  expect(store.snoozedTabs).toEqual([]);
  expect(chrome).toBeDefined();
});

// The other side of never-lose: a worker killed after chrome.tabs.create
// succeeded but before storage said so must not open the tab a second time.
// `setsAfterCreate` storage writes succeed after the first create; then the
// worker is gone and every later write fails, until revive().
function killedAfterCreate({ setsAfterCreate, openTabs }) {
  const created = [];
  let allowed = setsAfterCreate;
  let dead = true;
  let clock = Date.now();
  jest.spyOn(Date, 'now').mockImplementation(() => clock);
  const mock = installChromeMock([due('https://d.example/')], async args => {
    created.push(args.url);
    return { id: 40 + created.length, url: args.url };
  });
  const set = chrome.storage.local.set;
  chrome.storage.local.set = async values => {
    if (dead && created.length > 0) {
      if (allowed <= 0) throw new Error('worker killed');
      allowed -= 1;
    }
    return set(values);
  };
  chrome.tabs.query = async () => openTabs();
  return {
    ...mock,
    created,
    revive: () => {
      dead = false;
      clock += 2 * 60 * 1000;
    },
  };
}

test('killed after the created tab id was recorded: not opened again', async () => {
  const run = killedAfterCreate({ setsAfterCreate: 1, openTabs: () => [] });
  require('./backgroundMain');

  await run.listeners.alarm({ name: 'WAKEUP_TABS_ALARM' }).catch(() => {});
  run.revive();
  await run.listeners.alarm({ name: 'WAKEUP_TABS_ALARM' });

  expect(run.created).toEqual(['https://d.example/']);
  expect(run.store.snoozedTabs).toEqual([]);
});

test('killed right after create, tab still open: not opened again', async () => {
  const run = killedAfterCreate({
    setsAfterCreate: 0,
    openTabs: () => [{ id: 41, url: 'https://d.example/' }],
  });
  require('./backgroundMain');

  await run.listeners.alarm({ name: 'WAKEUP_TABS_ALARM' }).catch(() => {});
  run.revive();
  await run.listeners.alarm({ name: 'WAKEUP_TABS_ALARM' });

  expect(run.created).toEqual(['https://d.example/']);
  expect(run.store.snoozedTabs).toEqual([]);
});

test('killed right after create, no such tab open: woken again rather than lost', async () => {
  const run = killedAfterCreate({ setsAfterCreate: 0, openTabs: () => [] });
  require('./backgroundMain');

  await run.listeners.alarm({ name: 'WAKEUP_TABS_ALARM' }).catch(() => {});
  run.revive();
  await run.listeners.alarm({ name: 'WAKEUP_TABS_ALARM' });

  expect(run.created).toEqual(['https://d.example/', 'https://d.example/']);
  expect(run.store.snoozedTabs).toEqual([]);
});
