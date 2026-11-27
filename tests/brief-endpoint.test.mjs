import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { after, before, describe, it } from "node:test";

let createBriefHandler;
let validateBriefRequest;
let validateRankedOutput;
let requestBody;

const providerOutput = {
  evidenceIds: ["ev-utilization", "ev-bed-days"],
  recommendationIds: ["rec-peer-review"],
  reviewQuestion: {
    text: "Which utilization assumptions should be reviewed?",
    evidenceId: "ev-utilization",
    templateId: "review-context",
  },
};

before(async () => {
  ({ createBriefHandler, validateBriefRequest, validateRankedOutput } = await import("../server/brief-plugin.mjs"));
  requestBody = {
    sourceLabel: "CMS Hospital Provider Cost Report",
    reportingPeriod: "FY 2024; facility periods vary",
    question: "Compare annual bed utilization in NY.",
    evidence: [
      {
        id: "ev-utilization",
        title: "Annual bed utilization",
        value: "76.4%",
        context: "Annual adult and pediatric inpatient days divided by available bed days.",
        sourceName: "CMS Hospital Provider Cost Report",
        sourceUrl: "https://data.cms.gov/provider-compliance/cost-reports/hospital-provider-cost-report",
        reportingPeriod: "2024 file; latest report per provider",
      },
      {
        id: "ev-bed-days",
        title: "Available bed days",
        value: "2,400,000",
        context: "Annual facility-level available bed days.",
        sourceName: "CMS Hospital Provider Cost Report",
        sourceUrl: "https://data.cms.gov/provider-compliance/cost-reports/hospital-provider-cost-report",
      },
    ],
    recommendations: [
      { id: "rec-peer-review", title: "Validate the peer group before comparing facilities" },
    ],
  };
});

function mockResponse(value, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => value };
}

async function postBrief({ fetchImpl, env = { NORTHSTAR_MODEL: "mock-model" }, timeoutMs }, body = requestBody) {
  const request = Readable.from([Buffer.from(JSON.stringify(body))]);
  request.url = "/api/brief";
  request.method = "POST";
  request.headers = { "content-type": "application/json" };
  const response = {
    statusCode: 200,
    headers: {},
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    end(value) { this.body = value; },
  };
  await createBriefHandler({ fetchImpl, env, timeoutMs })(request, response);
  return { status: response.statusCode, headers: response.headers, body: JSON.parse(response.body) };
}

describe("local generative brief endpoint", () => {
  it("validates and minimizes an evidence-backed brief request", () => {
    const normalized = validateBriefRequest(requestBody);
    assert.equal(normalized.evidence.length, 2);
    assert.equal(normalized.evidence[0].id, "ev-utilization");
    assert.equal(normalized.evidence[0].sourceUrl, requestBody.evidence[0].sourceUrl);
    assert.throws(() => validateBriefRequest({ ...requestBody, evidence: [] }), { code: "INVALID_REQUEST" });
  });

  it("rejects model citations outside the request allowlist", () => {
    assert.throws(() => validateRankedOutput({
      ...providerOutput,
      evidenceIds: ["invented-source"],
      reviewQuestion: { text: "Which utilization assumption should be reviewed?", evidenceId: "invented-source", templateId: "review-context" },
    }, validateBriefRequest(requestBody)), { code: "OLLAMA_INVALID_OUTPUT" });
  });

  it("returns a composed briefing with canonical values and citations when the mocked model is valid", async () => {
    const seen = [];
    const result = await postBrief({
      fetchImpl: async (url, init) => {
        seen.push({ url: String(url), init });
        if (String(url).endsWith("/api/tags")) {
          return mockResponse({ models: [{ name: "mock-model", size: 1000, details: { family: "mock", parameter_size: "3B" } }] });
        }
        return mockResponse({ message: { content: JSON.stringify(providerOutput) } });
      },
    });

    assert.equal(result.status, 200);
    assert.equal(result.body.ok, true);
    assert.equal(result.body.provider, "ollama");
    assert.equal(result.body.model, "mock-model");
    assert.match(result.body.briefing, /Annual bed utilization: 76\.4%/);
    assert.match(result.body.briefing, /CMS Hospital Provider Cost Report/);
    assert.deepEqual(result.body.rankedEvidenceIds, providerOutput.evidenceIds);
    assert.equal(result.body.reviewQuestion.evidenceId, "ev-utilization");
    assert.equal(seen.length, 2);
    assert.match(seen[0].url, /127\.0\.0\.1:11434\/api\/tags$/);
    assert.match(seen[1].url, /127\.0\.0\.1:11434\/api\/chat$/);
    const sent = JSON.parse(seen[1].init.body);
    assert.equal(sent.model, "mock-model");
    assert.equal(sent.stream, false);
    assert.equal(sent.options.temperature, 0);
    assert.equal(sent.messages[0].role, "system");
    assert.equal(sent.messages[1].role, "user");
    assert.equal(result.body.reviewQuestion.method, "model-written");
  });

  it("returns an explicit unavailable fallback when the local model is offline", async () => {
    const result = await postBrief({ fetchImpl: async () => { throw new TypeError("connection refused"); } });
    assert.equal(result.status, 503);
    assert.equal(result.body.ok, false);
    assert.equal(result.body.error.code, "OLLAMA_UNAVAILABLE");
    assert.equal("briefing" in result.body, false);
  });

  it("returns an explicit invalid-output fallback when the model invents evidence IDs", async () => {
    const invalid = {
      ...providerOutput,
      evidenceIds: ["fabricated-evidence"],
      reviewQuestion: { text: "Which utilization assumption should be reviewed?", evidenceId: "fabricated-evidence", templateId: "review-context" },
    };
    const result = await postBrief({
      fetchImpl: async (url) => String(url).endsWith("/api/tags")
        ? mockResponse({ models: [{ name: "mock-model", size: 1000, details: { family: "mock", parameter_size: "3B" } }] })
        : mockResponse({ message: { content: JSON.stringify(invalid) } }),
    });
    assert.equal(result.status, 502);
    assert.equal(result.body.ok, false);
    assert.equal(result.body.error.code, "OLLAMA_INVALID_OUTPUT");
    assert.equal("briefing" in result.body, false);
  });
});
