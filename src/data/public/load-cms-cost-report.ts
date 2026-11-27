import type { CmsHospitalCostReport, CmsHospitalCostReportBundle } from "./cms-cost-report";

const cmsVersionId = "bcddce31-68ff-4475-9024-77f6eb3a1e96";
const cmsApiBase = `https://data.cms.gov/data-api/v1/dataset/${cmsVersionId}/data`;
const cmsSource = "https://data.cms.gov/provider-compliance/cost-reports/hospital-provider-cost-report";

const fieldMap = {
  reportId: "rpt_rec_num",
  providerCcn: "Provider CCN",
  hospitalName: "Hospital Name",
  city: "City",
  state: "State Code",
  county: "County",
  ruralUrban: "Rural Versus Urban",
  providerType: "Provider Type",
  controlType: "Type of Control",
  fiscalYearBegin: "Fiscal Year Begin Date",
  fiscalYearEnd: "Fiscal Year End Date",
  payrollFte: "FTE - Employees on Payroll",
  residentsFte: "Number of Interns and Residents (FTE)",
  inpatientDaysAllPayers: "Total Days (V + XVIII + XIX + Unknown)",
  bedsAllComponents: "Number of Beds",
  bedDaysAvailableAllComponents: "Total Bed Days Available",
  dischargesAllPayers: "Total Discharges (V + XVIII + XIX + Unknown)",
  adultPediatricBeds: "Hospital Number of Beds For Adults & Peds",
  adultPediatricBedDaysAvailable: "Hospital Total Bed Days Available For Adults & Peds",
  adultPediatricInpatientDays: "Hospital Total Days (V + XVIII + XIX + Unknown) For Adults & Peds",
  adultPediatricDischarges: "Hospital Total Discharges (V + XVIII + XIX + Unknown) For Adults & Peds",
  totalSalaries: "Total Salaries From Worksheet A",
  contractLaborDirectCare: "Contract Labor: Direct Patient Care",
  totalCosts: "Total Costs",
  inpatientRevenue: "Inpatient Revenue",
  outpatientRevenue: "Outpatient Revenue",
  netPatientRevenue: "Net Patient Revenue",
  totalOperatingExpense: "Less Total Operating Expense",
  netIncome: "Net Income",
} as const;

const numericFields = new Set<keyof CmsHospitalCostReport>([
  "payrollFte", "residentsFte", "inpatientDaysAllPayers", "bedsAllComponents",
  "bedDaysAvailableAllComponents", "dischargesAllPayers", "adultPediatricBeds",
  "adultPediatricBedDaysAvailable", "adultPediatricInpatientDays",
  "adultPediatricDischarges", "totalSalaries", "contractLaborDirectCare",
  "totalCosts", "inpatientRevenue", "outpatientRevenue", "netPatientRevenue",
  "totalOperatingExpense", "netIncome",
]);

export type CmsDownloadOptions = {
  /** AbortSignal can be used to cancel the network request. */
  signal?: AbortSignal;
  /** Number of rows per request. CMS documents a maximum of 5,000. */
  pageSize?: number;
};

function textOrNull(value: unknown): string | null {
  if (value === undefined || value === null || String(value).trim() === "") return null;
  return String(value).trim();
}

function numberOrNull(value: unknown): number | null {
  const valueText = textOrNull(value);
  if (valueText === null) return null;
  const parsed = Number(valueText.replace(/,/g, ""));
  return Number.isFinite(parsed) ? parsed : null;
}

function normalizeCmsRow(row: Record<string, unknown>): CmsHospitalCostReport {
  const normalized = {} as CmsHospitalCostReport;
  for (const [key, sourceField] of Object.entries(fieldMap) as Array<[keyof CmsHospitalCostReport, string]>) {
    const value = row[sourceField];
    (normalized as unknown as Record<string, unknown>)[key] = numericFields.has(key)
      ? numberOrNull(value)
      : textOrNull(value);
  }
  return normalized;
}

function readRows(payload: unknown): Record<string, unknown>[] {
  if (Array.isArray(payload)) return payload as Record<string, unknown>[];
  if (typeof payload === "object" && payload !== null) {
    const envelope = payload as { results?: unknown; data?: unknown };
    if (Array.isArray(envelope.results)) return envelope.results as Record<string, unknown>[];
    if (Array.isArray(envelope.data)) return envelope.data as Record<string, unknown>[];
  }
  throw new Error("CMS data API returned an unrecognized response shape.");
}

/**
 * Fetch and normalize the pinned 2024 CMS public-use file for runtime or build-time use.
 * This requires a network-enabled environment and CMS API CORS access when called in a browser.
 */
export async function downloadCmsHospitalCostReports(
  options: CmsDownloadOptions = {},
): Promise<CmsHospitalCostReportBundle> {
  const pageSize = Math.max(1, Math.min(5_000, Math.floor(options.pageSize ?? 5_000)));
  const records: CmsHospitalCostReport[] = [];

  for (let offset = 0; ; offset += pageSize) {
    const url = new URL(cmsApiBase);
    url.searchParams.set("size", String(pageSize));
    url.searchParams.set("offset", String(offset));
    const response = await fetch(url, { signal: options.signal, headers: { accept: "application/json" } });
    if (!response.ok) throw new Error(`CMS data API request failed (${response.status}).`);
    const page = readRows(await response.json());
    records.push(...page.map(normalizeCmsRow));
    if (page.length < pageSize) break;
  }

  return {
    metadata: {
      source: cmsSource,
      datasetVersionId: cmsVersionId,
      latestDataYear: 2024,
      fetchedAt: new Date().toISOString(),
      recordCount: records.length,
      units: "Annual facility cost report records; fiscal periods vary by hospital.",
      limitations: [
        "Annual reports lag current operations and are not a live census or staffing feed.",
        "A facility can have multiple report records in a CMS file; use reportId and fiscal dates.",
        "CMS-published values are provider cost-report aggregates; missing values remain null.",
      ],
    },
    records,
  };
}
