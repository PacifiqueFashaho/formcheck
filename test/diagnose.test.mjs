import assert from "node:assert/strict";
import test from "node:test";
import { diagnose } from "../src/diagnose.mjs";

const assignment = id => ({ assignment_id: id });
const visit = (id, status = "complete", visit_no) => ({ assignment_id: id, status, visit_no });

test("empty inputs and clean matches produce no work for the supervisor", () => {
  assert.deepEqual(diagnose([], []).findings, []);
  assert.deepEqual(diagnose([assignment(" 1")], [visit("1", "complete\t")]).findings, []);
});

test("blank IDs are separate findings with a source and a single data row", () => {
  const { findings } = diagnose([assignment("\t")], [visit("  "), visit("")]);
  assert.deepEqual(findings.map(f => [f.id, f.expected_rows, f.submission_rows]), [
    [null, [1], []], [null, [], [1]], [null, [], [2]],
  ]);
  assert.match(findings[0].next_step, /roster/);
  assert.match(findings[1].next_step, /form/);
});

test("an ambiguous roster takes priority over absent or repeated visits", () => {
  const rows = ["A", "B", "A", "B"].map(assignment);
  const { findings } = diagnose(rows, [visit("B"), visit("B")]);
  assert.deepEqual(findings.map(f => [f.code, f.expected_rows, f.submission_rows]), [
    ["ambiguous_assignment", [1, 3], []],
    ["ambiguous_assignment", [2, 4], [1, 2]],
  ]);
});

test("an unexpected ID with several submissions produces one review item", () => {
  const { findings } = diagnose([], [visit("Z"), visit("Z", "pending")]);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].code, "unexpected");
  assert.match(findings[0].reason, /2 submissions/);
  assert.deepEqual(findings[0].submission_rows, [1, 2]);
});

test("visit evidence is independent of export order and never selects a winner", () => {
  const rows = [assignment("A")];
  const visits = [visit("A", "complete", "1"), visit("A", "incomplete", "01")];
  const forward = diagnose(rows, visits);
  const reverse = diagnose(rows, [...visits].reverse());
  assert.deepEqual(forward, reverse);
  assert.equal(forward.report.summary.groups_by_outcome.complete, 0);
  assert.match(forward.findings[0].reason, /distinct visit number/);
});

test("a known repeat remains visible when another visit number is missing", () => {
  const { findings } = diagnose([assignment("X")], [
    visit("X", "complete", " 2\t"), visit("X"), visit("X", "incomplete", "2"),
  ]);
  assert.equal(findings.length, 1);
  assert.match(findings[0].reason, /more than once/);
  assert.match(findings[0].next_step, /possible repeat upload/);
  assert.deepEqual(findings[0].submission_rows, [1, 2, 3]);
});

test("partial or unusable visit numbers cannot establish distinct visits", () => {
  for (const value of [undefined, null, 2, "", " \t"]) {
    const { findings } = diagnose([assignment("X")], [
      visit("X", "complete", "1"), visit("X", "complete", value),
    ]);
    assert.match(findings[0].reason, /unavailable/);
    assert.equal(findings[0].code, "multiple_submissions");
  }
});

test("a blank status and an unrecognized code call for different explanations", () => {
  const { findings } = diagnose([assignment("A"), assignment("B")],
    [visit("B", "Complete"), visit("A", "\t ")]);
  assert.deepEqual(findings.map(f => f.code), ["unknown_status", "unknown_status"]);
  assert.match(findings[0].reason, /blank status/);
  assert.match(findings[1].reason, /recognized code/);
});

test("diagnostic prose excludes IDs, raw statuses, visit numbers and unrelated fields", () => {
  const expected = [assignment("private-id"), assignment("private-other")];
  const submissions = [
    { ...visit("private-id", "private-status"), note: "private-note" },
    visit("private-other", "complete", "private-visit"),
    visit("private-other", "complete", "private-visit"),
  ];
  for (const f of diagnose(expected, submissions).findings) {
    assert.doesNotMatch(f.reason + f.next_step, /private-/);
    assert.doesNotMatch(JSON.stringify(f), /private-(status|note|visit)/);
  }
});

test("editing a finding cannot change the report, input records or a later run", () => {
  const expected = Object.freeze([Object.freeze(assignment("A"))]);
  const submissions = Object.freeze([Object.freeze(visit("A", "incomplete"))]);
  const { report, findings } = diagnose(expected, submissions);
  findings[0].expected_rows.push(8);
  findings[0].submission_rows.length = 0;
  findings[0].reason = "";
  assert.deepEqual(report.groups[0].expected_rows, [1]);
  assert.deepEqual(report.groups[0].submission_rows, [1]);
  assert.match(diagnose(expected, submissions).findings[0].reason, /incomplete/);
});

test("invalid input still fails before any review list is returned", () => {
  assert.throws(() => diagnose([assignment("A")], [assignment("A")]), /submissions row 1: status/);
  assert.throws(() => diagnose([assignment(1)], []), /expected row 1: assignment_id/);
});
