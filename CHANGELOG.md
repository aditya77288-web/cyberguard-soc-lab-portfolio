# Changelog

All notable changes to CyberGuard SOC Lab are documented in this file.

## Unreleased

### Added
- `public/favicon.svg` and `<link rel="icon">` in `index.html`.
- `Content-Security-Policy` header in `vercel.json` (scoped to `/((?!api/).*)` so `/api/live-soc/*` preserves `Referrer-Policy: no-referrer`).
- `Escape`-key closing hook (`src/hooks/useEscapeKey.ts`) wired into the remaining 8 modals (all 15 modals now support `role="dialog"` and `Escape`).
- Keyboard skip-to-main-content link in `src/App.tsx`.
- Live SOC Console time-range (`1h`, `24h`, `7d`, `all`), max-records (`10`, `25`, `50`, `100`), search, minimum rule-level filter, expandable alert detail view, and lazy-loading.
- `.github/dependabot.yml`, `CONTRIBUTING.md`, and `CHANGELOG.md`.

### Changed
- Removed unused dependencies (`express`, `@types/express`, `dotenv`, `motion`, `autoprefixer`) and dead `src/utils/themeClasses.ts`; regenerated `bun.lock`.
- Replaced all 19 explicit `any` usages in `src/` with explicit types and declared `"strict": true` in `tsconfig.json`.
- Made `package.json` `clean` script cross-platform using Node.js `fs.rmSync`.
- Updated `README.md`, `docs/CASE_STUDY.md`, `docs/soc-lab-architecture.mmd`, and `docs/soc-lab-architecture.svg` to match the current workbench palette, test count, and Live SOC architecture.

## [1.10.0] — PR #15 (2026-12-24)

### Added
- Separate read-only **Wazuh Live SOC Mode** UI (`src/components/live/LiveSocConsole.tsx`) with Simulation / Live mode switch and memory-only bearer token handling.
- Vercel Node.js serverless adapter (`src/server/vercelLiveSocHandler.ts`) with explicit `.js` ESM imports resolving production `ERR_MODULE_NOT_FOUND` crashes.
- `AGENTS.md`, `npm run check` / `bun run check`, CI secret-hygiene scan, and `vercel.json` SPA security headers.

### Security
- Fixed multi-byte UTF-8 `RangeError` DoS in `isValidLiveApiToken` by comparing UTF-8 byte lengths before `crypto.timingSafeEqual`.
- Enforced strict base-10 integer & duplicate-parameter validation on `/api/live-soc/alerts` and `Allow: GET` on `405` responses.
- Enforced `redirect: 'error'`, `_source.excludes: ['full_log']`, strict `WAZUH_TIMEOUT_MS` parsing, and `..` rejection in `src/utils/wazuh.ts`.
- Added pre-read 5 MiB file-size guard in `SettingsPage.tsx`, prototype-pollution key rejection, and max nesting depth (`20`) in `validateImportPayload`.
- Hardened CSV formula-injection neutralization for `\n` and leading whitespace before formula characters.
- Aligned `esbuild` to `^0.28.0` for Vite 8 compatibility and regenerated `bun.lock`.
