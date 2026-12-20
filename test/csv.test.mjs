import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { CsvError, parseCsv } from "../src/csv.mjs";
import { diagnose } from "../src/diagnose.mjs";

const expected = input => parseCsv(input, "expected");
const submissions = input => parseCsv(input, "submissions");

function rejects(parse, input, code, location = {}) {
  assert.throws(() => parse(input), error => {
    assert.ok(error instanceof CsvError);
    assert.equal(error.source, parse === expected ? "expected" : "submissions");
    assert.equal(error.code, code);
    for (const [field, value] of Object.entries(location)) assert.equal(error[field], value);
    assert.doesNotMatch(error.message, /private/);
    return true;
  });
}

test("UTF-8 bytes, BOM, reordered headers and quoted text preserve string values", () => {
  const csv = '\uFEFF"status", \tassignment_id ,visit_no,note\r\ncomplete,001,02,"你好, ""café"""\r\n';
  const rows = [{ status: "complete", assignment_id: "001", visit_no: "02", note: '你好, "café"' }];
  assert.deepEqual(submissions(csv), rows);
  assert.deepEqual(submissions(new TextEncoder().encode(csv)), rows);
  assert.deepEqual(expected("assignment_id\n  A\t "), [{ assignment_id: "  A\t " }]);
});

test("CR, LF and CRLF separate records only outside quotes", () => {
  for (const eol of ["\r", "\n", "\r\n"]) {
    const csv = ['assignment_id,note', 'A,"first' + eol + 'second"', 'B,""""'].join(eol);
    const rows = [{ assignment_id: "A", note: "first" + eol + "second" }, { assignment_id: "B", note: '"' }];
    assert.deepEqual(expected(csv), rows);
    assert.deepEqual(expected(csv + eol), rows);
  }
});

test("multiline records preserve one-based data row references for diagnostics", () => {
  const left = expected('assignment_id,note\n"AB,01","one\ntwo"\nB,\n"",x\n');
  const right = submissions('assignment_id,status\n"AB,01",complete\nB,');
  const { report, findings } = diagnose(left, right);
  assert.equal(report.summary.groups_by_outcome.complete, 1);
  assert.deepEqual(findings.map(f => [f.code, f.expected_rows, f.submission_rows]), [
    ["unknown_status", [2], [2]], ["invalid_id", [3], []],
  ]);
});

test("header-only input is valid and a single final newline adds no record", () => {
  assert.deepEqual(expected("assignment_id"), []);
  assert.deepEqual(submissions("status,assignment_id\r\n"), []);
  assert.deepEqual(expected('assignment_id\n\n""\n'), [{ assignment_id: "" }, { assignment_id: "" }]);
  assert.deepEqual(submissions("assignment_id,status\n,"), [{ assignment_id: "", status: "" }]);
});

test("empty and BOM-only files, blank labels and collisions after trimming fail", () => {
  for (const input of ["", "\uFEFF"]) rejects(expected, input, "missing_header", { row: 0 });
  rejects(expected, "assignment_id,\t ", "blank_header", { row: 0, column: 2 });
  rejects(expected, 'assignment_id,"private", private ', "duplicate_header", { column: 3 });
  rejects(submissions, "assignment_id,status,status", "duplicate_header", { column: 3 });
});

test("fixed column names are checked even without data rows", () => {
  rejects(expected, "Assignment_ID\nprivate", "missing_column", { row: 0 });
  rejects(submissions, "assignment_id,visit_no", "missing_column", { row: 0 });
  rejects(submissions, "status", "missing_column", { row: 0 });
  rejects(submissions, "assignment_id;status\nA;complete", "missing_column");
});

test("ragged records fail with the record, starting line and first unmatched column", () => {
  rejects(submissions, 'assignment_id,status\r\n"private\r\nid",complete\r\nprivate',
    "field_count", { row: 2, line: 4, column: 2 });
  rejects(expected, "assignment_id,note\nprivate,x,", "field_count", { row: 1, line: 2, column: 3 });
  rejects(expected, "assignment_id,note\nA,x\n\n", "field_count", { row: 2, line: 3 });
});

