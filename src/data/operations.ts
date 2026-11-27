/**
 * Synthetic, aggregate-only hospital operations data for the product demo.
 * No patient-level or identifiable health information is represented here.
 */

export type Department = {
  id: string;
  name: string;
  serviceLine: string;
  staffedBeds: number;
  occupiedBeds: number;
  occupancyRate: number;
  avgLengthOfStayDays: number;
  dischargesToday: number;
  expectedDischarges: number;
  nurseCoveragePct: number;
  edBoarders: number;
  medianEdWaitMinutes: number;
  orUtilizationPct: number;
  sevenDayOccupancy: number[];
};

export type OperationalSource = {
  id: string;
  name: string;
  kind: "EHR aggregate" | "Staffing feed" | "Capacity system" | "Scheduling system";
  refreshedAt: string;
  coverage: string;
  note: string;
};

export const departments: Department[] = [
  {
    id: "med-surg",
    name: "Medical / Surgical",
    serviceLine: "Inpatient",
    staffedBeds: 186,
    occupiedBeds: 171,
    occupancyRate: 92,
    avgLengthOfStayDays: 4.8,
    dischargesToday: 31,
    expectedDischarges: 39,
    nurseCoveragePct: 91,
    edBoarders: 14,
    medianEdWaitMinutes: 48,
    orUtilizationPct: 76,
    sevenDayOccupancy: [87, 88, 90, 89, 91, 94, 92],
  },
  {
    id: "cardiology",
    name: "Cardiology",
    serviceLine: "Inpatient",
    staffedBeds: 72,
    occupiedBeds: 67,
    occupancyRate: 93,
    avgLengthOfStayDays: 5.3,
    dischargesToday: 12,
    expectedDischarges: 16,
    nurseCoveragePct: 94,
    edBoarders: 5,
    medianEdWaitMinutes: 39,
    orUtilizationPct: 83,
    sevenDayOccupancy: [86, 87, 89, 91, 94, 95, 93],
  },
  {
    id: "icu",
    name: "Intensive Care",
    serviceLine: "Critical care",
    staffedBeds: 38,
    occupiedBeds: 35,
    occupancyRate: 92,
    avgLengthOfStayDays: 6.1,
    dischargesToday: 4,
    expectedDischarges: 6,
    nurseCoveragePct: 96,
    edBoarders: 2,
    medianEdWaitMinutes: 32,
    orUtilizationPct: 88,
    sevenDayOccupancy: [89, 90, 90, 92, 93, 95, 92],
  },
  {
    id: "emergency",
    name: "Emergency Department",
    serviceLine: "Emergency",
    staffedBeds: 54,
    occupiedBeds: 51,
    occupancyRate: 94,
    avgLengthOfStayDays: 0.4,
    dischargesToday: 0,
    expectedDischarges: 0,
    nurseCoveragePct: 88,
    edBoarders: 21,
    medianEdWaitMinutes: 54,
    orUtilizationPct: 0,
    sevenDayOccupancy: [85, 88, 90, 91, 93, 96, 94],
  },
  {
    id: "orthopedics",
    name: "Orthopedics",
    serviceLine: "Inpatient",
    staffedBeds: 64,
    occupiedBeds: 52,
    occupancyRate: 81,
    avgLengthOfStayDays: 3.9,
    dischargesToday: 14,
    expectedDischarges: 15,
    nurseCoveragePct: 97,
    edBoarders: 3,
    medianEdWaitMinutes: 43,
    orUtilizationPct: 91,
    sevenDayOccupancy: [79, 77, 82, 83, 84, 82, 81],
  },
  {
    id: "oncology",
    name: "Oncology",
    serviceLine: "Inpatient",
    staffedBeds: 48,
    occupiedBeds: 39,
    occupancyRate: 81,
    avgLengthOfStayDays: 5.7,
    dischargesToday: 7,
    expectedDischarges: 8,
    nurseCoveragePct: 95,
    edBoarders: 1,
    medianEdWaitMinutes: 36,
    orUtilizationPct: 62,
    sevenDayOccupancy: [78, 79, 80, 82, 81, 83, 81],
  },
];
export const hospitalSnapshot = {
  name: "Northstar Regional Medical Center",
  asOf: "Nov 26, 2026 · 08:15 ET",
  totalStaffedBeds: departments.reduce((sum, item) => sum + item.staffedBeds, 0),
  totalOccupiedBeds: departments.reduce((sum, item) => sum + item.occupiedBeds, 0),
  // Current ED boarding count is recorded in the ED department row. Unit rows
  // may also carry boarder counts for local flow views and should not be summed.
  totalEdBoarders: departments.find((item) => item.id === "emergency")?.edBoarders ?? 0,
  nurseCoveragePct: 93,
  expectedDischarges: departments.reduce((sum, item) => sum + item.expectedDischarges, 0),
  completedDischarges: departments.reduce((sum, item) => sum + item.dischargesToday, 0),
  medianEdWaitMinutes: 54,
};

export const operationalSources: OperationalSource[] = [
  {
    id: "src-census",
    name: "Hospital capacity and census summary",
    kind: "EHR aggregate",
    refreshedAt: "08:12 ET",
    coverage: "Bed counts, expected discharges, length of stay",
    note: "Unit-level aggregates only; no patient-level records included.",
  },
  {
    id: "src-staffing",
    name: "Staffing coverage board",
    kind: "Staffing feed",
    refreshedAt: "08:10 ET",
    coverage: "Scheduled nurse coverage by department",
    note: "Coverage percentage is a planning indicator, not a staffing directive.",
  },
  {
    id: "src-edflow",
    name: "Emergency flow dashboard",
    kind: "Capacity system",
    refreshedAt: "08:15 ET",
    coverage: "ED waits, boarders, and occupied treatment spaces",
    note: "Wait time is the current median across the reporting window.",
  },
  {
    id: "src-or",
    name: "Surgical block utilization",
    kind: "Scheduling system",
    refreshedAt: "07:55 ET",
    coverage: "Scheduled operating-room utilization by service line",
    note: "Utilization is scheduled time and does not represent clinical priority.",
  },
];

export const recentTrend = [
  { label: "Fri", occupancy: 86, edWait: 42, discharges: 68 },
  { label: "Sat", occupancy: 88, edWait: 46, discharges: 73 },
  { label: "Sun", occupancy: 89, edWait: 49, discharges: 71 },
  { label: "Mon", occupancy: 91, edWait: 52, discharges: 75 },
  { label: "Tue", occupancy: 90, edWait: 50, discharges: 78 },
  { label: "Wed", occupancy: 93, edWait: 61, discharges: 65 },
  {
    label: "Thu",
    occupancy: Math.round(100 * hospitalSnapshot.totalOccupiedBeds / hospitalSnapshot.totalStaffedBeds),
    edWait: hospitalSnapshot.medianEdWaitMinutes,
    discharges: hospitalSnapshot.completedDischarges,
  },
];
