/** Normalized facility-level fields produced by scripts/refresh-cms-cost-report.mjs. */
export type CmsHospitalCostReport = {
  reportId: string | null;
  providerCcn: string | null;
  hospitalName: string | null;
  city: string | null;
  state: string | null;
  county: string | null;
  ruralUrban: string | null;
  providerType: string | null;
  controlType: string | null;
  fiscalYearBegin: string | null;
  fiscalYearEnd: string | null;
  payrollFte: number | null;
  residentsFte: number | null;
  inpatientDaysAllPayers: number | null;
  bedsAllComponents: number | null;
  bedDaysAvailableAllComponents: number | null;
  dischargesAllPayers: number | null;
  adultPediatricBeds: number | null;
  adultPediatricBedDaysAvailable: number | null;
  adultPediatricInpatientDays: number | null;
  adultPediatricDischarges: number | null;
  totalSalaries: number | null;
  contractLaborDirectCare: number | null;
  totalCosts: number | null;
  inpatientRevenue: number | null;
  outpatientRevenue: number | null;
  netPatientRevenue: number | null;
  totalOperatingExpense: number | null;
  netIncome: number | null;
};

export type CmsHospitalCostReportBundle = {
  metadata: {
    source: string;
    datasetVersionId: string;
    latestDataYear: number;
    fetchedAt: string;
    recordCount: number;
    units: string;
    limitations: string[];
  };
  records: CmsHospitalCostReport[];
};

/** Annual inpatient utilization; this is not a live census occupancy measure. */
export function annualBedUtilizationPct(report: CmsHospitalCostReport): number | null {
  const numerator = report.adultPediatricInpatientDays;
  const denominator = report.adultPediatricBedDaysAvailable;
  if (numerator === null || denominator === null || denominator <= 0) return null;
  return (numerator / denominator) * 100;
}

/** Annual payroll FTE per reported adult/pediatric bed; not shift coverage. */
export function annualPayrollFtePerBed(report: CmsHospitalCostReport): number | null {
  if (report.payrollFte === null || report.adultPediatricBeds === null || report.adultPediatricBeds <= 0) return null;
  return report.payrollFte / report.adultPediatricBeds;
}
