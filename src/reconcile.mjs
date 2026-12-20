// String.trim() would also remove significant characters such as nonbreaking spaces.
export function trimEdges(text) {
  let first = 0;
  let end = text.length;
  while (first < end && (text[first] === " " || text[first] === "\t")) first++;
  while (end > first && (text[end - 1] === " " || text[end - 1] === "\t")) end--;
  return text.slice(first, end);
}

export const defaultStatusCodes = Object.freeze({
  complete: Object.freeze(["complete"]),
  incomplete: Object.freeze(["incomplete"]),
});

export class StatusCodeError extends TypeError {
  constructor(message, field) {
    super(message);
    this.name = "StatusCodeError";
    this.field = field;
  }
}

// Resolve both lists once per check. Error messages never echo supplied values.
function statusLookup(codes = {}) {
  if (!codes || typeof codes !== "object" ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(codes)) ||
      Object.keys(codes).some(key => !Object.hasOwn(defaultStatusCodes, key))) {
    throw new StatusCodeError("Use a status code object with only complete and incomplete lists.");
  }

  const lookup = new Map();
  for (const field of Object.keys(defaultStatusCodes)) {
    const list = Object.hasOwn(codes, field) ? codes[field] : defaultStatusCodes[field];
    if (!Array.isArray(list) || !list.length) {
      throw new StatusCodeError(`Provide at least one ${field} code in a list.`, field);
    }
    for (const [index, value] of list.entries()) {
      const code = typeof value === "string" ? trimEdges(value) : "";
      const where = `${field} code on line ${index + 1}`;
      if (!code || /[\r\n]/.test(code)) {
        throw new StatusCodeError(`Enter a nonblank, single-line ${where}.`, field);
      }
      if (lookup.has(code)) {
        const problem = lookup.get(code) === field
          ? `Remove the repeated ${where}.`
          : `The ${where} is also a complete code. Choose a different code for one list.`;
        throw new StatusCodeError(problem, field);
      }
      lookup.set(code, field);
    }
  }
  return lookup;
}

function indexRows(records, side, groups) {
  if (!Array.isArray(records)) {
    throw new TypeError(`${side} must be an array of records`);
  }
  const isSubmission = side === "submissions";
  const invalid = [];

  for (const [index, record] of records.entries()) {
    const row = index + 1;
    if (typeof record?.assignment_id !== "string") {
      throw new TypeError(`${side} row ${row}: assignment_id must be a string`);
    }
    if (isSubmission && typeof record.status !== "string") {
      throw new TypeError(`submissions row ${row}: status must be a string`);
    }

    const id = trimEdges(record.assignment_id);
    if (id === "") {
      invalid.push(row);
      continue;
    }

    let group = groups.get(id);
    if (!group) {
      group = { id, expected_rows: [], submission_rows: [] };
      groups.set(id, group);
    }
    const rows = isSubmission ? group.submission_rows : group.expected_rows;
    rows.push(row);
  }
  return invalid;
}

// Apply the first matching rule only after both sets of row references are complete.
function classify({ expected_rows, submission_rows }, submissions, lookup) {
  if (expected_rows.length > 1) return "ambiguous_assignment";
  if (expected_rows.length === 0) return "unexpected";
  if (submission_rows.length === 0) return "missing";
  if (submission_rows.length > 1) return "multiple_submissions";

  const status = trimEdges(submissions[submission_rows[0] - 1].status);
  return lookup.get(status) ?? "unknown_status";
}

/**
 * Reconcile a single survey round without modifying the input records.
 * Row numbers are one-based within each input and exclude any CSV header.
 * @param {Array<{assignment_id: string}>} expected
 * @param {Array<{assignment_id: string, status: string}>} submissions
 * @param {{complete?: string[], incomplete?: string[]}} [statusCodes] Override either list for this check.
 */
export function reconcile(expected, submissions, statusCodes) {
  const lookup = statusLookup(statusCodes);
  const byId = new Map();
  const invalid_id_rows = {
    expected: indexRows(expected, "expected", byId),
    submissions: indexRows(submissions, "submissions", byId),
  };
  const summary = {
    expected_records: expected.length,
    submission_records: submissions.length,
    distinct_expected_ids: 0,
    distinct_submitted_ids: 0,
    ids_in_both: 0,
    groups_by_outcome: {
      complete: 0,
      incomplete: 0,
      unknown_status: 0,
      missing: 0,
      multiple_submissions: 0,
      ambiguous_assignment: 0,
      unexpected: 0,
    },
  };

  const groups = Array.from(byId.values());
  for (const group of groups) {
    const hasAssignment = group.expected_rows.length > 0;
    const hasSubmission = group.submission_rows.length > 0;
    if (hasAssignment) summary.distinct_expected_ids++;
    if (hasSubmission) summary.distinct_submitted_ids++;
    if (hasAssignment && hasSubmission) summary.ids_in_both++;

    group.outcome = classify(group, submissions, lookup);
    summary.groups_by_outcome[group.outcome]++;
  }
  return { summary, invalid_id_rows, groups };
}
