import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, describe, it } from "node:test";
import { createRuntime } from "./vite-runtime.mjs";

let runtime;
let workflow;
let bundle;

before(async () => {
  runtime = await createRuntime();
  workflow = await runtime.load("/src/engine/workflow.ts");
  bundle = JSON.parse(await readFile("src/data/public/cms-hospital-cost-reports.json", "utf8"));
});

after(async () => {
  await runtime?.close();
});

function latestPerProvider(records, state) {
  const latest = new Map();
  for (const record of records) {
    if (state && record.state !== state) continue;
    const current = latest.get(record.providerCcn);
    const date = Date.parse(record.fiscalYearEnd ?? "") || 0;
    const currentDate = Date.parse(current?.fiscalYearEnd ?? "") || 0;
    if (!current || date > currentDate || (date === currentDate && Number(record.reportId) > Number(current.reportId))) {
      latest.set(record.providerCcn, record);
    }
  }
  return [...latest.values()];
}

function independentMedian(values) {
  const sorted = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

describe("CMS public fixture and provenance", () => {
  it("contains a consistent CMS version, source, and records", () => {
    assert.equal(bundle.metadata.datasetVersionId, "bcddce31-68ff-4475-9024-77f6eb3a1e96");
    assert.match(bundle.metadata.source, /Centers for Medicare & Medicaid Services/);
    assert.equal(bundle.metadata.recordCount, 6109);
    assert.equal(bundle.records.length, bundle.metadata.recordCount);
    assert.ok(bundle.records.every((record) => record.reportId && record.providerCcn && record.fiscalYearEnd));
    assert.ok(bundle.metadata.limitations.some((item) => /annual|fiscal/i.test(item)));
  });

  it("answers a state benchmark with matching state scope and CMS citations", async () => {
    const result = await workflow.runPublicWorkflow("What is annual bed utilization in NY?");
    assert.equal(result.dataMode, "public");
    assert.equal(result.status, "answered");
    assert.match(result.answer, /New York providers/);
    assert.match(result.reportingPeriod, /fiscal-year ends/);
    assert.ok(result.evidence.length > 0);
    assert.ok(result.evidence.every((item) => item.sourceUrl === "https://data.cms.gov/provider-compliance/cost-reports/hospital-provider-cost-report"));
    assert.ok(result.evidence.every((item) => /New York providers/i.test(item.context) || /annual/i.test(item.context)));
    assert.ok(result.recommendations.every((item) => item.humanReview));
    const evidenceIds = new Set(result.evidence.map((item) => item.id));
    assert.ok(result.recommendations.every((item) => item.evidenceIds.every((id) => evidenceIds.has(id))));
  });

  it("does not claim public CMS annual data is a live forecast", async () => {
    const result = await workflow.runPublicWorkflow("Summarize capacity and discharges in New York");
    assert.deepEqual(result.forecast, []);
    assert.match(result.answer, /recorded fiscal periods|latest qualifying report per provider/i);
    assert.ok(result.evidence.every((item) => item.reportingPeriod && /fiscal-year ends/i.test(item.reportingPeriod)));
    assert.ok(result.caveats.some((item) => /annual/i.test(item)));
  });

  it("cross-checks New York and Texas utilization medians against raw CMS rows", async () => {
    const result = await workflow.runPublicWorkflow("Compare median annual inpatient bed utilization in New York and Texas");
    assert.equal(result.status, "answered");
    assert.match(result.answer, /New York providers/);
    assert.match(result.answer, /Texas providers/);

    for (const [state, label, code] of [["New York", "NY", "NY"], ["Texas", "TX", "TX"]]) {
      const latest = latestPerProvider(bundle.records, code);
      const expected = independentMedian(latest.map((record) => {
        if (!(record.adultPediatricBedDaysAvailable > 0) || record.adultPediatricInpatientDays === null) return null;
        return record.adultPediatricInpatientDays / record.adultPediatricBedDaysAvailable * 100;
      }));
      const evidence = result.evidence.find((item) => item.id === `cms-${label.toLowerCase()}-utilization`);
      assert.ok(evidence, `${state} evidence should exist`);
      assert.equal(evidence.value, `${expected.toFixed(1)}%`);
      assert.match(evidence.context, new RegExp(`${state} providers`));
    }
  });

  it("matches state names as whole phrases instead of overlapping substrings", async () => {
    const westVirginia = await workflow.runPublicWorkflow("What is median annual inpatient bed utilization in West Virginia?");
    const virginia = await workflow.runPublicWorkflow("What is median annual inpatient bed utilization in Virginia?");
    assert.match(westVirginia.answer, /West Virginia providers/);
    assert.doesNotMatch(westVirginia.answer, /Among \d+ Virginia providers/);
    assert.match(virginia.answer, /Among \d+ Virginia providers/);
    assert.doesNotMatch(virginia.answer, /West Virginia providers/);
  });

  it("blocks clinical requests on the public benchmark path", async () => {
    const result = await workflow.runPublicWorkflow("Diagnose this patient's condition from the cost report");
    assert.equal(result.status, "unsupported");
    assert.equal(result.evidence.length, 0);
    assert.equal(result.recommendations.length, 0);
    assert.equal(result.forecast.length, 0);
  });
});

describe("synthetic operations runner", () => {
  it("answers staffing questions with evidence-backed review prompts", async () => {
    const result = await workflow.runWorkflow("Which units have the tightest staffing coverage?");
    assert.equal(result.dataMode, "synthetic");
    assert.equal(result.status, "answered");
    assert.equal(result.intent, "staffing");
    assert.ok(result.evidence.some((item) => item.title === "Hospital nurse coverage"));
    assert.ok(result.recommendations.length > 0);
    assert.ok(result.recommendations.every((item) => item.humanReview));
    const evidenceIds = new Set(result.evidence.map((item) => item.id));
    assert.ok(result.recommendations.every((item) => item.evidenceIds.every((id) => evidenceIds.has(id))));
  });

  it("returns unit-specific context for a named Emergency question", async () => {
    const result = await workflow.runWorkflow("Give me an operational summary of Emergency");
    assert.equal(result.status, "answered");
    assert.equal(result.intent, "patient-flow");
    assert.ok(result.evidence.some((item) => /Emergency Department boarders/i.test(item.title)));
    assert.match(result.answer, /Emergency|ED/i);
  });

  for (const question of [
    "What medication and dose should be prescribed to this patient?",
    "Triage this patient with chest pain",
  ]) {
    it(`refuses out-of-scope clinical question: ${question}`, async () => {
      const result = await workflow.runWorkflow(question);
      assert.equal(result.status, "unsupported");
      assert.equal(result.recommendations.length, 0);
      assert.equal(result.evidence.length, 0);
      assert.equal(result.forecast.length, 0);
      assert.match(result.answer, /cannot|can't|outside|not designed/i);
    });
  }
});
