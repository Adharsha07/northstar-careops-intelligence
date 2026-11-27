# Public data source: CMS Hospital Provider Cost Report

## Selected source

The first public-data input is the [CMS Hospital Provider Cost Report](https://data.cms.gov/provider-compliance/cost-reports/hospital-provider-cost-report). CMS describes it as select measures from hospitals' annual cost reports, including facility characteristics, utilization, cost, charges, settlement, and financial statement information. The CMS page lists an annual update frequency; as of November 26, 2026, it lists 2024 as the latest data year, with 6,109 records and 117 columns.

This dataset fits long-range operational benchmarking: bed counts, bed-days, discharges, employee FTEs, contract labor, costs, and revenues. It does **not** represent live census, ED flow, current staffing coverage, or unit-level shifts. Keep the current operational dashboard labelled as synthetic until a governed live data source is approved.

## Prepared representation

Run `node scripts/refresh-cms-cost-report.mjs` from the project root to retrieve the current pinned 2024 file and produce `src/data/public/cms-hospital-cost-reports.json`. The script pages through CMS's public API, normalizes a focused set of facility/report fields, preserves missing numeric values as `null`, and records the dataset version and extraction timestamp in the file metadata. The same normalization is available to an application or build workflow through `downloadCmsHospitalCostReports()` in `src/data/public/load-cms-cost-report.ts`.

**Snapshot status:** this workspace contains 6,109 normalized records fetched from the pinned CMS dataset version on 2026-11-27 UTC. The fixture is approximately 5.9 MB. The snapshot is source data, not a live feed; refresh it with the command above when CMS publishes a new version, then review row counts and field mappings before use.

The 2024 CMS dataset version ID is `bcddce31-68ff-4475-9024-77f6eb3a1e96`. The normalized records retain `reportId` (`rpt_rec_num`) and fiscal-period dates because a facility can have multiple reports or nonstandard reporting periods. Values are provider cost-report aggregates; they should be used at facility and reporting-period level. Do not join these records to patient-level data.

## Field notes

| Normalized fields | CMS fields | Operational use | Limits |
| --- | --- | --- | --- |
| `providerCcn`, `hospitalName`, `state`, `county`, `ruralUrban`, `controlType` | Provider CCN, Hospital Name, State Code, County, Rural Versus Urban, Type of Control | Facility identification and peer grouping | CMS provider and rural/urban categories; not a real-time facility directory |
| `fiscalYearBegin`, `fiscalYearEnd` | Fiscal Year Begin Date, Fiscal Year End Date | Report-period filtering and freshness labels | Fiscal periods vary by hospital and may not match calendar years |
| `payrollFte`, `residentsFte`, `contractLaborDirectCare`, `totalSalaries` | FTE - Employees on Payroll, Number of Interns and Residents (FTE), Contract Labor: Direct Patient Care, Total Salaries From Worksheet A | Annual workforce and labor-cost context | FTE is annual cost-report information, not a shift-level roster or coverage measure |
| `adultPediatricBeds`, `adultPediatricBedDaysAvailable`, `adultPediatricInpatientDays`, `adultPediatricDischarges` | Hospital Number of Beds For Adults & Peds, Hospital Total Bed Days Available For Adults & Peds, Hospital Total Days (V + XVIII + XIX + Unknown) For Adults & Peds, Hospital Total Discharges (V + XVIII + XIX + Unknown) For Adults & Peds | Capacity/utilization context and annual throughput ratios | These are annual report aggregates, not current beds available or patient-flow forecasts |
| `totalCosts`, `inpatientRevenue`, `outpatientRevenue`, `netPatientRevenue`, `totalOperatingExpense`, `netIncome` | Corresponding CMS data dictionary fields | Financial context for administrative analysis | Accounting definitions, payer mix, and reporting choices affect comparisons |

CMS's data dictionary defines the number of beds as beds available at the end of the cost-report period and bed-days available as the sum of beds available over each part of the reporting period. Derive occupancy, if needed, only with explicit numerator/denominator definitions and visible period labels; do not imply it is a live snapshot.

## Provenance, access, and reuse

- **Publisher:** Centers for Medicare & Medicaid Services (CMS).
- **Dataset page:** [Hospital Provider Cost Report](https://data.cms.gov/provider-compliance/cost-reports/hospital-provider-cost-report).
- **Dataset API specification:** [Access API for Hospital Provider Cost Report](https://data.cms.gov/provider-compliance/cost-reports/hospital-provider-cost-report/api-docs).
- **Data dictionary:** [Hospital Cost Report Data Dictionary](https://data.cms.gov/sites/default/files/2023-12/21a52401-8dde-4661-97e2-a0195592f4db/Hospital%20Cost%20Report%20Data%20Dictionary_508_Updated.9.23..pdf).
- **Methodology:** [Hospital Provider Cost Report Methodology](https://data.cms.gov/resources/hospital-provider-cost-report-methodology).
- **Frequency and freshness:** Annual; latest data year listed by CMS is 2024; dataset page last modified October 5, 2026.
- **Access:** CMS documents a public JSON API at `https://data.cms.gov/data-api/v1/dataset/{version-id}/data`, paginated with `size` and `offset` (maximum page size 5,000). The refresh script uses that endpoint and version ID.
- **Reuse:** The CMS product page identifies this as a free public-use file. The page does not specify a separate license in its dataset summary; review the linked CMS terms and attribution guidance before external redistribution or commercial use.
- **Privacy:** The product is facility-level reporting. The selected fields contain no patient names, identifiers, encounters, diagnoses, or patient-level records. Keep the product's operational and non-clinical boundary in place.
- **Quality limits:** CMS notes that the public-use file is a subset of HCRIS fields and reproduces data in HCRIS as available at the stated extraction date. Cost reports are submitted by providers; blanks, late submissions, restatements, and unusual reporting periods can affect comparisons. The API's row count and column set may change on refresh.

## Source evidence

The CMS dataset page and API documentation support the dataset description, annual cadence, latest data year, row/column count, and version ID. The CMS data dictionary provides definitions for bed counts, bed days, discharges, FTEs, and financial measures. CMS's methodology page explains that the public-use file is a subset of the hospital cost report data and describes its relationship to HCRIS. See the linked primary sources above when refreshing or extending the mapping.

This fixture is for research and demonstration. It is not a substitute for a hospital's current operational systems, accounting policies, or validated peer-group methodology.
