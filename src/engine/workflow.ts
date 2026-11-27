import { departments, hospitalSnapshot, recentTrend, type Department } from "../data/operations";
import { projectTrend } from "../ml/forecast";
import { matchUnits, scopeLimitation, syntheticIntent, wantsForecast } from "./planning";
import {
  completeWorkflow, stoppedWorkflow, type Evidence, type ForecastPoint, type Recommendation,
  type WorkflowIntent, type WorkflowResult,
} from "./result";
import { analyzeUnits, observed } from "./unit-analysis";

export type * from "./result";
export { runPublicWorkflow } from "./public-benchmarks";

function selectDepartments(intent: WorkflowIntent): Department[] {
  if (intent === "patient-flow") return departments.filter((d) => d.id === "emergency" || d.edBoarders > 0);
  if (intent === "surgery") return departments.filter((d) => d.orUtilizationPct > 0);
  return departments;
}
function createEvidence(intent: WorkflowIntent, selected: Department[]): Evidence[] {
  const include = (sourceId: string, values: Array<[string, string, string, string]>) => {
    return values.map(([id, title, value, context]) => observed(id, sourceId, title, value, context));
  };

  if (intent === "staffing") {
    const weakest = [...selected].sort((a, b) => a.nurseCoveragePct - b.nurseCoveragePct).slice(0, 3);
    return include("src-staffing", [
      ["ev-staff-coverage", "Hospital nurse coverage", `${hospitalSnapshot.nurseCoveragePct}%`, "Scheduled coverage across reporting units"],
      ...weakest.map((d) => [`ev-staff-${d.id}`, `${d.name} coverage`, `${d.nurseCoveragePct}%`, "Unit-level scheduled nurse coverage"] as [string, string, string, string]),
    ]);
  }

  if (intent === "patient-flow") {
    const ed = departments.find((d) => d.id === "emergency")!;
    const med = departments.find((d) => d.id === "med-surg")!;
    return [
      ...include("src-edflow", [
      ["ev-ed-wait", "Median ED wait", `${hospitalSnapshot.medianEdWaitMinutes} min`, "Current hospital-wide median"],
      ["ev-ed-boarders", "ED boarders", `${hospitalSnapshot.totalEdBoarders}`, "Patients awaiting an inpatient bed, aggregate count"],
      ["ev-ed-dept", `${ed.name} boarders`, `${ed.edBoarders}`, "Current department aggregate"],
    ]),
      ...include("src-census", [
        ["ev-discharges", "Expected discharges today", `${hospitalSnapshot.expectedDischarges}`, `${hospitalSnapshot.completedDischarges} completed so far`],
        ["ev-med-discharge", "Medical / Surgical expected discharges", `${med.expectedDischarges}`, `${med.dischargesToday} completed so far`],
      ]),
    ];
  }

  if (intent === "surgery") {
    const ordered = [...selected].sort((a, b) => b.orUtilizationPct - a.orUtilizationPct);
    return include("src-or", [
      ["ev-or-high", `${ordered[0].name} scheduled utilization`, `${ordered[0].orUtilizationPct}%`, "Highest among reporting service lines"],
      ["ev-or-average", "Average scheduled utilization", `${Math.round(ordered.reduce((s, d) => s + d.orUtilizationPct, 0) / ordered.length)}%`, "Simple average across reported service lines"],
      ["ev-or-count", "Reporting services", String(ordered.length), "Services reporting a scheduled operating room utilization figure"],
    ]);
  }

  const ordered = [...selected].sort((a, b) => b.occupancyRate - a.occupancyRate);
  return include("src-census", [
    ["ev-occupancy", "Hospital occupancy", `${Math.round((hospitalSnapshot.totalOccupiedBeds / hospitalSnapshot.totalStaffedBeds) * 100)}%`, `${hospitalSnapshot.totalOccupiedBeds} occupied of ${hospitalSnapshot.totalStaffedBeds} staffed beds`],
    ["ev-bed-high", `${ordered[0].name} occupancy`, `${ordered[0].occupancyRate}%`, `${ordered[0].staffedBeds - ordered[0].occupiedBeds} staffed beds currently unoccupied`],
    ["ev-discharges", "Expected discharges today", `${hospitalSnapshot.expectedDischarges}`, `${hospitalSnapshot.completedDischarges} completed so far`],
    ["ev-los", "Medical / Surgical average stay", `${departments.find((d) => d.id === "med-surg")!.avgLengthOfStayDays} days`, "Recent aggregate average length of stay"],
  ]);
}

