import { parseCheckCsv } from "./csv.mjs";
import { diagnose } from "./diagnose.mjs";
import { trimEdges } from "./reconcile.mjs";

// The table and chart share these labels. Counts always come from the findings.
export const categories = {
  invalid_id: "Blank ID",
  missing: "Missing submission",
  multiple_submissions: "Multiple submissions",
  unexpected: "Unexpected ID",
  incomplete: "Incomplete",
  ambiguous_assignment: "Ambiguous assignment",
  unknown_status: "Unknown status",
};

export function overview(files, mapping, statusCodes, onStage) {
  onStage?.("assignments");
  const expected = parseCheckCsv(files.expected.bytes, "expected", mapping.expected);
  onStage?.("submissions");
  const submissions = parseCheckCsv(files.submissions.bytes, "submissions", mapping.submissions);
  onStage?.("reconcile");
  const { report, findings } = diagnose(expected, submissions, statusCodes);
  onStage?.("report");
  const counts = new Map();
  for (const item of findings) counts.set(item.code, (counts.get(item.code) ?? 0) + 1);
  const breakdown = Object.keys(categories)
    .filter(code => counts.has(code))
    .map(code => ({ code, count: counts.get(code) }))
    .sort((a, b) => b.count - a.count);
  return {
    summary: report.summary, findings, breakdown,
    invalidExpected: report.invalid_id_rows.expected.length,
    invalidSubmitted: report.invalid_id_rows.submissions.length,
  };
}

// Search only the ID. Matching reason text or row numbers would give false hits.
export function filterFindings(findings, code = "", search = "") {
  const query = trimEdges(search);
  if (!code && !query) return findings;
  return findings.filter(item =>
    (!code || item.code === code) && (!query || item.id?.includes(query)));
}

// Fixed labels and nonnegative counts keep user-controlled text out of spreadsheets.
export function summaryCsv({ summary, findings, invalidExpected, invalidSubmitted }) {
  const rows = ["metric,count"];
  function add(metric, count) {
    if (!Number.isSafeInteger(count) || count < 0) throw new TypeError("Invalid count for " + metric);
    rows.push(metric + "," + count);
  }
  for (const key of ["expected_records", "submission_records", "distinct_expected_ids",
    "distinct_submitted_ids", "ids_in_both"]) {
    add(key, summary[key]);
  }
  add("invalid_expected_ids", invalidExpected);
  add("invalid_submitted_ids", invalidSubmitted);
  for (const key of ["complete", "incomplete", "unknown_status", "missing",
    "multiple_submissions", "ambiguous_assignment", "unexpected"]) {
    add("groups_" + key, summary.groups_by_outcome[key]);
  }
  add("findings", findings.length);
  return rows.join("\r\n") + "\r\n";
}
