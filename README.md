# Northstar CareOps Intelligence

Northstar is a local prototype for healthcare operations decision support. It has separate **Operating Teams** and **Status Team** dashboards, a deterministic question workflow, an optional local AI evidence brief, and annual CMS hospital benchmarks.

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
