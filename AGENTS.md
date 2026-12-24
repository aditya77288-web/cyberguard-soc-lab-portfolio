# AGENTS.md — CyberGuard SOC Lab Engineering Guidelines

This file documents the repository architecture, security invariants, validation commands, and workflow rules for contributors and automated coding agents working in `cyberguard-soc-lab-portfolio`.

## 1. Project Overview & Architecture

CyberGuard SOC Lab is an educational Security Operations Center (SOC) dashboard and academic portfolio project (React 19, TypeScript 7, Vite 8, Tailwind CSS v4, Node.js/Vercel serverless API).

The application has **two strictly separated modes**:

1. **Simulation Mode (default)** — Client-side educational SOC workflow simulator across 10 modules (`src/components/*`), backed by synthetic fixtures in `src/data/` and versioned `localStorage` namespaces (`cyberguard_soc_*`).
2. **Live SOC Mode (opt-in, read-only)** — Dedicated `src/components/live/LiveSocConsole.tsx` view backed by protected same-origin Vercel Node.js API routes:
   - `api/live-soc/status.ts` → `src/server/vercelLiveSocHandler.ts` → `src/server/liveSocApi.ts` → `src/utils/wazuh.ts`
   - `api/live-soc/alerts.ts` → `src/server/vercelLiveSocHandler.ts` → `src/server/liveSocApi.ts` → `src/utils/wazuh.ts`

### Key Paths
- `api/live-soc/` — Vercel Node.js serverless entrypoints (`(req, res)` handlers).
- `src/server/` — Server-side request adapter, auth/validation handler, and API tests.
- `src/utils/wazuh.ts` — Read-only Wazuh Indexer HTTPS client and normalizer.
- `src/components/live/LiveSocConsole.tsx` — Read-only Live SOC UI (in-memory token only).
- `src/utils/` — Pure domain utilities and `node:test` unit tests for all 10 SOC modules.
- `src/data/` — Synthetic fixtures for Simulation Mode only.
- `docs/` — Threat model, architecture, API reference, adapter contract, walkthrough, and case study.
- `.github/workflows/ci.yml` — CI running frozen Bun install, secret hygiene checks, and `bun run check`.
- `vercel.json` — SPA security headers scoped to `/((?!api/).*)` (preserves `/api/live-soc/*` stricter `no-referrer`).

## 2. Mode Separation Rules (Mandatory)

- **Simulation Mode**
  - All seeded metrics, logs, alerts, IOCs, incidents, and response playbooks are synthetic and must remain clearly labeled as simulated.
  - Never present simulated fixtures or actions as real telemetry or real containment.
- **Live SOC Mode**
  - Must display **only** genuine Wazuh Indexer responses returned by `/api/live-soc/*`.
  - Must **never** fall back to mock fixtures or merge live records into `localStorage`.
  - Must remain strictly **read-only** (`GET` routes only; no active response actions).
  - Must display clear disconnected, unconfigured, unauthorized, and empty states.
  - Switching tabs in the sidebar from Live mode must clearly switch back to Simulation mode.

## 3. Coding & TypeScript Conventions

- **Package manager & lockfile:** `bun.lock` is the authoritative lockfile validated in CI (`bun install --frozen-lockfile`). Do not commit `package-lock.json` or modify dependency ranges in `package.json` without regenerating `bun.lock`.
  - Known note: `package.json` lists `esbuild: ^0.25.0` while `vite@8.4.5` declares `peerOptional esbuild@"^0.27.0 || ^0.28.0"`. Keep `esbuild` synchronized with `bun.lock` when updating via Bun.
- **Node.js ESM imports:** Because `package.json` sets `"type": "module"`, all server-runtime relative imports reachable from `api/` (`api/live-soc/*.ts`, `src/server/vercelLiveSocHandler.ts`, `src/server/liveSocApi.ts`) **must** use explicit `.js` extensions (e.g., `../utils/wazuh.js`). Extensionless imports crash on Vercel Node.js 26 with `ERR_MODULE_NOT_FOUND`.
- **Vercel serverless signature:** Files under `api/` must export a default Node.js `(req, res)` handler function, not a Fetch-style `{ fetch(request) }` object.
- **TypeScript standards:** Keep `tsc --noEmit` passing cleanly (`npm run lint` / `bun run lint`). Do not suppress errors with `@ts-ignore` or broaden types to bypass failures.
- **React & accessibility:** Keep UI text rendered safely by React (never `dangerouslySetInnerHTML`), use semantic elements (`<form>`, `<button type="button">`, `role="alert"`, `aria-pressed`), and preserve dark/light theme parity.

