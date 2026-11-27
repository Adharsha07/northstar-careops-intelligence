/**
 * Transparent one-step linear trend projection for aggregate operational metrics.
 * Assumes evenly spaced observations and intentionally avoids external dependencies.
 * This is a demo heuristic, not a validated operational forecasting model.
 */

export type TrendObservation = {
  period: string;
  value: number;
};

export type TrendForecastOptions = {
  /** Approximate two-sided prediction interval coverage. Defaults to 95%. */
  intervalLevel?: 0.8 | 0.9 | 0.95;
  /** Avoids zero-width intervals for very smooth/small samples. Defaults to 0.5 metric units. */
  uncertaintyFloor?: number;
  /** Optional domain constraints, e.g. 0 and 100 for percentages. */
  minimum?: number;
  maximum?: number;
};

export type TrendForecast = {
  nextPeriod: string;
  estimate: number;
  lowerBound: number;
  upperBound: number;
  intervalLevel: number;
  direction: "increasing" | "decreasing" | "stable";
  slopePerPeriod: number;
  sampleSize: number;
  method: "ordinary least-squares linear trend";
  caveat: string;
};

const CAVEAT =
  "Simple one-step projection from aggregate history. It assumes evenly spaced periods, ignores seasonality and operational changes, and is not a validated capacity plan; review the source data and use human judgment.";

const T_CRITICAL: Record<number, { 0.8: number; 0.9: number; 0.95: number }> = {
  1: { 0.8: 3.078, 0.9: 6.314, 0.95: 12.706 },
  2: { 0.8: 1.886, 0.9: 2.92, 0.95: 4.303 },
  3: { 0.8: 1.638, 0.9: 2.353, 0.95: 3.182 },
  4: { 0.8: 1.533, 0.9: 2.132, 0.95: 2.776 },
  5: { 0.8: 1.476, 0.9: 2.015, 0.95: 2.571 },
  6: { 0.8: 1.44, 0.9: 1.943, 0.95: 2.447 },
  7: { 0.8: 1.415, 0.9: 1.895, 0.95: 2.365 },
  8: { 0.8: 1.397, 0.9: 1.86, 0.95: 2.306 },
  9: { 0.8: 1.383, 0.9: 1.833, 0.95: 2.262 },
  10: { 0.8: 1.372, 0.9: 1.812, 0.95: 2.228 },
  11: { 0.8: 1.363, 0.9: 1.796, 0.95: 2.201 },
  12: { 0.8: 1.356, 0.9: 1.782, 0.95: 2.179 },
  13: { 0.8: 1.35, 0.9: 1.771, 0.95: 2.16 },
  14: { 0.8: 1.345, 0.9: 1.761, 0.95: 2.145 },
  15: { 0.8: 1.341, 0.9: 1.753, 0.95: 2.131 },
  16: { 0.8: 1.337, 0.9: 1.746, 0.95: 2.12 },
  17: { 0.8: 1.333, 0.9: 1.74, 0.95: 2.11 },
  18: { 0.8: 1.33, 0.9: 1.734, 0.95: 2.101 },
  19: { 0.8: 1.328, 0.9: 1.729, 0.95: 2.093 },
  20: { 0.8: 1.325, 0.9: 1.725, 0.95: 2.086 },
  21: { 0.8: 1.323, 0.9: 1.721, 0.95: 2.08 },
  22: { 0.8: 1.321, 0.9: 1.717, 0.95: 2.074 },
  23: { 0.8: 1.319, 0.9: 1.714, 0.95: 2.069 },
  24: { 0.8: 1.318, 0.9: 1.711, 0.95: 2.064 },
  25: { 0.8: 1.316, 0.9: 1.708, 0.95: 2.06 },
  26: { 0.8: 1.315, 0.9: 1.706, 0.95: 2.056 },
  27: { 0.8: 1.314, 0.9: 1.703, 0.95: 2.052 },
  28: { 0.8: 1.313, 0.9: 1.701, 0.95: 2.048 },
  29: { 0.8: 1.311, 0.9: 1.699, 0.95: 2.045 },
  30: { 0.8: 1.31, 0.9: 1.697, 0.95: 2.042 },
};

