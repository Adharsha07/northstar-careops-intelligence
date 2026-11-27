import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { createRuntime } from "./vite-runtime.mjs";

let runtime;
let projectTrend;

before(async () => {
  runtime = await createRuntime();
  ({ projectTrend } = await runtime.load("/src/ml/forecast.ts"));
});

after(async () => {
  await runtime?.close();
});

const exactRisingTrend = [70, 72, 74, 76].map((value, index) => ({ period: `day-${index + 1}`, value }));

describe("transparent one-step trend projection", () => {
  it("fits an exact linear series and computes the prediction interval", () => {
    const result = projectTrend(exactRisingTrend);
    const expectedHalfWidth = 4.303 * 0.5;

    assert.equal(result.method, "ordinary least-squares linear trend");
    assert.equal(result.sampleSize, 4);
    assert.equal(result.intervalLevel, 0.95);
    assert.equal(result.slopePerPeriod, 2);
    assert.equal(result.estimate, 78);
    assert.equal(result.direction, "increasing");
    assert.ok(Math.abs(result.lowerBound - (78 - expectedHalfWidth)) < 1e-10);
    assert.ok(Math.abs(result.upperBound - (78 + expectedHalfWidth)) < 1e-10);
    assert.match(result.caveat, /not a validated capacity plan/i);
  });

  it("uses residual error and extrapolation leverage for a noisy trend", () => {
    const observations = [70, 72, 75, 76].map((value, index) => ({ period: `day-${index + 1}`, value }));
    const result = projectTrend(observations);
    const expectedHalfWidth = 4.303 * Math.sqrt(0.35) * Math.sqrt(2.5);

    assert.equal(result.slopePerPeriod, 2.1);
    assert.equal(result.estimate, 78.5);
    assert.ok(Math.abs(result.lowerBound - (78.5 - expectedHalfWidth)) < 1e-10);
    assert.ok(Math.abs(result.upperBound - (78.5 + expectedHalfWidth)) < 1e-10);
  });

  it("uses narrower two-sided intervals at lower requested levels", () => {
    const widths = [0.8, 0.9, 0.95].map((intervalLevel) => {
      const result = projectTrend(exactRisingTrend, { intervalLevel });
      return result.upperBound - result.lowerBound;
    });

    assert.ok(widths[0] < widths[1]);
    assert.ok(widths[1] < widths[2]);
  });

  it("clamps estimates and intervals to supplied domain bounds", () => {
    const upper = projectTrend([92, 96, 100].map((value, index) => ({ period: `day-${index}`, value })), { minimum: 0, maximum: 100 });
    const lower = projectTrend([3, 2, 1].map((value, index) => ({ period: `day-${index}`, value })), { minimum: 0, maximum: 100 });

    assert.equal(upper.estimate, 100);
    assert.ok(upper.lowerBound >= 0 && upper.upperBound <= 100);
    assert.equal(upper.upperBound, 100);
    assert.equal(lower.estimate, 0);
    assert.ok(lower.lowerBound >= 0 && lower.upperBound <= 100);
    assert.equal(lower.lowerBound, 0);
  });

  it("marks a flat series stable and still returns an interval", () => {
    const result = projectTrend([80, 80, 80].map((value, index) => ({ period: `day-${index}`, value })), { minimum: 0, maximum: 100 });

    assert.equal(result.direction, "stable");
    assert.equal(result.estimate, 80);
    assert.ok(result.lowerBound < result.estimate);
    assert.ok(result.upperBound > result.estimate);
  });

  it("rejects too few observations and malformed observation values", () => {
    assert.throws(() => projectTrend([{ period: "day-1", value: 70 }, { period: "day-2", value: 71 }]), /at least three/);
    assert.throws(() => projectTrend([{ period: "1", value: 70 }, { period: "2", value: Number.NaN }, { period: "3", value: 72 }]), /finite value/);
    assert.throws(() => projectTrend([{ period: "1", value: 70 }, { period: "  ", value: 71 }, { period: "3", value: 72 }]), /period label/);
  });

  it("rejects unsupported interval levels and invalid uncertainty/domain bounds", () => {
    assert.throws(() => projectTrend(exactRisingTrend, { intervalLevel: 0.85 }), /intervalLevel/);
    assert.throws(() => projectTrend(exactRisingTrend, { uncertaintyFloor: -1 }), /uncertaintyFloor/);
    assert.throws(() => projectTrend(exactRisingTrend, { minimum: 100, maximum: 0 }), /minimum cannot exceed maximum/);
    assert.throws(() => projectTrend(exactRisingTrend, { maximum: Number.POSITIVE_INFINITY }), /finite numbers/);
  });
});
