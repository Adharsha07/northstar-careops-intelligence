# Northstar CareOps Intelligence

Northstar is a local prototype for healthcare operations decision support. It has separate **Operating Teams** and **Status Team** dashboards, a deterministic question workflow, an optional local AI evidence brief, and annual CMS hospital benchmarks.

## Architecture and flow

### Architecture diagram

This diagram shows the parts of the app and how data moves between them. The app runs in the browser. Only the optional AI brief goes through the local Vite server, and only the data refresh script talks to CMS ahead of time.

```mermaid
flowchart TB
    subgraph Data["Data sources"]
        CMSAPI["CMS public data API<br/>data.cms.gov"]
        REFRESH["refresh-cms-cost-report.mjs<br/>npm run data:refresh"]
        CMSJSON[("cms-hospital-cost-reports.json<br/>bundled 2024 CMS snapshot")]
        OPS[("operations.ts<br/>synthetic hospital snapshot")]
    end

    subgraph UI["Browser interface, React"]
        APP["App.tsx<br/>Overview, question box, data source switch"]
        TEAMS["TeamDashboards.tsx<br/>Operating teams and Status team"]
        STORE[("localStorage<br/>saved work")]
        MD["Markdown report<br/>exportReport"]
    end

    subgraph Engine["Workflow engine, runs in the browser"]
        PLAN["planning.ts<br/>scope gate and intent routing"]
        WF["workflow.ts<br/>runWorkflow"]
        UNIT["unit-analysis.ts<br/>measures for named units"]
        FC["forecast.ts<br/>projectTrend, next-day occupancy"]
        PUB["public-benchmarks.ts<br/>runPublicWorkflow"]
        RES["result.ts<br/>completeWorkflow or stoppedWorkflow"]
    end

    subgraph Brief["Optional AI brief"]
        BC["briefClient.ts<br/>requestBrief"]
        PLUG["brief-plugin.mjs<br/>POST /api/brief in the Vite server"]
        OLL["Ollama on loopback<br/>local text model"]
    end

    CMSAPI --> REFRESH
    REFRESH -- "writes" --> CMSJSON
    TEAMS -- "onAsk question" --> APP
    APP -- "Synthetic mode" --> WF
    APP -- "Public CMS mode" --> PUB
    WF --> PLAN
    PUB --> PLAN
    OPS --> WF
    CMSJSON -- "lazy load" --> PUB
    CMSAPI -. "download only if the JSON is missing" .-> PUB
    WF --> UNIT
    WF --> FC
    WF --> RES
    PUB --> RES
    RES -- "WorkflowResult" --> APP
    APP -- "Draft AI brief" --> BC
    BC -- "question and evidence IDs" --> PLUG
    PLUG -- "IDs as enums, temperature 0" --> OLL
    OLL -- "ranked IDs" --> PLUG
    PLUG -- "validated brief or error code" --> BC
    APP --> STORE
    APP --> MD
```

A question comes from the Overview screen or from a team card and goes to one of two engine functions: `runWorkflow` for the synthetic hospital in `operations.ts`, or `runPublicWorkflow` for the bundled CMS cost report file. Both pass the scope gate in `planning.ts` first, compute every number in plain TypeScript, and hand the result to `result.ts`, which adds the five-step trace. The CMS file is refreshed offline by a Node script, and the app only downloads from CMS at run time if the bundled file is missing. The AI brief is a separate, optional path: the Vite plugin sends the evidence IDs to a local Ollama model, which may only rank them.

### Step-by-step flow

This flowchart follows one question from the moment it is asked to the saved or exported result.