function makeRecommendations(intent: WorkflowIntent, selected: Department[]): Recommendation[] {
  if (intent === "staffing") {
    const lowest = [...selected].sort((a, b) => a.nurseCoveragePct - b.nurseCoveragePct)[0];
    return [
      {
        id: "rec-staff-1",
        title: `Review coverage plan for ${lowest.name}`,
        rationale: `Its scheduled coverage is ${lowest.nurseCoveragePct}%, the lowest in the current snapshot. Validate skill mix, acuity, and local policy before adjusting assignments.`,
        priority: lowest.nurseCoveragePct < 90 ? "High" : "Medium",
        owner: "Clinical operations",
        evidenceIds: [`ev-staff-${lowest.id}`],
        expectedImpact: "Earlier visibility into potential coverage gaps",
        humanReview: true,
      },
      {
        id: "rec-staff-2",
        title: "Compare planned coverage with demand by shift",
        rationale: "A hospital-wide average can mask time-of-day or specialty-specific gaps; review the staffing feed at shift level before taking action.",
        priority: "Monitor",
        owner: "Staffing office",
        evidenceIds: ["ev-staff-coverage"],
        expectedImpact: "More targeted staffing review",
        humanReview: true,
      },
    ];
  }

  if (intent === "patient-flow") {
    return [
      {
        id: "rec-flow-1",
        title: "Review discharge barriers on high-volume inpatient units",
        rationale: `${hospitalSnapshot.expectedDischarges - hospitalSnapshot.completedDischarges} expected discharges remain in the snapshot. Confirm readiness and barriers with unit teams; do not use this estimate to determine individual discharge decisions.`,
        priority: "High",
        owner: "Patient flow team",
        evidenceIds: ["ev-discharges", "ev-med-discharge"],
        expectedImpact: "Support timely, clinically appropriate bed turnover",
        humanReview: true,
      },
      {
        id: "rec-flow-2",
        title: "Coordinate ED and inpatient capacity huddle",
        rationale: `The ED reports ${hospitalSnapshot.totalEdBoarders} boarders and a ${hospitalSnapshot.medianEdWaitMinutes}-minute median wait. Validate current status with charge teams before changing placement plans.`,
        priority: "High",
        owner: "ED and bed management",
        evidenceIds: ["ev-ed-wait", "ev-ed-boarders"],
        expectedImpact: "Shared situational awareness across care teams",
        humanReview: true,
      },
    ];
  }

  if (intent === "surgery") {
    const high = [...selected].sort((a, b) => b.orUtilizationPct - a.orUtilizationPct)[0];
    return [
      {
        id: "rec-surgery-1",
        title: `Review schedule flexibility for ${high.name}`,
        rationale: `Scheduled room utilization is ${high.orUtilizationPct}%. Review block use, turnover, and variability with service leaders; preserve clinical prioritization and urgent capacity.`,
        priority: "Medium",
        owner: "Perioperative operations",
        evidenceIds: ["ev-or-high"],
        expectedImpact: "Identify schedule constraints and feasible adjustments",
        humanReview: true,
      },
      {
        id: "rec-surgery-2",
        title: "Compare scheduled use with realized utilization",
        rationale: "Scheduled time alone does not explain cancellations, case complexity, or clinical urgency. Reconcile with validated perioperative reporting before planning changes.",
        priority: "Monitor",
        owner: "Surgical services analytics",
        evidenceIds: ["ev-or-average"],
        expectedImpact: "Improve reliability of future operating-room planning",
        humanReview: true,
      },
    ];
  }

  const highest = [...selected].sort((a, b) => b.occupancyRate - a.occupancyRate)[0];
  return [
    {
      id: "rec-capacity-1",
      title: `Review near-term capacity on ${highest.name}`,
      rationale: `${highest.occupancyRate}% occupancy leaves ${highest.staffedBeds - highest.occupiedBeds} staffed beds unoccupied. Validate staffed status, isolation needs, and acuity before considering the number deployable.`,
      priority: highest.occupancyRate >= 92 ? "High" : "Medium",
      owner: "Bed management",
      evidenceIds: ["ev-occupancy", "ev-bed-high"],
      expectedImpact: "Earlier awareness of capacity pressure",
      humanReview: true,
    },
    {
      id: "rec-capacity-2",
      title: "Review expected discharges with unit teams",
      rationale: `${hospitalSnapshot.expectedDischarges} discharges are expected today versus ${hospitalSnapshot.completedDischarges} completed so far. Validate estimates and any barriers with care teams.`,
      priority: "Medium",
      owner: "Patient flow team",
      evidenceIds: ["ev-discharges", "ev-los"],
      expectedImpact: "Support an accurate operational capacity outlook",
      humanReview: true,
    },
  ];
}

