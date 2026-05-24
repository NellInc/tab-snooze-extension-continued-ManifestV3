# Extension Architecture

<!-- wiki:type = system -->
<!-- wiki:scope = tab-snooze -->
<!-- wiki:created = 2026-05-23 -->
<!-- wiki:updated = 2026-05-23 -->
<!-- wiki:status = active -->

## Summary

Tab Snooze is a Chrome extension (Manifest V3) that closes browser tabs temporarily and reopens them at a scheduled time. It uses React with Create React App + custom webpack overrides via react-app-rewired, and a service worker background script per MV3 requirements. (CLAUDE.md)

## Two Webpack Entry Points

Configured in `config-overrides.js` (CLAUDE.md):

| Entry | File | Purpose |
|-------|------|---------|
| `index` | `src/index.js` | React frontend: popup, options page, dialogs |
| `background` | `src/core/backgroundMain.js` | Service worker: alarms, tab management, Chrome APIs |

## Chrome Extension Structure

- `public/manifest.json` — Manifest V3 configuration
- `build/` — output directory; load as unpacked extension in Chrome
- Service worker pattern (not persistent background page) required by MV3 (CLAUDE.md)

## Frontend Routing

HashRouter with `hashType="noslash"` for extension-compatible URLs (CLAUDE.md):

| Route | Page |
|-------|------|
| `#popup` | Main snooze panel (browser action popup) |
| `#options/settings` | Settings page |
| `#options/sleeping` | Snoozed tabs list |
| `#todo` | Todo page |

Code splitting via `React.lazy` + `Suspense` (migrated from react-loadable). (CLAUDE.md)

## Core Modules (`src/core/`)

| File | Purpose |
|------|---------|
| `snooze.js` | Main snooze logic; creates snoozed tab entries (CLAUDE.md) |
| `wakeup.js` | Alarm scheduling, tab restoration, idle state handling (CLAUDE.md) |
| `storage.js` | Chrome storage wrapper using chrome-promise; stores `snoozedTabs` array (CLAUDE.md) |
| `settings.js` | User preferences (CLAUDE.md) |
| `backgroundMain.js` | MV3 service worker; message handling and Chrome event listeners (CLAUDE.md) |

## Storage Format (V3)

```javascript
snoozedTabs: [{
  url: string,
  title: string,
  favicon: string,
  type: string,
  sleepStart: number,  // timestamp
  when: number,        // wakeup timestamp
  period?: object      // for recurring snoozes
}]
```

Legacy V2 format (object keyed by ID) auto-converts to V3 format (array) on read. (CLAUDE.md)

## Key Build Notes

- Minification is **disabled** in production builds (`config.optimization.minimize = false`) for Chrome Web Store review compliance (CLAUDE.md)
- Live reload disabled in dev mode due to Chrome CSP conflicts (CLAUDE.md)
- Bugsnag disabled to avoid `window` usage in service worker context (CLAUDE.md)
- Node version: 18+ (`.nvmrc` and `package.json` engines) (CLAUDE.md)

## Build Commands

```bash
npm install --legacy-peer-deps  # Legacy peer deps required
npm start                        # Dev build to ./build (no hot reload)
npm run build                    # Production build
npm run deploy                   # Build + upload to Chrome Web Store
```
(CLAUDE.md)

## Provenance

- Sources consulted: `CLAUDE.md`
- Last verified against sources: 2026-05-23

## See Also

- [[tab-snooze:flows/snooze-wakeup-flow]]
- [[tab-snooze:systems/dependency-migrations]]