test("malformed quoting is rejected without leaking the offending value", () => {
  rejects(expected, 'assignment_id\npriva"te', "unexpected_quote", { row: 1, line: 2, column: 1 });
  rejects(expected, 'assignment_id\n"private" x', "after_quote", { row: 1, column: 1 });
  rejects(submissions, 'assignment_id,status\nA,"private\nmore', "unclosed_quote",
    { row: 1, line: 3, column: 2 });
  rejects(expected, '"assignment_id', "unclosed_quote", { row: 0, line: 1 });
});

test("invalid UTF-8 and NUL bytes fail before reporting", () => {
  rejects(expected, Buffer.from([0x61, 0xc3, 0x28]), "invalid_utf8", { row: null });
  rejects(expected, 'assignment_id\n"private\0"', "nul_character", { row: 1 });
});

test("invalid caller input cannot silently select another schema", () => {
  assert.throws(() => parseCsv("assignment_id", "other"), TypeError);
  assert.throws(() => expected(null), TypeError);
});

test("special column names remain data and formula-like text stays literal", () => {
  const [record] = expected("assignment_id,__proto__,constructor\n=1+1,own,text");
  assert.equal(record.assignment_id, "=1+1");
  assert.equal(Object.getPrototypeOf(record), Object.prototype);
  assert.ok(Object.hasOwn(record, "__proto__"));
  assert.equal(record.__proto__, "own");
  assert.equal(record.constructor, "text");
});

function check(...files) {
  return spawnSync(process.execPath, ["check.mjs", ...files], {
    cwd: fileURLToPath(new URL("../", import.meta.url)),
    encoding: "utf8",
  });
}

test("the local command reports counts without exporting identifiers or findings", () => {
  const run = check("examples/expected.csv", "examples/submissions.csv");
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stderr, "");
  const summary = JSON.parse(run.stdout);
  assert.equal(summary.findings, 14);
  assert.equal(summary.invalid_expected_ids, 2);
  assert.equal(summary.invalid_submitted_ids, 2);
  assert.doesNotMatch(run.stdout, /HH00|expected_rows|submission_rows|next_step/);
});

test("the command prints no partial summary on a failed second input", () => {
  for (const input of ["examples/expected.csv", "examples/private-missing.csv"]) {
    const run = check("examples/expected.csv", input);
    assert.equal(run.status, 1);
    assert.equal(run.stdout, "");
    assert.match(run.stderr, /^submissions/);
    assert.doesNotMatch(run.stderr, /private|HH00|examples/);
  }
  assert.equal(check().status, 2);
});

test("the command maps independent headers and emits only the aggregate result", () => {
  const run = check("examples/roster.csv", "examples/visits.csv",
    "--expected-id", "household_code", "--submission-id", "Respondent ID",
    "--status=interview_status", "--visit-no", "visit_number");
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stderr, "");
  const result = JSON.parse(run.stdout);
  assert.equal(result.findings, 4);
  assert.equal(result.ids_in_both, 3);
  assert.deepEqual(result.groups_by_outcome, {
    complete: 1, incomplete: 1, unknown_status: 0, missing: 1,
    multiple_submissions: 1, ambiguous_assignment: 0, unexpected: 1,
  });
  assert.doesNotMatch(run.stdout, /HH00|HH999|household_code|Respondent ID/);
});

test("a bad mapping returns no summary and does not echo the chosen header", () => {
  for (const options of [["--status", "private-header"], ["--visit-no", "assignment_id"], ["--status", "  "]]) {
    const run = check("examples/expected.csv", "examples/submissions.csv", ...options);
    assert.equal(run.status, 1);
    assert.equal(run.stdout, "");
    assert.match(run.stderr, /submissions, header/);
    assert.doesNotMatch(run.stderr, /private|examples|HH00/);
  }
});

test("unknown, repeated or incomplete flags are usage errors", () => {
  for (const options of [["--private-typo"], ["--expected-id", "id", "--expected-id", "key"], ["--status"]]) {
    const run = check("examples/expected.csv", "examples/submissions.csv", ...options);
    assert.equal(run.status, 2);
    assert.equal(run.stdout, "");
    assert.match(run.stderr, /Usage/);
    assert.doesNotMatch(run.stderr, /private-typo/);
  }
});

test("help lists all four mapping choices without requiring files", () => {
  const run = check("--help");
  assert.equal(run.status, 0);
  for (const flag of ["--expected-id", "--submission-id", "--status", "--visit-no"]) {
    assert.ok(run.stdout.includes(flag));
  }
});
