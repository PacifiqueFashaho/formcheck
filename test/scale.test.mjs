import assert from "node:assert/strict";
import test from "node:test";
import { syntheticRound } from "../bench/round.mjs";
import { parseCheckCsv, parseCsv } from "../src/csv.mjs";
import { diagnose } from "../src/diagnose.mjs";
import { filterFindings, overview, summaryCsv } from "../src/overview.mjs";

test("10,000 records in each file preserve counts, order and final record numbers", () => {
  const data = overview(syntheticRound(10000, 24), {});
  assert.deepEqual(data.summary, {
    expected_records: 10000, submission_records: 10000,
    distinct_expected_ids: 9000, distinct_submitted_ids: 9000, ids_in_both: 8500,
    groups_by_outcome: {
      complete: 6500, incomplete: 500, unknown_status: 500, missing: 500,
      multiple_submissions: 500, ambiguous_assignment: 500, unexpected: 500,
    },
  });
  assert.equal(data.findings.length, 4000);
  assert.equal(data.invalidExpected, 500);
  assert.equal(data.invalidSubmitted, 500);
  assert.deepEqual(data.findings.at(-1).submission_rows, [10000]);
  const [repeat] = filterFindings(data.findings, "multiple_submissions", "HH00009996");
  assert.deepEqual(repeat.expected_rows, [9997]);
  assert.deepEqual(repeat.submission_rows, [9996, 9997]);
  assert.match(repeat.reason, /distinct visit number/);
  assert.match(summaryCsv(data), /findings,4000\r\n$/);
});

test("full and reduced imports give identical diagnoses across mixed outcomes", () => {
  const files = syntheticRound(1000, 11);
  const run = parse => diagnose(parse(files.expected.bytes, "expected"),
    parse(files.submissions.bytes, "submissions"));
  assert.deepEqual(run(parseCheckCsv), run(parseCsv));
});

test("checks retain only selected roles and honor swapped columns and ignored visits", () => {
  const input = 'status,notes,assignment_id,visit_no,attempt\r\n"00""1","a,b\nc",complete,9,01';
  const map = { status: "assignment_id", assignment_id: "status", visit_no: "attempt" };
  const row = { assignment_id: '00"1', status: "complete" };
  assert.deepEqual(parseCheckCsv(input, "submissions", map), [{ ...row, visit_no: "01" }]);
  assert.deepEqual(parseCheckCsv(input, "submissions", { ...map, visit_no: null }), [row]);
  assert.deepEqual(parseCheckCsv("house,notes\n001,extra", "expected", { assignment_id: "house" }),
    [{ assignment_id: "001" }]);
  assert.equal(parseCsv(input, "submissions", map)[0].notes, "a,b\nc");
});

test("errors in unused columns still fail with the original record, line and column", () => {
  const prefix = 'assignment_id,status,notes\n' + 'A,complete,"a\nb"\n'.repeat(10000);
  for (const [tail, code] of [
    ["B,complete", "field_count"], ['B,complete,a"b', "unexpected_quote"],
    ['B,complete,"unfinished', "unclosed_quote"], ["B,complete,\0", "nul_character"],
  ]) {
    assert.throws(() => parseCheckCsv(prefix + tail, "submissions"),
      { code, row: 10001, line: 20002, column: 3 });
  }
});

test("a single ID with many submissions retains each visit and detects a late duplicate", () => {
  const lines = Array.from({ length: 20000 }, (_, i) => "A,complete," + (i + 1));
  const data = overview({
    expected: { bytes: "assignment_id\nA" },
    submissions: { bytes: ["assignment_id,status,visit_no", ...lines, "A,complete,1"].join("\n") },
  }, {});
  assert.equal(data.findings.length, 1);
  assert.equal(data.findings[0].submission_rows.length, 20001);
  assert.equal(data.findings[0].submission_rows.at(-1), 20001);
  assert.match(data.findings[0].reason, /more than once/);
});
