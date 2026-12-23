# Wazuh Live SOC Integration — Phase 1 Architecture

**Status:** Partially implemented — Phase 3 (read-only Wazuh indexer adapter & protected Vercel API routes) and Phase 4 (separate Live SOC UI mode) are implemented in code and covered by automated unit/integration tests. Live connection to a real Wazuh Indexer awaits server-side environment configuration and endpoint enrollment (Phases 1–2 & 5).

## 1. Objective

Add a genuine, read-only Wazuh telemetry path to CyberGuard SOC Lab while retaining the existing educational simulation as a separate, fully usable mode.

The application must never label synthetic fixtures as live telemetry. A live-mode badge is permitted only when the backend has successfully authenticated to Wazuh and completed a successful data query.

## 2. Existing application boundary

The current application is a React 19 + TypeScript + Vite client. Its SOC records are seeded from local mock-data modules and analyst state is persisted in browser localStorage. The current README correctly describes the application as a simulation.

The first integration must not replace or silently reinterpret those fixtures. Existing simulation workflows, local persistence, backup/import, and tests remain supported.

## 3. Proposed architecture

```text
Windows 11 lab endpoint
  ├─ Windows Security Event Log
  └─ Sysmon Operational channel
           |
           v
     Wazuh Agent
       (TLS/authenticated agent channel)
           |
           v
  Wazuh Manager  ---> Wazuh Indexer
                            |
                            | HTTPS, read-only query
                            v
                   CyberGuard backend
                   (Express API / adapter)
                            |
                            | normalized, validated JSON
                            v
                   React SOC dashboard
                   Live SOC Mode

React SOC dashboard <----> existing mock fixtures/localStorage
                   Simulation Mode
```

Wazuh's central platform consists of the manager, indexer, and dashboard, with an agent installed on each monitored endpoint. The manager processes and forwards events; the indexer stores/searches events and findings. The Wazuh manager API is for management operations such as agent administration. Event and finding searches should use the Wazuh indexer API.

## 4. Deployment recommendation

Do not install the complete Wazuh stack on the user's 8 GB Windows laptop as the default plan. Wazuh's current all-in-one quickstart lists 4 vCPU, 8 GB RAM, and 120 GB storage for a 1–25 agent deployment (90-day retention assumptions). That allocation is for the Wazuh server itself, not a comfortable shared workload alongside Windows and development tools.

Preferred lab layout:
- Keep the Windows laptop as the monitored endpoint and development machine.
- Run the Wazuh central components on a separate Linux VM or cloud server that meets the current Wazuh requirements.
- Install the Wazuh agent on the Windows endpoint.
- Keep the CyberGuard backend on the development machine initially, connecting to the Wazuh indexer over HTTPS through a restricted network path.
- Do not expose Wazuh management or indexer ports publicly. Use a private network/VPN or tightly restricted firewall rules.

Before provisioning, confirm current Wazuh version, supported Linux distribution, server resources, storage, firewall rules, and the user's hosting budget. Do not assume a free cloud VM will meet the requirements.

## 5. Telemetry collection

Initial scope is Windows endpoint telemetry only:
- Windows Security, Application, and System event channels (Wazuh agent defaults must be checked against the installed version/configuration).
- Sysmon Operational event channel, explicitly configured in the Wazuh agent.
- First validation event: launch the benign Windows `whoami.exe` process and confirm the corresponding Sysmon event appears in Wazuh.

Sysmon installation/configuration and agent configuration must be performed only on the user's own lab endpoint, with administrator consent. No malware or destructive attack simulation is required.

## 6. Backend/API boundary

The browser must never connect directly to Wazuh or receive Wazuh credentials.

Proposed initial backend endpoints:
- `GET /api/live-soc/status` — connection state, last successful check, configured Wazuh target label; never return secrets.
- `GET /api/live-soc/alerts?from=&to=&limit=&cursor=` — normalized alert/finding records from an allowlisted Wazuh index/data stream.
- `GET /api/live-soc/events?from=&to=&limit=&cursor=` — normalized event records, only if raw event indexing is enabled and available.