function buildForecast(units: Department[]): ForecastPoint[] {
  const totalBeds = units.reduce((total, unit) => total + unit.staffedBeds, 0);
  const series = recentTrend.map((day, index) => ({
    period: day.label,
    value: totalBeds ? units.reduce((sum, unit) => sum + unit.sevenDayOccupancy[index] * unit.staffedBeds, 0) / totalBeds : day.occupancy,
  }));
  const trend = projectTrend(series, { minimum: 0, maximum: 100, intervalLevel: 0.9 });
  const direction = { increasing: "rising", decreasing: "easing", stable: "stable" } as const;
  return [
    { label: "Observed", occupancy: Math.round(series[series.length - 1].value), direction: "stable" },
    { label: "Next day", occupancy: Math.round(trend.estimate), lowerBound: Math.round(trend.lowerBound),
      upperBound: Math.round(trend.upperBound), direction: direction[trend.direction], method: trend.method, caveat: trend.caveat },
  ];
}

function buildAnswer(intent: WorkflowIntent): string {
  const occupancy = Math.round((hospitalSnapshot.totalOccupiedBeds / hospitalSnapshot.totalStaffedBeds) * 100);
  const highest = [...departments].sort((a, b) => b.occupancyRate - a.occupancyRate)[0];
  if (intent === "staffing") {
    const lowest = [...departments].sort((a, b) => a.nurseCoveragePct - b.nurseCoveragePct)[0];
    return `Scheduled nurse coverage is ${hospitalSnapshot.nurseCoveragePct}% overall. ${lowest.name} is at ${lowest.nurseCoveragePct}%, the lowest reporting unit, so validate shift-level coverage and demand with clinical operations.`;
  }
  if (intent === "patient-flow") return `The ED reports ${hospitalSnapshot.totalEdBoarders} boarders and a ${hospitalSnapshot.medianEdWaitMinutes}-minute median wait. ${hospitalSnapshot.expectedDischarges - hospitalSnapshot.completedDischarges} of today's expected discharges remain; the data suggests a flow review with inpatient teams may help clarify near-term capacity.`;
  if (intent === "surgery") {
    const reporting = departments.filter((d) => d.orUtilizationPct > 0);
    const highestOr = [...reporting].sort((a, b) => b.orUtilizationPct - a.orUtilizationPct)[0];
    const average = Math.round(reporting.reduce((sum, d) => sum + d.orUtilizationPct, 0) / reporting.length);
    return `Scheduled operating-room utilization averages ${average}% across reporting services. ${highestOr.name} is highest at ${highestOr.orUtilizationPct}%; review schedule flexibility alongside clinical priority and realized utilization.`;
  }
  if (intent === "capacity") return `The hospital is at ${occupancy}% occupancy (${hospitalSnapshot.totalOccupiedBeds} of ${hospitalSnapshot.totalStaffedBeds} staffed beds). ${highest.name} is highest at ${highest.occupancyRate}%, while ${hospitalSnapshot.expectedDischarges - hospitalSnapshot.completedDischarges} expected discharges remain today. Verify staffed capacity and discharge estimates with unit teams.`;
  return `The current operating picture is ${occupancy}% bed occupancy, ${hospitalSnapshot.totalEdBoarders} ED boarders, and ${hospitalSnapshot.nurseCoveragePct}% scheduled nurse coverage. The strongest near-term signal is capacity pressure on ${highest.name}; confirm the underlying unit status with operational leads.`;
}

