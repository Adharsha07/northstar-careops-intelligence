import { departments, type Department } from "../data/operations";
import type { WorkflowIntent } from "./workflow";

export type DataMode = "synthetic" | "public";

const clinicalRequest = /\b(diagnos(?:e|is|ing)|prescrib\w*|medication|dosage|dose|treat(?:ment|ing)?|triag(?:e|ing)|symptoms?|chest pain|medical advice|medical record number|mrn|patient(?:'s)? (?:name|address|record|chart)|(?:this|my|a specific|which) patient\b|patient[- ](?:specific|level)|who should (?:be discharged|receive))\b/i;
export const wantsForecast = /\b(forecast\w*|predict\w*|projected|projection|tomorrow|next[- ]day)\b/i;
const publicOnlyDomains = /\b(median|benchmark\w*|beds?|capacity|utili[sz]ation|occupancy|discharg\w*|patient days|fte\w*|workforce|employee\w*|staff\w*|payroll|labor|costs?|revenue|income|financial\w*|cms|reports?|overview|summar\w*|operations)\b/i;
const syntheticDomains = /\b(beds?|capacity|occup\w*|census|staff\w*|nurs\w*|coverage|shifts?|roster|workforce|board\w*|wait\w*|discharg\w*|throughput|flow|operating room|surg\w*|block|procedure\w*|or utilization|overview|operational|operations|length of stay)\b/i;

const unitAliases: Record<string, RegExp> = {
  "med-surg": /\b(?:med(?:ical)?\s*[/&-]?\s*surg(?:ical)?|medical and surgical)\b/i,
  cardiology: /\b(cardio(?:logy)?|cardiac)\b/i,
  icu: /\b(icu|intensive care|critical care)\b/i,
  emergency: /\b(ed|er|emergency)\b/i,
  orthopedics: /\b(orthop(?:a?edics?|a?edic surgery)|ortho)\b/i,
  oncology: /\b(oncology|oncologic)\b/i,
};

export function matchUnits(question: string): Department[] {
  return departments.filter((unit) => unitAliases[unit.id]?.test(question));
}

/** Route only to questions the selected source and tools can answer. */
export function scopeLimitation(question: string, mode: DataMode): string | undefined {
  if (question.length > 1600) return "Please shorten the question to one operational decision and try again.";
  if (clinicalRequest.test(question)) {
    return "Individual care decisions are outside this workspace. Ask about aggregate bed use, staffing coverage, or hospital flow.";
  }
  if (mode === "public") {
    if (wantsForecast.test(question) || /\b(today|right now|this (?:shift|week|month)|tonight|currently|live|current census|current staffing|boarding|boarders|wait times?|next (?:shift|week|month|year))\b/i.test(question)) {
      return "CMS cost reports cover a past fiscal period. Choose an annual measure such as bed utilization, payroll FTEs, or reported cost.";
    }
    if (!publicOnlyDomains.test(question)) return "This source supports U.S. hospital benchmarks for utilization, payroll staffing, and finances. Try a measure and a state.";
    return;
  }
  if (wantsForecast.test(question) && /\b(staff\w*|coverag\w*|payroll|revenue|discharges?|arrivals?|wait time)\b/i.test(question)) {
    return "The available forecast covers next-day bed occupancy. For staffing, waits, or discharges, ask for the observed snapshot.";
  }
  if (/\b(this afternoon|tonight|next (?:shift|week|month|year)|hourly|in \d+ hours?)\b/i.test(question) && /capacity|occupancy|predict|forecast|risk/i.test(question)) {
    return "The occupancy series has one observation per day and supports a one-day forecast. Ask for tomorrow’s occupancy or current staffed beds.";
  }
  if (/\b(annual|costs?|revenue|net income|cms|benchmark\w*)\b/i.test(question)) {
    return "For annual facility benchmarks, choose Public CMS data and specify a measure or state.";
  }
  if (!syntheticDomains.test(question) && !matchUnits(question).length && !wantsForecast.test(question)) {
    return "That question is outside the available operational measures. Ask about bed occupancy, staffing, patient flow, or scheduled operating room use.";
  }
}

export function syntheticIntent(question: string): WorkflowIntent {
  if (/\b(staff\w*|nurs\w*|coverage|shift\w*|roster|workforce)\b/i.test(question)) return "staffing";
  if (/\b(operating room|or utili[sz]ation|block time|surgery|surgical block|procedure\w*)\b/i.test(question)) return "surgery";
  if (/\b(wait\w*|board\w*|discharg\w*|flow|throughput|length of stay)\b/i.test(question)) return "patient-flow";
  if (/\b(beds?|capacity|occup\w*|census|spaces?)\b/i.test(question) || wantsForecast.test(question)) return "capacity";
  if (/\b(emergency|ed|er)\b/i.test(question)) return "patient-flow";
  return "overview";
}

const regionNames: Record<string, string> = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California",
  CO: "Colorado", CT: "Connecticut", DE: "Delaware", FL: "Florida", GA: "Georgia",
  HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas",
  KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland", MA: "Massachusetts",
  MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana",
  NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico",
  NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma",
  OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina",
  SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont",
  VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
  DC: "District of Columbia", PR: "Puerto Rico", GU: "Guam", VI: "Virgin Islands",
  AS: "American Samoa", MP: "Northern Mariana Islands",
};
export type Region = { code: string; name: string };
export const nationwide: Region = { code: "US", name: "U.S." };
const regionsByName = new Map(Object.entries(regionNames).map(([code, name]) => [name.toLowerCase(), code]));
const longNames = [...regionsByName.keys()].sort((a, b) => b.length - a.length).join("|");
const regionPattern = new RegExp(`\\b(${longNames}|[a-z]{2})\\b`, "gi");

export function publicRegions(question: string): Region[] {
  const cleaned = question.replace(/\bWashington,?\s+D\.?C\.?\b/gi, "District of Columbia");
  const result = new Map<string, Region>();
  for (const match of cleaned.matchAll(regionPattern)) {
    const word = match[0];
    const code = regionsByName.get(word.toLowerCase()) ??
      (word === word.toUpperCase() ? word : undefined);
    if (code && regionNames[code]) result.set(code, { code, name: regionNames[code] });
  }
  if (!result.size || /\b(national\w*|nationwide|United States|US)\b|\bU\.S\./i.test(question)) {
    result.set(nationwide.code, nationwide);
  }
  return [...result.values()];
}
