import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { CsvError, parseCsv } from "../src/csv.mjs";
import { diagnose } from "../src/diagnose.mjs";

const roster = input => parseCsv(input, "expected", { assignment_id: "household_code" });
const visits = (input, mapping) => parseCsv(input, "submissions", mapping);
const example = file => readFileSync(new URL("../examples/" + file, import.meta.url));

test("independent mappings retain IDs, row numbers, statuses and visit evidence", () => {
  const expected = roster(example("roster.csv"));
  const submissions = visits(example("visits.csv"), {
    assignment_id: "Respondent ID", status: "interview_status", visit_no: "visit_number",
  });
  assert.deepEqual(expected[0], { assignment_id: "001", route: "A" });
  const { report, findings } = diagnose(expected, submissions);
  assert.deepEqual(report.groups.map(g => [g.id, g.outcome, g.expected_rows, g.submission_rows]), [
    ["001", "complete", [1], [2]],
    ["1", "incomplete", [2], [3]],
    ["HH003", "multiple_submissions", [3], [1, 4]],
    ["HH004", "missing", [4], []],
    ["HH999", "unexpected", [], [5]],
  ]);
  assert.equal(findings.length, 4);
  assert.match(findings.find(f => f.id === "HH003").reason, /distinct visit number/);
});

test("partial overrides use defaults and leave blank cells for diagnostics", () => {
  const mapping = Object.freeze({ status: " outcome\t" });
  const rows = visits("assignment_id,\toutcome ,visit_no\nA,,01\n,complete,2", mapping);
  assert.deepEqual(rows[0], { assignment_id: "A", status: "", visit_no: "01" });
  const { findings } = diagnose([{ assignment_id: "A" }], rows);
  assert.deepEqual(findings.map(f => f.code), ["unknown_status", "invalid_id"]);
  assert.deepEqual(mapping, { status: " outcome\t" });
});

test("quoted and non-English headers work without altering field contents", () => {
  const parsed = visits('\uFEFF"ID, ménage",結果,note\r\n" 001 ",complete,"one\ntwo"', {
    assignment_id: "ID, ménage", status: "結果",
  });
  assert.deepEqual(parsed, [{ assignment_id: " 001 ", status: "complete", note: "one\ntwo" }]);
});

test("explicit mappings win over existing defaults in either column order", () => {
  const options = { assignment_id: "key", status: "result", visit_no: "round" };
  const result = [{ assignment_id: "A", status: "complete", visit_no: "2", note: "keep" }];
  assert.deepEqual(visits("key,status,round,visit_no,result,assignment_id,note\nA,other,2,9,complete,B,keep", options), result);
  assert.deepEqual(visits("note,assignment_id,result,visit_no,round,status,key\nkeep,B,complete,9,2,other,A", options), result);
  assert.throws(() => roster("household_code,assignment_id\nA"), { code: "field_count" });
});

test("swapped columns are read simultaneously from the original header", () => {
  assert.deepEqual(visits("assignment_id,status\ncomplete,A", { assignment_id: "status", status: "assignment_id" }),
    [{ assignment_id: "A", status: "complete" }]);
});

test("visit numbers are optional until a visit column is explicitly selected", () => {
  assert.deepEqual(visits("assignment_id,status\nA,complete"), [{ assignment_id: "A", status: "complete" }]);
  assert.throws(() => visits("assignment_id,status,visit_no", { visit_no: "attempt" }),
    { code: "missing_column", source: "submissions", row: 0 });
});

test("a misspelled mapping cannot fall back to a default, even for an empty dataset", () => {
  assert.deepEqual(roster("household_code"), []);
  assert.throws(() => roster("assignment_id,Household_code"), { code: "missing_column", source: "expected" });
  assert.throws(() => visits("assignment_id,status\nprivate-id,private-status", { status: "private-name" }), error => {
    assert.ok(error instanceof CsvError);
    assert.equal(error.code, "missing_column");
    assert.equal(error.row, 0);
    assert.match(error.message, /status/);
    assert.doesNotMatch(error.message, /private/);
    return true;
  });
});

test("mapping conflicts include implicit defaults and trimmed aliases", () => {
  for (const mapping of [
    { assignment_id: "status" },
    { visit_no: "status" },
    { assignment_id: "\tother", status: "other " },
  ]) {
    assert.throws(() => visits("assignment_id,status,other", mapping),
      { code: "column_conflict", row: 0, source: "submissions" });
  }
  assert.throws(() => roster("household_code, household_code "), { code: "duplicate_header" });
});

test("unsupported roles and malformed mappings fail before any data is returned", () => {
  for (const invalid of [null, false, [], new Map(), "key"]) {
    assert.throws(() => visits("assignment_id,status", invalid), TypeError);
  }
  for (const bad of ["", " \t", null, undefined, 5, ["status"]]) {
    assert.throws(() => visits("assignment_id,status", { status: bad }), { code: "invalid_mapping" });
  }
  assert.throws(() => parseCsv("assignment_id,status", "expected", { status: "status" }),
    { code: "invalid_mapping" });
  assert.throws(() => visits("assignment_id,status", { statuz: "result" }), { code: "invalid_mapping" });
});

test("special property names can be selected as ordinary headers", () => {
  const parsed = visits("__proto__,constructor,toString\nA,complete,01", {
    assignment_id: "__proto__", status: "constructor", visit_no: "toString",
  });
  assert.deepEqual(parsed, [{ assignment_id: "A", status: "complete", visit_no: "01" }]);
  assert.throws(() => visits("assignment_id,status", JSON.parse('{"__proto__":"private"}')),
    { code: "invalid_mapping" });
});