Implementation constraints:
- Keep Wazuh base URL, username/password or service credentials, CA certificate settings, and index names in server-side environment variables.
- Use HTTPS and certificate validation; never disable TLS verification to make a connection work.
- Use a least-privilege, read-only Wazuh indexer identity for search. Do not use the Wazuh manager API for event search.
- Enforce server-side time-range limits, maximum page size, query allowlists, request timeouts, and safe error responses.
- Never return credentials, authorization headers, internal stack traces, or unrestricted raw backend responses.
- Validate and normalize upstream records before returning them to the client.
- Do not add response/containment controls in this phase. The first integration is read-only.

## 7. Data normalization

Create a separate Wazuh adapter rather than changing the existing mock data model in-place. Map only fields actually present in Wazuh responses.

Initial normalized fields:
- stable source record ID (or deterministic fallback)
- source = `wazuh`
- observed timestamp (UTC ISO 8601)
- agent ID and agent name, when present
- rule ID, rule description, and rule level, when present
- event channel/provider and event ID, when present
- host and process details, when present
- MITRE technique identifiers, when present
- original Wazuh document retained only in a controlled backend/debug context, not blindly rendered as trusted HTML

Missing fields remain null/omitted; never invent values. Preserve the source severity/rule level and document the mapping to CyberGuard severity rather than implying the two scales are identical.

## 8. Mode separation and UI behavior

- Add an explicit mode selector: Simulation Mode / Live SOC Mode.
- Simulation Mode continues to use the current fixtures and localStorage state.
- Live SOC Mode reads only from the backend API and displays connection/last-refresh status.
- If the Wazuh backend is unconfigured, unreachable, unauthenticated, or returns invalid data, show a clear unavailable/error state. Never fall back to mock records while the UI says Live.
- Keep simulated response playbooks disabled or clearly labeled as simulations. No endpoint isolation, process termination, or firewall changes are included in this integration.
- Do not merge live records into mock localStorage datasets.

## 9. Security and privacy requirements

- Secrets exist only in backend environment variables or a secret manager; commit only a redacted `.env.example`.
- Restrict inbound Wazuh ports to the required endpoint/server addresses. Use private networking where possible.
- Enforce TLS certificate validation between CyberGuard backend and Wazuh.
- Use read-only indexer permissions; no write, detector administration, agent management, or active-response permissions.
- Avoid logging sensitive event payloads or credentials. Apply retention and redaction to application logs.
- Treat event fields, process command lines, hostnames, and other telemetry as untrusted text. Render as text, not HTML.
- Document that this is a single-endpoint academic lab, not a production SOC.

## 10. Delivery phases

1. **Architecture and deployment:** approve hosting approach; deploy supported Wazuh central components; record version and health.
2. **Endpoint telemetry:** enroll Windows agent; enable Sysmon event-channel collection; verify benign process telemetry.
3. **Read-only backend adapter:** configure server-side credentials; query Wazuh indexer; validate and normalize results.
4. **Live dashboard mode:** mode selector, status/error states, alert/event views; preserve Simulation Mode.
5. **Evidence and documentation:** tests, screenshots, sample redacted records, setup guide, limitations, and updated case study.

## 11. Acceptance criteria for the first working live slice

- A Wazuh agent for the lab Windows endpoint is shown active in Wazuh.
- A benign `whoami.exe` execution creates a Sysmon event visible in Wazuh.
- CyberGuard backend retrieves that record through the read-only indexer API over validated HTTPS.
- Backend returns a validated normalized record without exposing credentials.
- Live SOC Mode displays the real record and clearly identifies its Wazuh source.
- Disconnecting Wazuh produces an unavailable state, not mock data.
- Simulation Mode remains unchanged and all existing tests pass.
- Automated tests cover adapter normalization, missing fields, malformed upstream payloads, pagination/limits, auth failure, timeout, and no-live-fallback behavior.

## 12. Official references

- [Wazuh architecture](https://documentation.wazuh.com/current/getting-started/architecture.html)
- [Wazuh components](https://documentation.wazuh.com/current/getting-started/components/index.html)
- [Wazuh quickstart and hardware requirements](https://documentation.wazuh.com/current/quickstart.html)
- [Monitoring Sysmon events on Windows](https://documentation.wazuh.com/current/user-manual/capabilities/log-data-collection/use-cases.html)
- [Wazuh indexer API](https://documentation.wazuh.com/current/user-manual/indexer-api/index.html)
- [Wazuh manager API](https://documentation.wazuh.com/current/user-manual/api/)

**Version note:** Wazuh documentation and supported installation details change. Re-check the official current-version guides immediately before installation.
