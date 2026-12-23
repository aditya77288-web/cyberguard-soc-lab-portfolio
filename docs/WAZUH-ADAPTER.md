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

## Current boundary

This is the read-only data-access layer, not yet an HTTP route or a connected dashboard mode. Do not expose this client or its credentials in browser code. The next step is to mount authenticated backend routes and connect a Live/Simulation mode selector. A Wazuh Cloud trial may be used for integration testing; its environment and data are deleted at trial expiry if not converted to a paid subscription. Export sanitized portfolio evidence before expiry.

## Validation

Run `bun run test` and `bun run lint`. Tests use an injected fetch implementation and do not require a Wazuh account or network access.
