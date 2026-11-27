# Deployment and reliability

## Demo deployment

The initial demo is a static frontend backed by bundled synthetic fixtures and deterministic browser-side calculations. It requires no database, secrets, external API, or real healthcare data. Deploy it to a static hosting environment that supports HTTPS, restrict write access to the release pipeline, and label the interface as a synthetic-data demonstration. Avoid collecting user questions in analytics or logs unless this behavior is disclosed and approved.

## Production shape

```text
Staff browser
  → authenticated web app
  → server-side workflow API
      → policy and scope checks
      → approved model endpoint (if used)
      → allowlisted analytics tools
      → read-only governed data services
  → audit / metrics / alerting
```

Keep model credentials and data credentials on the server. Separate development, staging, and production environments. Use private networking for data services where available, and block outbound destinations by default. The browser should receive only the minimum data needed for the current view.

## Production readiness checklist

- **Identity and access:** enterprise SSO, least-privilege roles, short-lived service credentials, periodic access review, and prompt access revocation.
- **Data protection:** data classification, minimum necessary fields, encryption in transit and at rest, approved retention/deletion schedules, and secrets management. Do not use production data in development.
- **Healthcare/privacy review:** have privacy, security, compliance, and operational owners approve each data flow. Confirm contractual/vendor requirements before sending any PHI to a model provider. Keep the MVP synthetic until those approvals are complete.
- **Application security:** threat model prompt injection and data exfiltration; validate inputs and tool outputs; enforce tool allowlists and row/time limits; rate-limit requests; scan dependencies and build artifacts.
- **Auditability:** record actor, request ID, plan, tool names, data source/version, model/version, citations, review disposition, and timing. Store audit records with access controls and retention policy; avoid duplicating sensitive data into logs.
- **Reliability:** timeouts and bounded retries, graceful fallback when model or data services are unavailable, idempotent read operations, health checks, and tested restore procedures.
- **Monitoring:** track latency, failures, tool errors, stale data, unsupported-answer rates, reviewer overrides, and access anomalies. Alert on service health and unusual access, not on patient-level content.
- **Validation and change control:** evaluate representative operational questions, evidence correctness, scope adherence, subgroup impacts where relevant, and forecast error before release and after material changes. Version prompts, tools, metrics, and models; support rollback.
- **Human oversight:** label recommendations as suggestions, show evidence and assumptions, and require an accountable human to review before operational use. Record adoption or rejection and the reason where policy permits.

## Release stages

1. **Prototype:** synthetic data only; no authentication claims, external connectors, or real-world recommendations.
2. **Internal pilot:** approved non-sensitive or de-identified operational data, restricted users, read-only access, documented metrics, and active review by operations, security, and privacy owners.
3. **Production:** proceed only after the organization approves the data flows, security controls, model/vendor terms, evaluation results, support ownership, and incident response process. Introduce PHI only if separately approved and necessary for the defined use case.

This document is an implementation guide, not a compliance certification. The deployment owner should map controls to the organization's current policies and applicable requirements before launch.
