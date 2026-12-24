# Wazuh Live SOC API routes

The application exposes two same-origin Vercel Node.js functions:

- `GET /api/live-soc/status`
- `GET /api/live-soc/alerts?from=<ISO timestamp>&to=<ISO timestamp>&limit=25`

## Required environment variables

Configure these only in the server/deployment environment:

- `WAZUH_API_ACCESS_TOKEN`: unique random bearer secret, at least 32 characters.
- `WAZUH_INDEXER_URL`: HTTPS origin for the Wazuh Indexer API.
- `WAZUH_INDEXER_USERNAME` / `WAZUH_INDEXER_PASSWORD`: dedicated read-only indexer credentials.
- `WAZUH_ALERT_INDEX` and `WAZUH_TIMEOUT_MS`: optional query settings (`..` and unsupported characters are rejected).

Never prefix secrets with `VITE_`; Vite-prefixed variables are exposed to browser bundles. Never commit real values.

## Authentication

Both endpoints require `Authorization: Bearer <WAZUH_API_ACCESS_TOKEN>`. The token is compared using UTF-8 byte-length equality followed by Node's `crypto.timingSafeEqual` so multi-byte inputs cannot trigger a `RangeError`. The Live SOC console asks the analyst to supply the token at runtime. It remains in component memory only; it is not embedded in client code or saved to `localStorage`, `sessionStorage`, or cookies. Requests without a valid token are rejected with `401`.

## Responses and data handling

The status route checks the indexer connection and returns only configured/connected state and a timestamp. The alerts route strictly validates query parameters (single base-10 integer `limit` from `1` to `100`, no duplicate `from`/`to`/`limit` parameters, valid ISO timestamps with `from <= to`) and returns normalized Wazuh alert fields. Raw `full_log` / `fullLog` content is deliberately excluded because it can contain personal data.

All API responses—including error responses—send:

- `Cache-Control: no-store, private`
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: no-referrer`

Only `GET` is allowed; other methods return `405` with `Allow: GET`. There are no write operations or active-response actions. The endpoints never substitute synthetic fixtures when Wazuh is unavailable.

If the access token is absent or too short, the API is disabled (`503`). If Wazuh credentials are absent, status reports `configured: false` and `connected: false`. Invalid Wazuh configuration, upstream HTTP errors, timeouts, or non-JSON responses return sanitized `503` responses without upstream details.

## Live SOC interface

The application provides a Simulation / Live mode switch. Simulation remains the default. Live mode uses a dedicated read-only Wazuh console and displays only API-returned Wazuh records; it never falls back to simulation fixtures. If the API is disabled, unauthorized, or Wazuh is unavailable, the console displays an explicit unavailable/error state without claiming the API is configured when status could not be verified.

## Deployment and local testing

Vercel automatically maps TypeScript files in the root `api/` directory to Node.js functions. Because `package.json` uses `"type": "module"`, all server-runtime relative imports reachable from `api/` must include explicit `.js` extensions (otherwise Node.js 26 throws `ERR_MODULE_NOT_FOUND`).

Use the Vercel CLI's `vercel dev` to test functions locally; the Vite-only `bun run dev` script does not serve Vercel functions.

Before connecting a real Wazuh Cloud trial, configure the server environment variables in the Vercel project settings. Do not paste secrets into GitHub issues, pull requests, or chat.

## Security limitation

A bearer token entered by a user can be extracted from that user's browser session and is not a substitute for a proper user identity system. Use this only for a controlled academic demo with a private token, restrict who receives it, and rotate it after the trial. For a public portfolio, keep Live SOC disabled unless access is protected appropriately.

## SPA security headers (`vercel.json`)

The API routes emit `Cache-Control: no-store, private`, `X-Content-Type-Options: nosniff`, and `Referrer-Policy: no-referrer`. Static SPA responses (`/` and assets) receive `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`, and `Content-Security-Policy` (`default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'`) via `vercel.json` using `/((?!api/).*)` so API responses keep their stricter `no-referrer` policy.

Note: Serverless functions do not share in-memory rate-limit state across cold starts. Before enabling Live SOC on a public deployment, configure rate limiting via Vercel WAF / Firewall rules and restrict access appropriately.

## Troubleshooting

| Symptom | Likely Cause | Fix |
|---|---|---|
| `500 ERR_MODULE_NOT_FOUND` on Vercel | Relative server import missing `.js` extension under `"type": "module"` | Ensure all imports reachable from `api/` use explicit `.js` extensions (fixed in PR #15). |
| `503 Live SOC API is not enabled on this deployment.` | `WAZUH_API_ACCESS_TOKEN` is unset or shorter than 32 characters | Set a 32+ character random token in Vercel **Environment Variables** (never `VITE_`-prefixed) and redeploy. |
| `401 Unauthorized.` | Supplied runtime token does not match `WAZUH_API_ACCESS_TOKEN` | Re-enter the exact token for that deployment environment. |
| `200` with `configured: false, connected: false` | `WAZUH_INDEXER_URL`, `WAZUH_INDEXER_USERNAME`, or `WAZUH_INDEXER_PASSWORD` are unset | Configure all three read-only Wazuh Indexer variables together on the server. |
| `503 Wazuh configuration is invalid.` | Non-HTTPS URL, embedded path/credentials, `..` in `WAZUH_ALERT_INDEX`, or invalid `WAZUH_TIMEOUT_MS` | Use an exact `https://host:port` origin, safe index pattern, and base-10 integer timeout (`1000`–`30000`). |
| `503 Wazuh authentication or authorization failed.` | Indexer rejected Basic Auth or user lacks read permission on alert index | Verify the read-only Wazuh Indexer account and role mapping for `WAZUH_ALERT_INDEX`. |
| `503 Wazuh request timed out.` / `Could not connect to Wazuh.` | Network firewall, DNS, TLS certificate issue, or redirect returned by proxy | Confirm outbound HTTPS connectivity, valid TLS cert (no self-signed bypass), and no HTTP redirects (`redirect: 'error'`). |
| `400` on `/api/live-soc/alerts` | Non-integer/hex/duplicate `limit`, duplicate `from`/`to`, or `from > to` | Use a single base-10 `limit` (`1`–`100`) and valid ISO timestamps with `from <= to`. |

## Live Wazuh Verification Checklist (once credentials are configured)

1. Confirm the Wazuh agent is active and ingesting events (e.g., benign `whoami.exe` Sysmon Event ID 1).
2. Set the six server-side environment variables in Vercel (Preview first, then Production if approved).
3. Open **Live** mode, enter the runtime token, and verify `API configured: Yes` and `Indexer status: Connected`.
4. Confirm real Wazuh alerts appear with `SOURCE / WAZUH` and no `full_log` field is present in the API JSON.
5. Disconnect or temporarily invalidate credentials and confirm the console shows an unavailable/error state with **zero** mock fallback.