```mermaid
flowchart TD
    S(["Start: user asks a question"])
    SCOPE{"Scope gate passes<br/>for the chosen source?"}
    STOP["stoppedWorkflow<br/>explains the limit and a next step"]
    MODE{"Which data source?"}
    MEAS["Pick intent and units,<br/>compute measures from the snapshot"]
    FCQ{"Capacity or overview question?"}
    FCST["Fit next-day occupancy<br/>with a 90 percent interval"]
    PCHK{"One year, at most four regions,<br/>no facility ranking?"}
    LOAD{"CMS snapshot loaded<br/>with matching reports?"}
    STATS["Median or mean per region,<br/>latest report per provider"]
    CITE{"Every review prompt<br/>cites real evidence?"}
    ERR["Error notice, no answer shown"]
    SHOW["Show answer, evidence,<br/>caveats and five-step trace"]
    BRIEFQ{"User asks for the AI brief?"}
    OLLQ{"Ollama reachable and<br/>its output passes validation?"}
    GQ{"Model-written question<br/>grounded in the evidence?"}
    TPL["Use a fixed server template<br/>for the review question"]
    BRIEF["Show ranked brief<br/>as a draft for human review"]
    E(["End: save in the browser<br/>or export Markdown"])

    S --> SCOPE
    SCOPE -- "no" --> STOP
    SCOPE -- "yes" --> MODE
    MODE -- "Synthetic" --> MEAS
    MODE -- "Public CMS" --> PCHK
    MEAS --> FCQ
    FCQ -- "yes" --> FCST
    FCQ -- "no" --> CITE
    FCST --> CITE
    PCHK -- "no" --> STOP
    PCHK -- "yes" --> LOAD
    LOAD -- "no" --> STOP
    LOAD -- "yes" --> STATS
    STATS --> CITE
    CITE -- "no" --> ERR
    CITE -- "yes" --> SHOW
    SHOW --> BRIEFQ
    BRIEFQ -- "no" --> E
    BRIEFQ -- "yes" --> OLLQ
    OLLQ -- "no, show the error code" --> E
    OLLQ -- "yes" --> GQ
    GQ -- "yes" --> BRIEF
    GQ -- "no" --> TPL
    TPL --> BRIEF
    BRIEF --> E
```

The first decision is the scope gate: clinical or patient-specific questions, and questions the chosen source cannot answer, stop early with a plain explanation instead of a guess. In Public CMS mode there are extra stops for several years, more than four regions, ranking requests, or a missing snapshot. Before any answer is shown, `completeWorkflow` checks that every draft review prompt cites evidence that exists, and throws instead of returning an answer that fails. The AI brief only runs on an answered result, and if the model writes a review question that is not grounded in the evidence, the server swaps in a fixed template.

## Run locally

```sh
npm install
npm run dev
```

Open the URL printed by Vite (normally `http://localhost:5173`). The app works without a model. For the optional AI brief, install Ollama and a local text model, then start Ollama before using **Draft AI brief**. The Vite server calls Ollama on loopback; the browser sends only the current question, selected aggregate evidence, and existing review prompts. To pin a locally installed model, set `NORTHSTAR_MODEL` in the environment before starting Vite.

## Checks

```sh
npm test
npm run build
npm run test:browser
```

The browser check uses an installed Chrome executable. It exercises the app through a Vite preview, checks the optional live model when available, and verifies saved work, Markdown export, and a public CMS comparison.

## Data

- **Synthetic mode** is a fictional aggregate hospital snapshot for the interactive dashboard and operational questions.
- **Public CMS mode** uses a bundled 2024 Hospital Provider Cost Report snapshot for annual provider-level comparisons. These values describe fiscal report periods and are not live census or staffing data.
- **No patient records** are included. Patient-specific clinical questions are outside the workflow's scope.

CMS data provenance, fields, and refresh procedure are in [docs/data-sources.md](docs/data-sources.md). The architecture and deployment boundaries are in [docs/architecture.md](docs/architecture.md) and [docs/deployment.md](docs/deployment.md).

## Current limits

This is a demo, not a production hospital system. Authentication, live hospital integrations, persistent server-side audit storage, and hosted deployment have not been added. The AI brief is optional and remains a draft for human review. It does not determine the factual values; deterministic workflows compute those from the selected data source.
