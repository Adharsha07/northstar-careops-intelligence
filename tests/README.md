# Reproducible QA suite

The unit suite uses Node's built-in test runner and the installed Vite runtime; it does not require a third-party test framework, live CMS access, or a running Ollama service.

Run it from the project root:

```sh
npm test
```

`workflow.test.mjs` covers the pinned CMS snapshot, public state filtering and source citations, annual-data caveats, synthetic staffing and named-unit questions, recommendation-to-evidence integrity, and clinical out-of-scope refusal. `brief-endpoint.test.mjs` covers the local brief handler with a mocked provider, including fail-closed error responses for model outage and invalid citations. `forecast.test.mjs` covers the demo OLS projection's math, prediction intervals, bounds, and invalid inputs.

For browser QA, run `npm run test:browser`. It builds the app, starts a Vite preview, and uses installed Chrome. If a compatible loopback Ollama model is available, the test attempts a live brief and validates its citations; an explicit model error must preserve the deterministic result. Without a model, it verifies the visible fallback. The test also checks browser-only saved-work persistence, Markdown export, and the New York/Texas public CMS comparison.
