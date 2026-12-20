import { reconcile, trimEdges } from "./reconcile.mjs";

// Visit numbers can guide a review, but row order cannot establish chronology.
function reviewVisits(rows, submissions) {
  const visits = new Set();
  let hasGaps = false;
  let repeated = false;
  for (const row of rows) {
    const value = submissions[row - 1].visit_no;
    const visit = typeof value === "string" ? trimEdges(value) : "";
    if (!visit) hasGaps = true;
    else if (visits.has(visit)) repeated = true;
    else visits.add(visit);
  }

  const count = `${rows.length} submissions share this assignment ID.`;
  if (repeated) {
    return {
      reason: `${count} At least one visit number appears more than once.`,
      next_step: "Compare the visit log and upload history for a possible repeat upload. Verify each visit before counting it.",
    };
  }
  if (hasGaps) {
    return {
      reason: `${count} Some or all visit numbers are unavailable.`,
      next_step: "Check the field log and upload history to distinguish separate visits from repeated uploads.",
    };
  }
  return {
    reason: `${count} Each has a distinct visit number.`,
    next_step: "Confirm any return visits in the field log and check which outcome the survey protocol accepts.",
  };
}

function explain(group, submissions) {
  const { outcome, expected_rows, submission_rows } = group;
  switch (outcome) {
    case "missing":
      return {
        reason: "No submission in this export matches the assigned ID.",
        next_step: "Check the export cutoff, pending uploads and field log before scheduling another visit.",
      };
    case "unexpected":
      return {
        reason: submission_rows.length === 1
          ? "The submitted ID is absent from the assignment list."
          : `${submission_rows.length} submissions share an ID absent from the assignment list.`,
        next_step: "Verify the survey round and assignment list version, then check spelling, case and leading zeros.",
      };
    case "ambiguous_assignment":
      return {
        reason: `${expected_rows.length} assignments share this ID, so it cannot identify a single assignment.`,
        next_step: "Compare the assignment records with the supervisor’s roster before attributing visits or scheduling follow-up.",
      };
    case "multiple_submissions":
      return reviewVisits(submission_rows, submissions);
    case "incomplete":
      return {
        reason: "The only matching submission is marked incomplete.",
        next_step: "Review the recorded reason and the survey’s follow-up policy before arranging another visit.",
      };
    case "unknown_status": {
      const status = trimEdges(submissions[submission_rows[0] - 1].status);
      return {
        reason: status === ""
          ? "The matching submission has a blank status."
          : "The status does not match any recognized code for this check.",
        next_step: "Confirm the status against the original form and compare the configured codes with the survey codebook.",
      };
    }
    default:
      throw new Error("Missing diagnostic guidance for a reconciliation outcome");
  }
}

/**
 * Return the unchanged reconciliation report plus an ordered list of findings.
 * Each finding owns its row lists. Free text never interpolates source values.
 */
export function diagnose(expected, submissions, statusCodes) {
  const report = reconcile(expected, submissions, statusCodes);
  const findings = [];
  for (const group of report.groups) {
    if (group.outcome === "complete") continue;
    findings.push({
      code: group.outcome,
      id: group.id,
      expected_rows: [...group.expected_rows],
      submission_rows: [...group.submission_rows],
      ...explain(group, submissions),
    });
  }

  // Blank IDs have no shared key, even if both files have a blank at the same row.
  for (const side of ["expected", "submissions"]) {
    const isAssignment = side === "expected";
    for (const row of report.invalid_id_rows[side]) {
      findings.push({
        code: "invalid_id",
        id: null,
        expected_rows: isAssignment ? [row] : [],
        submission_rows: isAssignment ? [] : [row],
        reason: isAssignment
          ? "The assignment has a blank ID and cannot be matched."
          : "The submission has a blank ID and cannot be matched.",
        next_step: isAssignment
          ? "Check the original roster for the assigned ID. Never infer an ID from the row number."
          : "Ask the field team to verify the ID against the original form and visit log.",
      });
    }
  }
  return { report, findings };
}
