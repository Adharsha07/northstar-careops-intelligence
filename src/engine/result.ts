export type WorkflowIntent = "capacity" | "staffing" | "patient-flow" | "surgery" | "overview" | "benchmarking";
export type AgentStatus = "complete" | "not-applicable";

export type AgentStep = {
  id: string;
  agent: string;
  role: string;
  status: AgentStatus;
  detail: string;
  sourceIds: string[];
};

export type Evidence = {
  id: string;
  sourceId: string;
  sourceName?: string;
  sourceUrl?: string;
  title: string;
  value: string;
  context: string;
  refreshedAt: string;
  reportingPeriod?: string;
};

export type Recommendation = {
  id: string;
  title: string;
  rationale: string;
  priority: "High" | "Medium" | "Monitor";
  owner: string;
  evidenceIds: string[];
  expectedImpact: string;
  humanReview: true;
};

export type ForecastPoint = {
  label: string;
  occupancy: number;
  direction: "rising" | "stable" | "easing";
  lowerBound?: number;
  upperBound?: number;
  method?: string;
  caveat?: string;
};

export type WorkflowResult = {
  id: string;
  dataMode: "synthetic" | "public";
  sourceLabel: string;
  reportingPeriod: string;
  question: string;
  intent: WorkflowIntent;
  answer: string;
  status: "answered" | "unsupported" | "unavailable";
  /** Legacy results may include a confidence field. Current runs report source coverage. */
  confidence?: number;
  generatedAt: string;
  steps: AgentStep[];
  recommendations: Recommendation[];
  evidence: Evidence[];
  forecast: ForecastPoint[];
  caveats: string[];
};

type Answer = Omit<WorkflowResult, "id" | "steps" | "generatedAt" | "status" | "confidence">;
type Trace = { plan: string; retrieval: string; analysis: string; projection: string };

function step(id: string, agent: string, role: string, detail: string, sourceIds: string[], ran = true): AgentStep {
  return { id, agent, role, detail, sourceIds, status: ran ? "complete" : "not-applicable" };
}
export function completeWorkflow(answer: Answer, trace: Trace): WorkflowResult {
  const evidenceIds = new Set(answer.evidence.map((item) => item.id));
  const badCitation = answer.recommendations.some((item) =>
    !item.humanReview || !item.evidenceIds.length || item.evidenceIds.some((id) => !evidenceIds.has(id)),
  );
  if (!evidenceIds.size || answer.evidence.length !== evidenceIds.size || badCitation) {
    throw new Error("The evidence review could not reconcile the result and its citations.");
  }
  const sources = [...new Set(answer.evidence.map((item) => item.sourceId))];
  return {
    ...answer, id: crypto.randomUUID(), status: "answered", generatedAt: new Date().toISOString(),
    steps: [
      step("planner", "Workflow coordinator", "Planner", trace.plan, []),
      step("retriever", "Source retrieval", "Retriever", trace.retrieval, sources),
      step("analyst", "Operations analyst", "Analyst", trace.analysis, sources),
      step("forecast", "Capacity forecaster", "Forecaster", trace.projection, answer.forecast.length ? ["src-census"] : [], Boolean(answer.forecast.length)),
      step("compliance", "Evidence reviewer", "Reviewer", `Checked ${evidenceIds.size} unique evidence references and the citations attached to every draft action.`, sources),
    ],
  };
}

export function stoppedWorkflow(
  question: string,
  dataMode: WorkflowResult["dataMode"],
  status: "unsupported" | "unavailable",
  message: string,
): WorkflowResult {
  return {
    id: crypto.randomUUID(), question, dataMode, status, confidence: 0,
    generatedAt: new Date().toISOString(), reportingPeriod: "",
    sourceLabel: dataMode === "public" ? "CMS Hospital Provider Cost Report" : "Northstar synthetic operations snapshot",
    intent: dataMode === "public" ? "benchmarking" : "overview",
    answer: message, evidence: [], recommendations: [], forecast: [], caveats: [],
    steps: [
      step("planner", "Workflow coordinator", "Planner", status === "unsupported" ? "Checked the question against the available measures and reporting periods." : "Selected the requested data source.", []),
      step("retriever", "Source retrieval", "Retriever", status === "unavailable" ? "No usable records were available for this question." : "Skipped after scope check.", [], status === "unavailable"),
      step("analyst", "Operations analyst", "Analyst", "No calculation ran.", [], false),
      step("forecast", "Capacity forecaster", "Forecaster", "No forecast ran.", [], false),
      step("compliance", "Evidence reviewer", "Reviewer", "No operational actions were produced.", []),
    ],
  };
}
