import { hospitalSnapshot, operationalSources, type Department } from "../data/operations";
import type { Evidence, Recommendation, WorkflowIntent } from "./result";

export function observed(id: string, sourceId: string, title: string, value: string, context: string): Evidence {
  const source = operationalSources.find((entry) => entry.id === sourceId);
  if (!source) throw new Error(`Unknown operational source: ${sourceId}`);
  return { id, sourceId, title, value, context, sourceName: source.name, refreshedAt: source.refreshedAt, reportingPeriod: hospitalSnapshot.asOf };
}

function unitMeasures(unit: Department, intent: WorkflowIntent): Evidence[] {
  const read = (key: string, source: string, title: string, value: string, detail: string) =>
    observed(`ev-${unit.id}-${key}`, source, `${unit.name} ${title}`, value, detail);
  const capacity = () => read("occupancy", "src-census", "occupancy", `${unit.occupancyRate}%`, `${unit.occupiedBeds} occupied of ${unit.staffedBeds} staffed beds`);
  const availability = () => read("unoccupied", "src-census", "unoccupied staffed beds", String(unit.staffedBeds - unit.occupiedBeds), "Staffed beds less occupied beds in the snapshot");
  const coverage = () => read("coverage", "src-staffing", "scheduled nurse coverage", `${unit.nurseCoveragePct}%`, "Scheduled coverage reported by this unit");
  if (intent === "staffing") return [coverage()];
  if (intent === "surgery") {
    if (unit.orUtilizationPct <= 0) return [];
    return [read("or", "src-or", "scheduled OR utilization", `${unit.orUtilizationPct}%`, "Share of scheduled operating room time")];
  }
  if (intent === "patient-flow" && unit.id === "emergency") {
    return [
      read("wait", "src-edflow", "median wait", `${unit.medianEdWaitMinutes} min`, "Current reporting window"),
      read("boarders", "src-edflow", "boarders", String(unit.edBoarders), "Aggregate count in the ED awaiting an inpatient bed"),
    ];
  }
  if (intent === "patient-flow") return [
    read("discharges", "src-census", "expected discharges", String(unit.expectedDischarges), `${unit.dischargesToday} completed at the snapshot time`),
    read("stay", "src-census", "average length of stay", `${unit.avgLengthOfStayDays} days`, "Average across the unit reporting window"),
  ];
  return intent === "overview" ? [capacity(), availability(), coverage()] : [capacity(), availability()];
}

export function analyzeUnits(units: Department[], intent: WorkflowIntent, question: string) {
  const requested = /\b(average|length of stay)\b/i.test(question) && /stay/i.test(question) ? "stay"
    : /\b(unoccupied|free|open|available)\b/i.test(question) ? "unoccupied"
    : /\b(boarder\w*|boarding)\b/i.test(question) ? "boarders" : undefined;
  const evidence = units.flatMap((unit) => unitMeasures(unit, intent));
  const observations = units.map((unit) => {
    const measures = evidence.filter((item) => item.id.startsWith(`ev-${unit.id}-`));
    const main = measures.find((item) => requested && item.id.endsWith(`-${requested}`)) ?? measures[0];
    return main ? `${main.title} is ${main.value} (${main.context}).` : `${unit.name} has no entry for this measure.`;
  });
  const owner = { capacity: "Bed management", staffing: "Staffing office", "patient-flow": "Patient flow team", surgery: "Perioperative operations", overview: "Unit operations", benchmarking: "Operations analyst" }[intent];
  const recommendations: Recommendation[] = evidence.length ? [{
    id: "rec-unit-review",
    title: `Review the ${intent === "overview" ? "unit snapshot" : intent.replace("-", " ")} figures with ${owner.toLowerCase()}`,
    rationale: `Confirm the reporting time and the local operating context for ${units.map((unit) => unit.name).join(" and ")} before acting on this snapshot.`,
    priority: "Monitor", owner, evidenceIds: evidence.map((item) => item.id),
    expectedImpact: "A review grounded in the requested units", humanReview: true,
  }] : [];
  return { answer: observations.join(" "), evidence, recommendations };
}
