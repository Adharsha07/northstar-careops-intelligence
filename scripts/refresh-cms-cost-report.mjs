#!/usr/bin/env node

/**
 * Download and normalize CMS Hospital Provider Cost Report data.
 *
 * Usage: node scripts/refresh-cms-cost-report.mjs
 * The output is a public, annual facility-level dataset; it contains no
 * patient-level records. Values that CMS leaves blank remain null.
 */

import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const CMS_VERSION_ID = "bcddce31-68ff-4475-9024-77f6eb3a1e96";
const PAGE_SIZE = 5_000;
const API_URL = `https://data.cms.gov/data-api/v1/dataset/${CMS_VERSION_ID}/data`;
const OUTPUT_PATH = resolve(dirname(fileURLToPath(import.meta.url)), "../src/data/public/cms-hospital-cost-reports.json");

const fields = {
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
};

function unwrapRows(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.results)) return payload.results;
  if (Array.isArray(payload?.data)) return payload.data;
  throw new Error("CMS API returned an unrecognized response shape.");
}

function cleanText(value) {
  if (value === undefined || value === null || String(value).trim() === "") return null;
  return String(value).trim();
}

function cleanNumber(value) {
  const text = cleanText(value);
  if (text === null) return null;
  const number = Number(text.replaceAll(",", ""));
  return Number.isFinite(number) ? number : null;
}

function normalize(row) {
  const result = {};
  for (const [key, sourceName] of Object.entries(fields)) {
    const value = row[sourceName];
    const isNumeric = [
      "payrollFte", "residentsFte", "inpatientDaysAllPayers", "bedsAllComponents",
      "bedDaysAvailableAllComponents", "dischargesAllPayers", "adultPediatricBeds",
      "adultPediatricBedDaysAvailable", "adultPediatricInpatientDays",
      "adultPediatricDischarges", "totalSalaries", "contractLaborDirectCare",
      "totalCosts", "inpatientRevenue", "outpatientRevenue", "netPatientRevenue",
      "totalOperatingExpense", "netIncome",
    ].includes(key);
    result[key] = isNumeric ? cleanNumber(value) : cleanText(value);
  }
  return result;
}

async function main() {
  const records = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const url = new URL(API_URL);
    url.searchParams.set("size", String(PAGE_SIZE));
    url.searchParams.set("offset", String(offset));
    const response = await fetch(url, { headers: { accept: "application/json" } });
    if (!response.ok) throw new Error(`CMS API request failed (${response.status}): ${url}`);
    const page = unwrapRows(await response.json());
    records.push(...page.map(normalize));
    process.stdout.write(`Fetched ${records.length} records\n`);
    if (page.length < PAGE_SIZE) break;
  }

  const document = {
    metadata: {
      source: "Centers for Medicare & Medicaid Services (CMS), Hospital Provider Cost Report",
      datasetVersionId: CMS_VERSION_ID,
      latestDataYear: 2024,
      fetchedAt: new Date().toISOString(),
      recordCount: records.length,
      units: "Annual facility cost report records; fiscal periods vary by hospital.",
      limitations: [
        "CMS reports are annual and lag current operations; do not interpret as live census or staffing status.",
        "A facility can have multiple report records in one CMS file, including short or overlapping periods; use reportId and fiscal dates.",
        "These are provider-reported cost report values as published by CMS; blanks are preserved as null.",
      ],
    },
    records,
  };

  await mkdir(dirname(OUTPUT_PATH), { recursive: true });
  await writeFile(OUTPUT_PATH, `${JSON.stringify(document, null, 2)}\n`);
  process.stdout.write(`Wrote ${records.length} normalized records to ${OUTPUT_PATH}\n`);
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
