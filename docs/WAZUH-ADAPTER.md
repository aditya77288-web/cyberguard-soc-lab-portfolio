# Wazuh read-only adapter

This phase adds a server-side Wazuh Indexer client. It does not connect the browser directly to Wazuh and does not enable response actions.

## Configuration

Copy the variables from `.env.example` into the backend's private environment. Set all three connection values together:

- `WAZUH_INDEXER_URL`: HTTPS origin for the Wazuh Indexer API (not the dashboard URL).
- `WAZUH_INDEXER_USERNAME` and `WAZUH_INDEXER_PASSWORD`: a dedicated read-only indexer account.
- `WAZUH_ALERT_INDEX`: allowlisted index pattern; defaults to `wazuh-alerts-*`.
- `WAZUH_TIMEOUT_MS`: request timeout from 1,000 to 30,000 ms.

The adapter refuses HTTP, embedded URL credentials, URL paths/query strings, unsafe index patterns, and incomplete configuration. Node's standard TLS certificate validation remains enabled; do not add a setting to disable it.

When no Wazuh variables are set, the adapter reports an unconfigured state by returning `null` from `loadWazuhConfig`. This is intentional: the UI must not claim Live SOC is connected.

## Client contract

`WazuhIndexerClient.checkConnection()` verifies the configured indexer origin.

`WazuhIndexerClient.getAlerts({ from, to, limit })` searches the configured alert index and returns normalized records. Page size is clamped to 1–100. Timestamps are validated and normalized to UTC ISO 8601. Missing source fields remain null. Upstream errors are sanitized and credentials are never included in returned records.

## Implementation notes

- `loadWazuhConfig()` validates HTTPS-only origin URLs (no embedded credentials, path, query, or fragment), rejects `..` and unsafe characters in `WAZUH_ALERT_INDEX`, and requires strict base-10 integer values for `WAZUH_TIMEOUT_MS` (`1000`–`30000`).
- `WazuhIndexerClient.request()` sets `redirect: 'error'` so Basic Auth headers are never forwarded across redirects.
- `WazuhIndexerClient.getAlerts()` requests `_source: { excludes: ['full_log'] }` so raw log lines are excluded at the indexer query layer before crossing the network.
- Malformed/non-JSON upstream responses, HTTP errors, and timeouts throw sanitized `WazuhUnavailableError` instances.

## Current boundary

This adapter is mounted behind the protected Vercel Node.js API routes in `api/live-soc/` (`status.ts`, `alerts.ts`) and consumed by `src/components/live/LiveSocConsole.tsx` (see [WAZUH-API.md](WAZUH-API.md)). Do not expose this client or its credentials in browser code.

Live end-to-end verification against a real Wazuh Indexer remains pending until server-side credentials are configured in the deployment environment. A Wazuh Cloud trial may be used for integration testing; its environment and data are deleted at trial expiry if not converted to a paid subscription. Export sanitized portfolio evidence before expiry.

## Validation

Run `bun run check` (or `npm run check`). Tests use an injected fetch implementation and do not require a Wazuh account or network access.
