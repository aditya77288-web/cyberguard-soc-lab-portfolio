# Wazuh Live SOC API routes

The application exposes two same-origin Vercel Node.js functions:

- `GET /api/live-soc/status`
- `GET /api/live-soc/alerts?from=<ISO timestamp>&to=<ISO timestamp>&limit=25`

## Required environment variables

Configure these only in the server/deployment environment:

- `WAZUH_API_ACCESS_TOKEN`: unique random bearer secret, at least 32 characters.
- `WAZUH_INDEXER_URL`: HTTPS origin for the Wazuh Indexer API.
- `WAZUH_INDEXER_USERNAME` / `WAZUH_INDEXER_PASSWORD`: dedicated read-only indexer credentials.
- `WAZUH_ALERT_INDEX` and `WAZUH_TIMEOUT_MS`: optional query settings.

Never prefix secrets with `VITE_`; Vite-prefixed variables are exposed to browser bundles. Never commit real values.

## Authentication

Both endpoints require `Authorization: Bearer <WAZUH_API_ACCESS_TOKEN>`. The token is compared using Node's constant-time comparison function. The Live SOC console asks the analyst to supply the token at runtime. It remains in component memory only; it is not embedded in client code or saved to localStorage or sessionStorage. Requests without a valid token are rejected.

## Responses and data handling

The status route checks the indexer connection and returns only configured/connected state and a timestamp. The alerts route validates query parameters, caps page size at 100, and returns normalized Wazuh alert fields. Raw `full_log` content is deliberately excluded because it can contain personal data.

Both endpoints send `Cache-Control: no-store`. Only GET is allowed. There are no write operations or active-response actions. The endpoints never substitute synthetic fixtures when Wazuh is unavailable.

If the access token is absent or too short, the API is disabled. If Wazuh credentials are absent, status reports `configured: false` and `connected: false`. An unavailable indexer returns a service-unavailable response.

## Live SOC interface

The application provides a Simulation / Live mode switch. Simulation remains the default. Live mode uses a dedicated read-only Wazuh console and displays only API-returned Wazuh records; it never falls back to simulation fixtures. If the API is disabled or Wazuh is unavailable, the console displays an explicit unavailable state.

## Deployment and local testing

Vercel automatically maps TypeScript files in the root `api/` directory to Node.js functions. Use the Vercel CLI's `vercel dev` to test functions locally; the Vite-only `bun run dev` script does not serve Vercel functions.

Before connecting a real Wazuh Cloud trial, configure the server environment variables in the Vercel project settings. Do not paste secrets into GitHub issues, pull requests, or chat.

## Security limitation

A bearer token entered by a user can be extracted from that user's browser session and is not a substitute for a proper user identity system. Use this only for a controlled academic demo with a private token, restrict who receives it, and rotate it after the trial. For a public portfolio, keep Live SOC disabled unless access is protected appropriately.
