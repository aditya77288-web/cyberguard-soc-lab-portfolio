# CyberGuard SOC Lab — Application Threat Model

**Assessment type:** repository-level design review  
**Scope:** the client-side educational SOC simulation and its browser data flows  
**Status:** documented design assessment; not a penetration test, security certification, or production readiness attestation

## 1. System overview

CyberGuard SOC Lab is a React and TypeScript browser application. Its seeded telemetry, alert queue, detection rules, incidents, reports, data-source status, and analyst preferences are synthetic demonstration records. User changes are persisted in browser `localStorage`.

The application does not implement a production SIEM backend, user authentication, multi-tenant access control, live sensor ingestion, or real containment operations.

## 2. Assets to protect

| Asset | Why it matters |
|---|---|
| Imported backup JSON | Can contain malformed or attacker-controlled values that enter application state |
| Browser-local records | Preserve analyst notes, incident records, preferences, and synthetic evidence |
| Detection-rule definitions | Influence demonstration findings and ATT&CK coverage labels |
| Incident and report records | Must retain correct relationships and avoid fabricated evidence |
| CSV exports | May be opened in spreadsheet software and can carry formula-like cell values |
| Threat indicators | Should not cause accidental navigation or be misrepresented as verified intelligence |
| Application integrity | A malicious same-origin script could alter records or read localStorage |

## 3. Trust boundaries and data flows

1. **Seeded fixture to UI:** repository-defined demonstration data is loaded into React state.
2. **Browser storage to application state:** localStorage values are parsed and validated by domain utilities; corrupted records should fall back safely where implemented.
3. **Backup file to application state:** a user-selected JSON backup passes through JSON parsing, metadata/schema checks, and record-shape validation before import.
4. **Application state to CSV file:** event fields are converted to CSV cells and downloaded locally.
5. **Application state to report:** incident references are used to correlate alerts, events, indicators, detection rules, and ATT&CK techniques.
6. **Live SOC API boundary (opt-in):** When enabled, the analyst enters a runtime bearer token in `LiveSocConsole` (memory only) to query same-origin Vercel Node.js functions (`/api/live-soc/status`, `/api/live-soc/alerts`). Those functions authenticate the token, validate parameters, and query the configured Wazuh Indexer over HTTPS using server-side read-only credentials. Raw `full_log` is stripped before responding.
7. **External systems:** Simulation Mode uses no external feeds or sensors. Live SOC Mode connects solely to the server-configured Wazuh Indexer when explicitly enabled.

## 4. Threat scenarios and controls

| Threat scenario | Existing control or design decision | Residual risk / follow-up |
|---|---|---|
| Malformed JSON crashes import | JSON parsing is guarded and invalid syntax is rejected. | Continue testing malformed and deeply nested inputs. |
| Oversized backup consumes excessive parsing resources | `SettingsPage` rejects files above 5 MiB at the file-selection boundary before calling `FileReader.readAsText`, and `validateImportPayload` enforces a 5 Mi-character safety limit, prototype-pollution key rejection (`__proto__`, `constructor`, `prototype`), and a max nesting depth of 20 before validation. | Continue testing malformed and oversized inputs across browsers. |
| Unexpected record shapes corrupt state | Import validation checks required record fields, basic field types, unsafe keys, and nesting depth; utility tests cover malformed, incomplete, prototype-pollution, and deeply nested records. | Validation is not a complete runtime schema system for every nested optional field. |
| Spreadsheet formula injection through event exports | CSV cells beginning with `=`, `+`, `-`, `@`, tab, `\r`, or `\n` — or leading whitespace before formula characters — are prefixed with a single quote; quotes are escaped. | Spreadsheet products differ; exported files should still be treated as untrusted data. |
| Accidental opening of malicious indicators | Indicator presentation uses defanged values such as `hxxp://` and `[.]`. | Defanging reduces accidental clicks; it does not verify whether an indicator is malicious. |
| Incorrect detection claims from unsupported rule syntax | The local evaluator implements a documented subset and marks unsupported rule conditions rather than claiming full Sigma support. | It is not a complete Sigma backend and has no temporal correlation engine. |
| Incorrect incident evidence or relationships | Seeded incident references are checked against alert, event, IOC, rule, and ATT&CK fixtures by regression tests. | Synthetic fixture quality still requires review when new records are added. |
| Misleading response-action claims | The UI and documentation state that response playbooks are simulated and do not isolate hosts or change firewalls. | Keep this disclosure visible in screenshots, demos, and portfolio descriptions. |
| Browser storage is read or modified by same-origin script | Data is stored only under CyberGuard-specific localStorage keys; reset operations are scoped to those keys. | localStorage is not a secret store. Any successful same-origin script injection can generally access it. Do not store real credentials, production logs, or sensitive personal data. |
| User mistakes synthetic data for live monitoring | Simulation labels and repository disclosures identify the data and actions as synthetic. Live mode uses a separate UI and header/sidebar state and never renders fixtures. | Repeat the disclosure in every external portfolio summary and live demo. |
| Unauthorized Live SOC API access or token DoS | Routes require a 32+ character `WAZUH_API_ACCESS_TOKEN`, fail closed (`503`) when unset, compare UTF-8 byte lengths before `timingSafeEqual`, enforce `GET`-only (`Allow: GET`), and keep tokens in memory only. | Shared bearer tokens are not full user identity/SSO; keep Live SOC disabled on public deployments unless access is restricted. |
| Upstream error leakage or PII exposure from Wazuh | Server adapter enforces HTTPS-only origin, rejects `..`/unsafe index characters, strictly validates query params, sanitizes upstream/non-JSON/timeout errors, strips `full_log`, and sets `no-store, private`, `nosniff`, and `no-referrer` headers. | Define an explicit redaction policy before ever exposing raw log fields. |