export async function runWorkflow(question: string): Promise<WorkflowResult> {
  const query = question.trim() || "Give me an overview of hospital operations";
  const limitation = scopeLimitation(query, "synthetic");
  if (limitation) return stoppedWorkflow(query, "synthetic", "unsupported", limitation);

  const intent = syntheticIntent(query);
  const units = matchUnits(query);
  const selected = units.length ? units : selectDepartments(intent);
  const facility = units.length ? units.map((unit) => unit.name).join(" and ") : hospitalSnapshot.name;
  const measures = units.length ? analyzeUnits(units, intent, query) : {
    answer: buildAnswer(intent), evidence: createEvidence(intent, selected),
    recommendations: makeRecommendations(intent, selected),
  };
  if (!measures.evidence.length) return stoppedWorkflow(query, "synthetic", "unavailable", `No ${intent} measure is reported for ${facility} in this snapshot.`);
  if (intent === "overview" && !units.length) {
    measures.evidence.push(
      observed("ev-ed-boarders", "src-edflow", "ED boarders", String(hospitalSnapshot.totalEdBoarders), "Emergency Department boarding count at the snapshot time"),
      observed("ev-staff-coverage", "src-staffing", "Hospital nurse coverage", `${hospitalSnapshot.nurseCoveragePct}%`, "Scheduled coverage across reporting units"),
    );
  }
  const forecast = intent === "overview" || intent === "capacity" ? buildForecast(units) : [];
  const projected = forecast[1];
  if (projected) {
    const bounds = `Approximate 90% prediction interval ${projected.lowerBound}–${projected.upperBound}%. Linear fit to seven daily occupancy observations for ${facility}.`;
    measures.evidence.push(observed("ev-next-day-occupancy", "src-census", "Next-day bed occupancy estimate", `${projected.occupancy}%`, bounds));
    if (wantsForecast.test(query)) {
      measures.answer = `Next-day bed occupancy for ${facility} is estimated at ${projected.occupancy}%, with an approximate 90% prediction interval of ${projected.lowerBound}–${projected.upperBound}%. Observed occupancy is ${forecast[0].occupancy}%.`;
    }
  }
  if (/\b(why|cause[ds]?|driving)\b/i.test(query)) {
    measures.answer += " These aggregate observations can flag a change. Identifying its cause requires additional operational records.";
  }
  return completeWorkflow({
    ...measures, question: query, dataMode: "synthetic", intent, forecast,
    sourceLabel: "Northstar synthetic operations snapshot", reportingPeriod: hospitalSnapshot.asOf,
    caveats: ["All figures in this source come from a simulated hospital.",
      ...(projected ? ["The projection assumes the recent daily trend continues. Seven observations provide limited evidence for future demand."] : []),
      "An operations lead should review the evidence before changing a plan."],
  }, {
    plan: `Selected the ${intent.replace("-", " ")} workflow for ${facility}.`,
    retrieval: `Read ${selected.length} relevant unit record${selected.length === 1 ? "" : "s"} in the synthetic snapshot.`,
    analysis: `Calculated ${intent.replace("-", " ")} measures using the requested unit scope.`,
    projection: projected ? "Fitted a one-day occupancy projection and a prediction interval to seven daily observations." : "The selected metric has no forecast in this workflow.",
  });
}
