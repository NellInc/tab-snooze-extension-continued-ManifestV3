# Dependency Migrations

<!-- wiki:type = system -->
<!-- wiki:scope = tab-snooze -->
<!-- wiki:created = 2026-05-23 -->
<!-- wiki:updated = 2026-05-23 -->
<!-- wiki:status = active -->

## Summary

Tab Snooze's dependencies have been modernized from their original state. All major migrations are complete. This page documents what changed and why, for future upgrade reference. (CLAUDE.md)

## Completed Migrations

| Package | From | To | Benefit |
|---------|------|----|---------|
| `moment` | legacy | `dayjs` | ~25KB bundle size reduction (CLAUDE.md) |
| Lazy loading | `react-loadable` | `React.lazy` + `Suspense` | Eliminates unmaintained dependency (CLAUDE.md) |
| `react` | 16.7 | 18.2 | Current LTS (CLAUDE.md) |
| `@material-ui/core` | MUI v4 | `@mui/material` v5 | Current MUI package name (CLAUDE.md) |
| `@material-ui/icons` | MUI v4 | `@mui/icons-material` v5 | Current MUI package name (CLAUDE.md) |
| `react-scripts` | 2.1.1 | 5.0.1 | Security and toolchain updates (CLAUDE.md) |
| Node.js requirement | unspecified | v18+ | Specified in `.nvmrc` and `package.json` (CLAUDE.md) |

## Install Note

```bash
npm install --legacy-peer-deps
```

`--legacy-peer-deps` is required due to older package peer dependency declarations. (CLAUDE.md)

## Type Checking

Flow is used for type checking but is optional and not enforced in the build pipeline. (CLAUDE.md)

## Provenance

- Sources consulted: `CLAUDE.md`
- Last verified against sources: 2026-05-23

## See Also

- [[tab-snooze:systems/extension-architecture]]
