/// <reference types="vite/client" />

import {
  annualBedUtilizationPct, annualPayrollFtePerBed,
  type CmsHospitalCostReport, type CmsHospitalCostReportBundle,
} from "../data/public/cms-cost-report";
import { downloadCmsHospitalCostReports } from "../data/public/load-cms-cost-report";
import { publicRegions, scopeLimitation } from "./planning";
import { completeWorkflow, stoppedWorkflow, type Evidence, type WorkflowResult } from "./result";

const cmsBundleModules = import.meta.glob<CmsHospitalCostReportBundle>("../data/public/*.json", {
  import: "default",
});
const cmsDatasetUrl = "https://data.cms.gov/provider-compliance/cost-reports/hospital-provider-cost-report";
const bundledCmsLoader = Object.entries(cmsBundleModules).find(([path]) => path.endsWith("cms-hospital-cost-reports.json"))?.[1];
let loadedCms: CmsHospitalCostReportBundle | undefined;
let cmsLoadPromise: Promise<CmsHospitalCostReportBundle | null> | undefined;

async function loadCmsBundle(): Promise<CmsHospitalCostReportBundle | null> {
  if (loadedCms) return loadedCms;
  cmsLoadPromise ??= (bundledCmsLoader ? bundledCmsLoader() : downloadCmsHospitalCostReports({
    signal: AbortSignal.timeout(15000),
  })).then((bundle) => (loadedCms = bundle)).catch(() => null).finally(() => { cmsLoadPromise = undefined; });
  return cmsLoadPromise;
}


function latestReportsPerProvider(reports: CmsHospitalCostReport[]): CmsHospitalCostReport[] {
  const latest = new Map<string, CmsHospitalCostReport>();
  for (const report of reports) {
    if (!report.providerCcn) continue;
    const current = latest.get(report.providerCcn);
    const reportDate = Date.parse(report.fiscalYearEnd ?? "") || 0;
    const currentDate = Date.parse(current?.fiscalYearEnd ?? "") || 0;
    if (!current || reportDate > currentDate ||
        (reportDate === currentDate && Number(report.reportId) > Number(current.reportId))) {
      latest.set(report.providerCcn, report);
    }
  }
  return [...latest.values()];
}

function median(values: Array<number | null | undefined>): number | null {
  const sorted = values.filter((value): value is number => value !== null && value !== undefined && Number.isFinite(value)).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function formatMoney(value: number | null): string {
  if (value === null) return "Not reported";
  return Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(value);
}

type Group = "workforce" | "capacity" | "finance";
type Measure = {
  id: string; group: Group; label: string; terms: RegExp;
  read: (report: CmsHospitalCostReport) => number | null; format: (n: number) => string; definition: string;
};
const decimal = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 1 });
const measures: Measure[] = [
  { id: "utilization", group: "capacity", label: "annual inpatient bed utilization", terms: /utili[sz]ation|occupancy/i,
    read: annualBedUtilizationPct, format: (n) => `${n.toFixed(1)}%`,
    definition: "Adult and pediatric inpatient days divided by available adult and pediatric bed-days." },
  { id: "beds", group: "capacity", label: "adult and pediatric beds", terms: /bed count|(?:number of|many|median|average) (?:adult and pediatric )?beds|beds per/i,
    read: (r) => r.adultPediatricBeds, format: decimal, definition: "Beds available at the end of each facility's fiscal period." },
  { id: "discharges", group: "capacity", label: "annual adult and pediatric discharges", terms: /discharg|throughput/i,
    read: (r) => r.adultPediatricDischarges, format: decimal, definition: "Adult and pediatric discharges during each facility's reporting period." },
  { id: "fte", group: "workforce", label: "annual payroll FTEs", terms: /payroll|staff|workforce|employee|\bftes?\b/i,
    read: (r) => r.payrollFte, format: decimal, definition: "Full-time equivalent employees on payroll during the reporting period." },
  { id: "fte-bed", group: "workforce", label: "payroll FTEs per reported adult and pediatric bed", terms: /per (?:reported |adult and pediatric )?bed/i,
    read: annualPayrollFtePerBed, format: (n) => n.toFixed(2), definition: "Facility payroll FTEs divided by its reported adult and pediatric bed count." },
  { id: "labor", group: "workforce", label: "annual direct-care contract labor cost", terms: /contract labor|agency labor/i,
    read: (r) => r.contractLaborDirectCare, format: formatMoney, definition: "Reported annual spending on direct-care contract labor." },
  { id: "costs", group: "finance", label: "reported total costs", terms: /\bcosts?\b/i,
    read: (r) => r.totalCosts, format: formatMoney, definition: "Total costs reported by each facility for its fiscal period." },
  { id: "revenue", group: "finance", label: "net patient revenue", terms: /revenue/i,
    read: (r) => r.netPatientRevenue, format: formatMoney, definition: "Reported annual net patient revenue." },
  { id: "income", group: "finance", label: "reported net income", terms: /income|profit/i,
    read: (r) => r.netIncome, format: formatMoney, definition: "Reported annual net income across all of the facility's activities." },
];

