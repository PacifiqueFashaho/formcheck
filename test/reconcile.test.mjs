import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { reconcile } from "../src/reconcile.mjs";
import { diagnose } from "../src/diagnose.mjs";
import { parseCsv } from "../src/csv.mjs";

function example(name) {
  return readFileSync(new URL("../examples/" + name, import.meta.url));
}

const expected = parseCsv(example("expected.csv"), "expected");
const submissions = parseCsv(example("submissions.csv"), "submissions");
const answer = JSON.parse(example("expected-results.json").toString("utf8"));
const assignment = id => ({ assignment_id: id });
const visit = (id, status = "complete") => ({ assignment_id: id, status });

test("both synthetic CSVs reproduce the full hand-checked report", () => {
  assert.deepEqual(reconcile(expected, submissions), answer);
});

test("each input record appears exactly once and each group has one outcome", () => {
  const { summary, groups, invalid_id_rows } = reconcile(expected, submissions);
  for (const [records, key, invalid] of [
    [expected, "expected_rows", invalid_id_rows.expected],
    [submissions, "submission_rows", invalid_id_rows.submissions],
  ]) {
    const rows = groups.flatMap(group => group[key]).concat(invalid);
    assert.deepEqual(rows.sort((a, b) => a - b), records.map((_, i) => i + 1));
  }
  assert.equal(new Set(groups.map(group => group.id)).size, groups.length);
  assert.equal(groups.length,
    summary.distinct_expected_ids + summary.distinct_submitted_ids - summary.ids_in_both);
  assert.equal(Object.values(summary.groups_by_outcome).reduce((a, b) => a + b, 0), groups.length);
});

test("empty inputs produce an empty report with zero counts", () => {
  const { groups, invalid_id_rows, summary } = reconcile([], []);
  assert.deepEqual(groups, []);
  assert.deepEqual(invalid_id_rows, { expected: [], submissions: [] });
  assert.equal(summary.ids_in_both, 0);
  assert.deepEqual(Object.values(summary.groups_by_outcome), [0, 0, 0, 0, 0, 0, 0]);
});

test("an empty side leaves the other side missing or unexpected", () => {
  assert.equal(reconcile([assignment("A")], []).groups[0].outcome, "missing");
  assert.equal(reconcile([], [visit("B")]).groups[0].outcome, "unexpected");
});

test("only outer spaces and tabs are removed, preserving ID identity", () => {
  const ids = ["001", "1", "a", "A", "a b", "a  b", "\u00a0A", "A\n", "é", "__proto__"];
  const rows = ids.map(id => assignment(" \t" + id + "\t "));
  const report = reconcile(rows, ids.map(id => visit(id)));
  assert.deepEqual(report.groups.map(group => group.id), ids);
  assert.equal(report.summary.groups_by_outcome.complete, ids.length);
});

test("empty IDs stay separate even when they occupy matching row positions", () => {
  const report = reconcile([assignment(""), assignment(" \t")], [visit(" "), visit("")]);
  assert.deepEqual(report.invalid_id_rows, { expected: [1, 2], submissions: [1, 2] });
  assert.deepEqual(report.groups, []);
  assert.equal(report.summary.ids_in_both, 0);
});

test("ambiguous assignments take priority with zero or multiple visits", () => {
  const rows = ["A", "B", "A", "B"].map(assignment);
  assert.deepEqual(reconcile(rows, [visit("B"), visit("B")]).groups, [
    { id: "A", expected_rows: [1, 3], submission_rows: [], outcome: "ambiguous_assignment" },
    { id: "B", expected_rows: [2, 4], submission_rows: [1, 2], outcome: "ambiguous_assignment" },
  ]);
});

test("repeated visits keep all references, including those outside the roster", () => {
  const visits = [visit("X"), visit("A", "incomplete"), visit("X"), visit("A"), visit("A")];
  assert.deepEqual(reconcile([assignment("A")], visits).groups, [
    { id: "A", expected_rows: [1], submission_rows: [2, 4, 5], outcome: "multiple_submissions" },
    { id: "X", expected_rows: [], submission_rows: [1, 3], outcome: "unexpected" },
  ]);
});

test("only the two exact status codes are recognized after trimming", () => {
  for (const [value, outcome] of [
    ["\tcomplete ", "complete"], [" incomplete\t", "incomplete"],
    ["Complete", "unknown_status"], [" ", "unknown_status"], ["pending", "unknown_status"],
  ]) {
    const result = reconcile([assignment("A")], [visit("A", value)]);
    assert.equal(result.groups[0].outcome, outcome);
  }
});

test("malformed records fail with a source and row instead of coercing data", () => {
  assert.throws(() => reconcile(null, []), /expected must be an array/);
  assert.throws(() => reconcile([], {}), /submissions must be an array/);
  assert.throws(() => reconcile([assignment("A"), assignment(1)], []), /expected row 2: assignment_id/);
  assert.throws(() => reconcile([], [null]), /submissions row 1: assignment_id/);
  assert.throws(() => reconcile([], [assignment("A")]), /submissions row 1: status/);
});

test("changing record order preserves totals and outcomes by ID", () => {
  const result = reconcile([...expected].reverse(), [...submissions].reverse());
  assert.deepEqual(result.summary, answer.summary);
  const outcomes = report => new Map(report.groups.map(g => [g.id, g.outcome]));
  assert.deepEqual(outcomes(result), outcomes(answer));
});

test("frozen inputs are preserved and runs share no mutable results", () => {
  const rows = Object.freeze([Object.freeze(assignment(" A "))]);
  const visits = Object.freeze([Object.freeze(visit("A", " complete "))]);
  const first = reconcile(rows, visits);
  first.groups[0].expected_rows.push(99);
  first.summary.groups_by_outcome.complete = 0;
  const second = reconcile(rows, visits);
  assert.deepEqual(second.groups[0].expected_rows, [1]);
  assert.equal(second.summary.groups_by_outcome.complete, 1);
  assert.equal(rows[0].assignment_id, " A ");
});

test("the synthetic round yields ten flagged IDs and four separate blank records", () => {
  const { report, findings } = diagnose(expected, submissions);
  assert.deepEqual(report, answer);
  assert.deepEqual(findings.map(f => [f.code, f.id, f.expected_rows, f.submission_rows]), [
    ["multiple_submissions", "HH002", [2], [1, 5]],
    ["missing", "HH003", [3], []],
    ["incomplete", "HH004", [4], [3]],
    ["multiple_submissions", "HH005", [5], [7, 8]],
    ["missing", "001", [6], []],
    ["ambiguous_assignment", "HH006", [8, 9], [9]],
    ["unknown_status", "HH007", [12], [12]],
    ["missing", "HH008", [13], []],
    ["unexpected", "HH999", [], [6]],
    ["unexpected", "hh008", [], [13]],
    ["invalid_id", null, [10], []],
    ["invalid_id", null, [11], []],
    ["invalid_id", null, [], [10]],
    ["invalid_id", null, [], [11]],
  ]);
  for (const finding of findings) {
    assert.ok(finding.reason.trim());
    assert.ok(finding.next_step.trim());
  }
  assert.match(findings.find(f => f.id === "HH002").next_step, /possible repeat upload/);
  assert.match(findings.find(f => f.id === "HH005").next_step, /return visits/);
});