## 4. Security Requirements (Mandatory)

- **Credentials & secrets:**
  - Keep `WAZUH_API_ACCESS_TOKEN`, `WAZUH_INDEXER_URL`, `WAZUH_INDEXER_USERNAME`, and `WAZUH_INDEXER_PASSWORD` strictly in server-side environment variables.
  - Never prefix secrets with `VITE_`.
  - Never commit `.env` files, API keys, tokens, or passwords.
  - Never store the Live SOC bearer token in `localStorage`, `sessionStorage`, or cookies; keep it in React component memory only.
  - Never ask users to paste secrets into chat, issues, or pull requests.
- **API security:**
  - Enforce `GET`-only methods and return `405` with `Allow: GET` for all other methods.
  - Require a server-configured `WAZUH_API_ACCESS_TOKEN` of at least 32 characters; fail closed (`503`) when disabled.
  - Validate bearer tokens using UTF-8 byte-length equality followed by `crypto.timingSafeEqual` (prevents `RangeError` on multi-byte input).
  - Strictly validate query parameters (`limit` single base-10 integer 1–100; no duplicate `from`/`to`/`limit`; valid ISO timestamps with `from <= to`).
  - Keep `WAZUH_INDEXER_URL` HTTPS-only with no embedded credentials/path/query/fragment; keep TLS verification enabled and enforce `redirect: 'error'` so Basic Auth headers are never forwarded across redirects.
  - Reject path-traversal sequences (`..`) and unsupported characters in `WAZUH_ALERT_INDEX`; require strict base-10 integers for `WAZUH_TIMEOUT_MS` (`1000`–`30000`).
  - Exclude `full_log` at the indexer query layer (`_source: { excludes: ['full_log'] }`) **and** strip `fullLog` / `full_log` before returning public API responses until a reviewed redaction policy exists.
  - Always send `Cache-Control: no-store, private`, `X-Content-Type-Options: nosniff`, and `Referrer-Policy: no-referrer` on API responses (including errors).
  - Sanitize upstream errors; never leak credentials, upstream bodies, or stack traces.
- **Client-side safety:**
  - Preserve CSV formula-injection neutralization (including leading whitespace/newline before formula chars) in `src/utils/events.ts`.
  - Preserve indicator defanging in `src/utils/threatIntel.ts`.
  - Preserve pre-read 5 MiB file-size guard in `SettingsPage.tsx`, payload size bounds, prototype-pollution key rejection, nesting depth limit (20), and record schema validation in `src/utils/settings.ts`.
  - Keep `AbortController` request cancellation and runtime payload type guards in `src/components/live/LiveSocConsole.tsx`.
- **Prohibited actions:**
  - No endpoint isolation, process termination, firewall modification, credential revocation, or destructive incident-response actions.

## 5. Testing & Validation

Use the single combined validation command:

```bash
# With Bun (authoritative CI runtime)
bun run check

# Or with npm
npm run check
```

Individual scripts:
- `npm test` / `bun run test` — Runs `tsx --test src/utils/*.test.ts src/server/*.test.ts` (`node:test`).
- `npm run lint` / `bun run lint` — Runs `tsc --noEmit`.
- `npm run build` / `bun run build` — Runs `vite build`.

Every security fix or API behavior change must include regression tests covering the failure mode (e.g., missing/invalid/multi-byte bearer token, disallowed HTTP methods, invalid/duplicate query parameters, missing/invalid Wazuh config, upstream failures/non-JSON/timeouts, empty responses, `fullLog` redaction, no mock fallback, security headers).

## 6. Git, Pull Requests & Deployment Rules

- **Never commit directly to `main`.** Always work on a dedicated feature branch.
- **Never force-push** or **delete branches** without explicit user approval.
- **Never merge pull requests** without explicit user authorization.
- **Never bypass CI checks** or create duplicate PRs for existing open work.
- Preserve uncommitted user changes.
- Preview deployments on Vercel may be used to verify serverless routes and headers. **Do not modify production deployment settings, purchase paid services, or invent environment variables without explicit user approval.**

## 7. Documentation Standards

Keep documentation honest, precise, and synchronized with the actual implementation:
- Update `docs/WAZUH-API.md` when API routes, headers, validation, or auth behavior change.
- Update `docs/THREAT-MODEL.md` when trust boundaries, data flows, or controls change.
- Update `README.md` and `docs/CASE_STUDY.md` only with verified counts and behavior (no invented metrics or test results).
