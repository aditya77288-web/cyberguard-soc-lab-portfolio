# Analyst Walkthrough: Encoded PowerShell Investigation

> **Training scenario only.** Every record in this walkthrough is a synthetic fixture in CyberGuard SOC Lab. It is not evidence of a real intrusion, live endpoint telemetry, a real threat-intelligence match, or a real containment action.

## Scenario objective

Demonstrate how a SOC analyst can move from a high-priority alert to event validation, detection-rule review, ATT&CK mapping, incident documentation, and a response plan.

| Field | Seeded record |
|---|---|
| Incident | `INC-2026-089` — Suspicious Encoded PowerShell Execution on Workstation |
| Alert | `ALT-2026-101` — Critical, escalated |
| Event | `EVT-90412` — Sysmon process-creation fixture |
| Host | `lab-workstation-01` |
| User | `LAB\\alice.admin` |
| Detection rule | `SIG-2026-010` |
| ATT&CK technique | [T1059.001 — PowerShell](https://attack.mitre.org/techniques/T1059/001/) |
| Incident state | Investigating |
| Evidence timestamps | 31 October 2026, UTC (synthetic) |

## 1. Alert triage

Open **Security Alerts** and locate `ALT-2026-101`.

The seeded alert is marked Critical and Escalated. It identifies `lab-workstation-01`, the account `LAB\\alice.admin`, and a suspicious encoded PowerShell command using a WebClient download pattern.

**Analyst interpretation:** encoded PowerShell and hidden-window execution are suspicious behaviours, but they are not sufficient by themselves to prove compromise. Establish process ancestry, command-line context, user activity, change approvals, script content, and corroborating network or endpoint records.

## 2. Event inspection

Open **Event Explorer** and inspect `EVT-90412`.

The synthetic event records:

- Source: Sysmon, process-creation event (Event ID 1 in the demonstration payload).
- Process: `powershell.exe`.
- Command-line indicators: `-NoP`, `-NonI`, `-W Hidden`, and `-Enc`.
- User: `LAB\\alice.admin`.
- Host: `lab-workstation-01`.
- Network context: TCP destination port 443.

The event and alert reference one another. Their host, user, timestamp, and event identifiers are aligned in the fixture set.

**Important:** the event's `Blocked` action is a synthetic field. It does not mean CyberGuard blocked traffic on a real firewall or endpoint.

## 3. Detection engineering review

Open **Sigma Detection Rules** and inspect `SIG-2026-010`, *PowerShell Download and Execution via Encoded Command*.

The enabled demonstration rule checks the event's `details.commandLine` field for both:

1. `powershell.exe`
2. `-enc`

The local evaluator supports a documented subset of Sigma-like structured matching and Boolean conditions. It is not a full Sigma backend or a replacement for a production SIEM rule engine.

**False-positive considerations:** legitimate software deployment, endpoint-management tools, and approved administrative scripts may use encoded PowerShell. An analyst should validate parent process, signer, script content, execution context, and approved change activity before escalating beyond the training scenario.

## 4. MITRE ATT&CK mapping

The incident maps to [T1059.001 — PowerShell](https://attack.mitre.org/techniques/T1059/001/), under the **Execution** tactic.

The project uses a curated ATT&CK demonstration subset. The coverage label describes the relationship between this fixture, its enabled demonstration rule, and the selected technique; it is not a measurement of an organisation's real defensive coverage.

## 5. Incident casework

Open **Incident Response** and locate `INC-2026-089`.

The case links to the same alert, event, host, detection rule, and ATT&CK technique. Its evidence repository contains:

- The synthetic encoded PowerShell command.
- The domain `evil-update-mirror.example.com` extracted from the demonstration command.

That domain uses the reserved `.example.com` namespace and is not represented as a verified malicious domain. The incident intentionally has **no linked IOC catalogue record**: the curated IOC dataset does not contain a matching entry. This avoids presenting an unsupported threat-intelligence match.

The incident remains in **Investigating**. The analyst notes that memory acquisition was requested and the response plan includes a DNS sinkhole action.

## 6. Response planning and reporting

The case contains two recorded response actions:

- Capture a memory image of the PowerShell process.
- Block the destination domain using the lab DNS sinkhole.

Both actions are explicitly simulated. They do not acquire memory, modify DNS, isolate a host, or change network controls.

Open **Incident Reports** to generate a structured investigation report from the case. Review the source records, findings, ATT&CK mapping, response notes, and recommendations before treating the report as complete.

## Analyst decision checklist

- [ ] Confirm the alert and linked event refer to the same host and activity.
- [ ] Review the full command line and process ancestry.
- [ ] Validate whether encoded PowerShell use is authorised.
- [ ] Correlate endpoint and network evidence before deciding scope.
- [ ] Map the observed behaviour to the relevant ATT&CK technique.
- [ ] Record evidence provenance and distinguish observed facts from hypotheses.
- [ ] Do not claim an IOC match when the curated dataset has no matching record.
- [ ] Record containment as a proposed or simulated action unless a real control confirms execution.
- [ ] Document residual uncertainty and follow-up requirements.

## What this project demonstrates

- Alert triage and analyst assignment.
- Event inspection and cross-record correlation.
- Rule logic review and false-positive reasoning.
- ATT&CK technique mapping.
- Incident evidence, timeline, and report workflows.
- Explicit treatment of synthetic data and simulated response actions.

## What it does not demonstrate

- Live Sysmon or Windows event ingestion.
- Real-time endpoint detection or response.
- Production Sigma compatibility or full ATT&CK coverage.
- External threat-intelligence verification for the extracted domain.
- Real memory acquisition, DNS sinkholing, host isolation, or firewall changes.
- Operation of a production SOC or enterprise SIEM.

## Reproduce the walkthrough

1. Clone the repository and install dependencies:

   ```bash
   git clone https://github.com/aditya77288-web/cyberguard-soc-lab-portfolio.git
   cd cyberguard-soc-lab-portfolio
   bun install --frozen-lockfile
   ```

2. Start the development server:

   ```bash
   bun run dev
   ```

3. Open `http://localhost:3000` and follow the module sequence above.

4. Run the automated checks:

   ```bash
   bun run test
   bun run lint
   bun run build
   ```

The application persists analyst changes in browser-local storage. Use the Settings module's reset controls to restore the seeded demonstration data when repeating the walkthrough.
