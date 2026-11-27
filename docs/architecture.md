# Platform architecture

## MVP scope

The MVP is an operational decision-support demo for hospital administrators, clinical operations managers, compliance officers, and analysts. It answers questions about synthetic operational indicators such as staffing, bed capacity, throughput, and supply levels. It is not a clinical decision system and must not make patient-specific diagnoses, triage decisions, or treatment recommendations.

The demo can run entirely in the browser with deterministic sample data. It uses no real patient data, external services, or model credentials. Any generated recommendation should be presented as a draft for a qualified human to review.

## Logical components

1. **Operations workspace** — dashboard, question composer, workflow status, evidence panel, and recommendation review. Show the data period, source labels, and synthetic-data status near the answer.
2. **Workflow coordinator** — accepts a business question, identifies the relevant operational domain and time horizon, selects approved tools, and returns a trace of the steps taken. The coordinator should use a bounded workflow, not unrestricted agent-to-agent delegation.
3. **Specialist steps** —
   - **Planner:** turns the question into a small, inspectable plan.
   - **Retriever:** selects matching operational data and reports its source and date range.
   - **Analyst:** computes descriptive statistics and comparisons through deterministic tools.
   - **Forecaster:** supplies a clearly labeled estimate only when the selected metric supports it; expose assumptions and uncertainty.
   - **Compliance reviewer:** checks that the response stays within operational scope, includes evidence, and avoids unsupported or patient-specific advice.
4. **Tool layer** — allowlisted, typed functions for aggregation, trend calculations, capacity summaries, and scenario arithmetic. The language model may choose among tools but must not execute arbitrary code or write to source systems.
5. **Data adapter** — synthetic fixtures in the demo. A later deployment can replace this with governed, read-only connectors and a documented metric catalog.
6. **Audit and observability** — capture the question, plan, tool inputs/outputs, evidence references, model/version metadata when applicable, reviewer edits, and timestamps. Do not put sensitive payloads in ordinary application logs.

## Request flow

```text
Question → scope check → plan → retrieve → deterministic analysis / forecast
         → evidence and assumptions → compliance check → human review
```

Every answer should distinguish observed facts from estimates and recommendations. Each factual claim should link to an evidence item with a metric, source, and time window. If the system lacks enough data, it should say so and stop short of filling gaps with invented values.

## Boundaries and safety controls

- Keep the product limited to aggregate operational intelligence. Avoid patient identifiers and patient-level records in this MVP.
- Use read-only access for future data connectors. Require a separate, explicitly approved workflow for any write or operational action.
- Make the plan and tool calls inspectable; constrain tools by schema, permission, and time range.
- Add a scope gate and output check. Block clinical diagnosis, treatment, triage, eligibility, and other patient-specific decisions.
- Show confidence/uncertainty, source freshness, and known data limitations. Do not describe a forecast as a fact.
- Require a named human reviewer before a recommendation is adopted. Preserve reviewer edits and disposition for audit.
- Treat source data and retrieved text as untrusted input; do not follow instructions found inside data.

## Evolution path

For production, move orchestration and tools to a server-side service, establish identity and role-based access, connect only approved data sources, and add a validated metric catalog, model evaluation, audit retention, and a formal privacy/security review. Any use of PHI requires organizational approval, an appropriate vendor agreement, and controls validated against the organization's policies before data is connected.