## 5. Security-relevant implementation evidence

The following implementation areas support the controls above:

- `src/utils/settings.ts`: guarded JSON parsing, backup metadata/schema checks, record-shape validation, and the import payload length limit.
- `src/utils/events.ts`: CSV cell escaping and spreadsheet formula-prefix neutralization.
- `src/utils/threatIntel.ts`: indicator normalization, risk scoring, and defanged presentation.
- `src/utils/detectionEngine.ts`: deterministic local rule evaluation and safe handling of unsupported rule conditions.
- `src/utils/incidents.ts` and `src/utils/reports.ts`: incident lifecycle and report correlation logic.
- `src/utils/incidents.test.ts`: regression checks for seeded incident cross-record references and host consistency.
- `src/utils/wazuh.ts`: HTTPS-only Wazuh Indexer client, strict index/timeout/time-range validation, sanitized upstream/non-JSON/timeout error handling.
- `src/server/liveSocApi.ts` and `src/server/vercelLiveSocHandler.ts`: fail-closed bearer authentication (`timingSafeEqual` with UTF-8 byte-length check), `GET`-only enforcement, strict query-parameter validation, `fullLog` stripping, and defensive Vercel Node.js request/header parsing.
- `src/components/live/LiveSocConsole.tsx`: memory-only token handling, safe non-JSON error parsing, and zero fallback to simulation fixtures.
- `vercel.json`: SPA security headers (`X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`, `Permissions-Policy`) scoped to `/((?!api/).*)` so `/api/live-soc/*` preserves `Referrer-Policy: no-referrer`.
- `.github/workflows/ci.yml`: automated secret-hygiene check, tests, TypeScript checking, and production build via `bun run check`.

## 6. Recommended controls before any production expansion

If the project is extended beyond an educational client-side simulator:

1. Add an authenticated backend and enforce authorization server-side; never trust client-side role or status fields.
2. Treat browser storage as user-controlled input and validate every persisted record at the point of use.
3. Add an explicit maximum file size at the file-selection boundary, before reading the full backup into memory.
4. Add end-to-end tests for import, export, alert triage, incident creation, and report generation.
5. Define and test a Content Security Policy and other deployment security headers for the actual hosting platform.
6. Add a documented dependency vulnerability review process and retain CI evidence for each release.
7. Connect real sensors or threat-intelligence feeds only through separately tested, opt-in adapters with credentials held server-side.
8. Require explicit human confirmation for any future real containment integration and record its outcome from the control plane.

## 7. Verification status

The repository CI run for the current portfolio revision must pass the automated test suite, TypeScript check, and production build before merge. A successful CI run demonstrates only that those checks passed; it does not establish that the application is free of vulnerabilities.

This threat model is a living engineering document. Update it whenever the trust boundaries, import/export paths, storage model, external integrations, or response capabilities change.