function requestedMeasures(question: string): Measure[] {
  const relevant = measures.filter((measure) => measure.terms.test(question));
  if (relevant.length) {
    const specific = relevant.find((m) => m.id === "fte-bed" || m.id === "labor");
    return specific ? [specific, ...relevant.filter((m) => m !== specific && m.id !== "costs" && m.id !== "fte")] : relevant;
  }
  const group = /staff|workforce|labor/i.test(question) ? "workforce" : /financial|finance/i.test(question) ? "finance"
    : /bed|capacity/i.test(question) ? "capacity" : undefined;
  return group ? measures.filter((m) => m.group === group) : measures.filter((m) => ["utilization", "fte", "costs"].includes(m.id));
}

function fiscalPeriod(records: CmsHospitalCostReport[]): string {
  const years = records.map((r) => r.fiscalYearEnd?.slice(0, 4)).filter((y): y is string => !!y).sort();
  if (!years.length) return "Fiscal-year ends unavailable";
  return `${years[0] === years[years.length - 1] ? years[0] : years[0] + "–" + years[years.length - 1]} fiscal-year ends`;
}

export async function runPublicWorkflow(question: string): Promise<WorkflowResult> {
  const query = question.trim() || "Summarize annual hospital benchmarks";
  const stop = (status: "unsupported" | "unavailable", message: string) => stoppedWorkflow(query, "public", status, message);
  const limitation = scopeLimitation(query, "public");
  if (limitation) return stop("unsupported", limitation);
  const multipleYears = [...new Set(query.match(/\b(?:19|20)\d{2}\b/g) ?? [])];
  if (multipleYears.length > 1) return stop("unsupported", "Choose one fiscal year end for each benchmark. The bundled file covers one CMS edition.");
  if (/\b(rank|ranking|top|bottom|highest|lowest|largest|smallest|by hospital|by facility)\b/i.test(query)) {
    return stop("unsupported", "This benchmark can compare a mean or median for named states and the U.S. Facility rankings require a different calculation.");
  }
  const regions = publicRegions(query);
  if (regions.length > 4) return stop("unsupported", "Compare up to four geographic groups in one question.");
  if (regions.length === 1 && regions[0].code === "US" && /\b(?:in|across|for)\s+(?:the )?(?!US\b|U\.S\.|United States\b|America\b)[A-Z][a-z]+\b/.test(query)) {
    return stop("unsupported", "Choose a U.S. state or territory, or ask for the national benchmark.");
  }
  const bundle = await loadCmsBundle();
  if (!bundle?.records.length) return stop("unavailable", "The CMS cost report snapshot could not be loaded. Retry the question when the source is available.");
  const year = /\b(edition|vintage|dataset)\b/i.test(query) && multipleYears[0] === String(bundle.metadata.latestDataYear)
    ? undefined : multipleYears[0];
  const rows = year ? bundle.records.filter((r) => r.fiscalYearEnd?.startsWith(year)) : bundle.records;
  const latest = latestReportsPerProvider(rows);
  const selected = requestedMeasures(query);
  const stat = /\b(mean|average)\b/i.test(query) ? "Mean" : "Median";
  const groups = regions.map((region) => ({
    region, records: region.code === "US" ? latest : latest.filter((r) => r.state === region.code),
  }));
  const missing = groups.filter((g) => !g.records.length);
  if (missing.length) return stop("unavailable", `The CMS snapshot contains no matching reports for ${missing.map((g) => g.region.name).join(", ")}${year ? " with a fiscal year ending in " + year : ""}.`);
  const evidence: Evidence[] = [];
  const findings: string[] = [];
  for (const { region, records } of groups) {
    const period = fiscalPeriod(records);
    const items = selected.map((measure) => {
      const values = records.map(measure.read).filter((n): n is number => n !== null && Number.isFinite(n));
      const statistic = stat === "Median" ? median(values) : values.length ? values.reduce((sum, n) => sum + n, 0) / values.length : null;
      const value = statistic === null ? "Not reported" : measure.format(statistic);
      const title = `${stat} ${measure.label}`;
      evidence.push({
        id: `cms-${region.code.toLowerCase()}-${measure.id}`, sourceId: "cms-cost-report",
        title: `${region.name} · ${title}`, value, sourceName: "CMS Hospital Provider Cost Report", sourceUrl: cmsDatasetUrl,
        context: `${measure.definition} Valid values for ${values.length.toLocaleString("en-US")} of ${records.length.toLocaleString("en-US")} ${region.name} providers.`,
        refreshedAt: bundle.metadata.fetchedAt, reportingPeriod: period,
      });
      return `${title.toLowerCase()} ${statistic === null ? "was not reported" : "was " + value}`;
    });
    findings.push(`Among ${records.length.toLocaleString("en-US")} ${region.name} providers, ${items.join(", and ")}.`);
  }
  if (evidence.every((item) => item.value === "Not reported")) return stop("unavailable", "No facility reported a usable value for the selected measure and group.");
  const scope = regions.map((region) => region.name).join(" and ");
  const period = fiscalPeriod(groups.flatMap((group) => group.records));
  return completeWorkflow({
    question: query, dataMode: "public", intent: "benchmarking",
    sourceLabel: "CMS Hospital Provider Cost Report", reportingPeriod: `${scope} · ${period} · CMS ${bundle.metadata.latestDataYear} edition`,
    answer: findings.join(" ") + " Figures use the latest qualifying report per provider and describe the recorded fiscal periods.",
    evidence, forecast: [],
    recommendations: [{
      id: "cms-review-peer-group", title: "Review the facilities behind this comparison",
      rationale: "Check the reporting periods, service mix, facility sizes and metric completeness before using these benchmarks in a plan.",
      priority: "Monitor", owner: "Healthcare operations analyst", evidenceIds: evidence.map((item) => item.id),
      expectedImpact: "A comparison based on comparable facilities", humanReview: true,
    }],
    caveats: ["CMS publishes annual facility cost reports. Fiscal periods differ and some facilities submit a short report.",
      "Each valid facility value has equal weight. Missing values and ratios without a positive denominator are excluded."],
  }, {
    plan: `Selected ${stat.toLowerCase()} benchmarks for ${scope}.`,
    retrieval: `Read the CMS ${bundle.metadata.latestDataYear} file and selected the latest qualifying fiscal report for each provider.`,
    analysis: `Calculated each facility measure and its ${stat.toLowerCase()} separately for each requested geographic group.`,
    projection: "Annual facility reports do not supply a daily occupancy series.",
  });
}
