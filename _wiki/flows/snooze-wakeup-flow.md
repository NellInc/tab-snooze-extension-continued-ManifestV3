# Snooze and Wakeup Flow

<!-- wiki:type = flow -->
<!-- wiki:scope = tab-snooze -->
<!-- wiki:created = 2026-05-23 -->
<!-- wiki:updated = 2026-05-23 -->
<!-- wiki:status = active -->

## Summary

The core user flow: a tab is snoozed (closed, stored), a Chrome alarm is scheduled, and on alarm fire the service worker restores the tab. Storage is `chrome.storage.local` with auto-migration from V2 (object) to V3 (array) format. (CLAUDE.md)

## Full Pipeline

```
User triggers snooze from popup (SnoozePanel component)
    ↓
snooze.js stores tab info to chrome.storage.local
    ↓
snooze.js schedules Chrome alarm (via wakeup.js)
    ↓
    [time passes]
    ↓
Chrome fires alarm → backgroundMain.js service worker receives it
    ↓
wakeup.js restores tab (opens URL)
    ↓
Entry removed from snoozedTabs in storage
```
(CLAUDE.md)

## Storage Operations

- **Write**: `snooze.js` adds entry to `snoozedTabs` array in `chrome.storage.local`
- **Read/migration**: V2 format (object keyed by ID) auto-converts to V3 format (array) on read — transparent to callers (CLAUDE.md)
- **Wrapper**: `storage.js` uses chrome-promise for async handling

## Alarm Scheduling

`wakeup.js` handles (CLAUDE.md):
- One-off alarms for regular snoozes (fires at `when` timestamp)
- Recurring alarms for snoozes with `period` object
- Idle state handling (tabs may not restore if Chrome is suspended)

## Service Worker Constraints (MV3)

Background runs as a service worker, not a persistent page. Implications (CLAUDE.md):
- `window` is unavailable (Bugsnag disabled for this reason)
- Service workers may be terminated between events; alarm events re-activate the worker
- No hot reload (Chrome CSP conflicts with dev mode live reload)

## Provenance

- Sources consulted: `CLAUDE.md`
- Last verified against sources: 2026-05-23

## See Also

- [[tab-snooze:systems/extension-architecture]]
- [[tab-snooze:systems/dependency-migrations]]