/**
 * Fits a straight line to the observations and projects one evenly spaced period.
 * At least three finite observations are required. Values are not rounded so the
 * caller can format them consistently with the metric's unit.
 */
export function projectTrend(
  observations: TrendObservation[],
  options: TrendForecastOptions = {},
): TrendForecast {
  if (!Array.isArray(observations) || observations.length < 3) {
    throw new Error("A trend projection needs at least three observations.");
  }
  if (observations.some((item) => !item || typeof item.period !== "string" || !item.period.trim() || !Number.isFinite(item.value))) {
    throw new Error("Each observation needs a period label and a finite value.");
  }

  const intervalLevel = options.intervalLevel ?? 0.95;
  const uncertaintyFloor = options.uncertaintyFloor ?? 0.5;
  if (![0.8, 0.9, 0.95].includes(intervalLevel)) {
    throw new Error("intervalLevel must be 0.8, 0.9, or 0.95.");
  }
  if (uncertaintyFloor < 0 || !Number.isFinite(uncertaintyFloor)) {
    throw new Error("uncertaintyFloor must be a finite, non-negative number.");
  }
  if ((options.minimum !== undefined && !Number.isFinite(options.minimum)) ||
      (options.maximum !== undefined && !Number.isFinite(options.maximum))) {
    throw new Error("minimum and maximum must be finite numbers when supplied.");
  }
  if (options.minimum !== undefined && options.maximum !== undefined && options.minimum > options.maximum) {
    throw new Error("minimum cannot exceed maximum.");
  }

  const n = observations.length;
  const xMean = (n - 1) / 2;
  const yMean = observations.reduce((sum, item) => sum + item.value, 0) / n;
  let sxx = 0;
  let sxy = 0;

  observations.forEach(({ value }, index) => {
    const dx = index - xMean;
    sxx += dx * dx;
    sxy += dx * (value - yMean);
  });

  const slopePerPeriod = sxy / sxx;
  const intercept = yMean - slopePerPeriod * xMean;
  const nextX = n;
  const rawEstimate = intercept + slopePerPeriod * nextX;

  const residualSumSquares = observations.reduce((sum, { value }, index) => {
    const residual = value - (intercept + slopePerPeriod * index);
    return sum + residual * residual;
  }, 0);
  const residualStandardError = Math.sqrt(residualSumSquares / (n - 2));
  const predictionStandardError = residualStandardError * Math.sqrt(1 + 1 / n + (nextX - xMean) ** 2 / sxx);
  const degreesOfFreedom = n - 2;
  const confidence = intervalLevel as 0.8 | 0.9 | 0.95;
  const tValue = T_CRITICAL[degreesOfFreedom]?.[confidence] ?? (confidence === 0.95 ? 1.96 : confidence === 0.9 ? 1.645 : 1.282);
  const halfWidth = tValue * Math.max(predictionStandardError, uncertaintyFloor);

  const clamp = (value: number) => {
    if (options.minimum !== undefined) value = Math.max(options.minimum, value);
    if (options.maximum !== undefined) value = Math.min(options.maximum, value);
    return value;
  };
  const estimate = clamp(rawEstimate);
  const lowerBound = Math.min(estimate, clamp(rawEstimate - halfWidth));
  const upperBound = Math.max(estimate, clamp(rawEstimate + halfWidth));
  const direction = Math.abs(slopePerPeriod) < 1e-9 ? "stable" : slopePerPeriod > 0 ? "increasing" : "decreasing";

  return {
    nextPeriod: "Next period",
    estimate,
    lowerBound,
    upperBound,
    intervalLevel,
    direction,
    slopePerPeriod,
    sampleSize: n,
    method: "ordinary least-squares linear trend",
    caveat: CAVEAT,
  };
}
