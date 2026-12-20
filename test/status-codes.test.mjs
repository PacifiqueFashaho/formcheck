import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { reconcile, StatusCodeError } from "../src/reconcile.mjs";
import { diagnose } from "../src/diagnose.mjs";
import { overview } from "../src/overview.mjs";

function classify(statuses, codes) {
  const expected = statuses.map((_, i) => ({ assignment_id: String(i) }));
  const submissions = expected.map((row, i) => ({ ...row, status: statuses[i] }));
  return reconcile(expected, submissions, codes).groups.map(g => g.outcome);
}

test("several localized and numeric strings map to each outcome without coercion", () => {
  const codes = {
    complete: [" 1\t", "Oui", "Terminé", "已完成", "Yes, verified"],
    incomplete: ["0", "No", "À revoir"],
  };
  assert.deepEqual(classify(["1", "01", "\tOui ", "oui", "Terminé", "已完成", "Yes, verified",
    "0", "No", "À revoir", "", " \t", "Yes,  verified", "\u00a01"], codes),
    ["complete", "unknown_status", "complete", "unknown_status", "complete", "complete", "complete",
      "incomplete", "incomplete", "incomplete", "unknown_status", "unknown_status", "unknown_status", "unknown_status"]);
});

test("an override replaces only its own list and is local to the current check", () => {
  const codes = Object.freeze({ complete: Object.freeze(["done"]) });
  const statuses = ["complete", "done", "incomplete"];
  assert.deepEqual(classify(statuses, codes), ["unknown_status", "complete", "incomplete"]);
  assert.deepEqual(classify(statuses, { incomplete: ["done"] }), ["complete", "incomplete", "unknown_status"]);
  assert.deepEqual(classify(statuses), ["complete", "unknown_status", "incomplete"]);
});

test("status codes are literal strings, including names of object properties", () => {
  const codes = { complete: ["__proto__", "constructor"], incomplete: ["toString"] };
  assert.deepEqual(classify(["__proto__", "constructor", "toString", "TOSTRING"], codes),
    ["complete", "complete", "incomplete", "unknown_status"]);
});

test("invalid lists and unknown options fail even without matching records", () => {
  for (const invalid of [null, false, [], "done", new Map(), { completed: ["done"] },
    { complete: [] }, { incomplete: null }, { complete: undefined }, { incomplete: "0" },
    { complete: [""] }, { incomplete: [" \t"] }, { complete: [1] }, { complete: ["a\nb"] },
    { complete: ["a\rb"] }, { incomplete: [undefined] }, { complete: [null] }]) {
    assert.throws(() => reconcile([], [], invalid), StatusCodeError);
  }
});

test("duplicates and overlaps fail after trimming, including conflicts with defaults", () => {
  for (const codes of [
    { complete: ["private-value", "\tprivate-value "] },
    { complete: ["private-value"], incomplete: [" private-value"] },
    { incomplete: ["complete"] }, { complete: ["incomplete"] },
  ]) {
    assert.throws(() => reconcile([], [], codes), error => {
      assert.ok(error instanceof StatusCodeError);
      assert.doesNotMatch(error.message, /private-value/);
      assert.match(error.message, /line \d/);
      return true;
    });
  }
  assert.deepEqual(classify(["YES", "yes"], { complete: ["YES"], incomplete: ["yes"] }),
    ["complete", "incomplete"]);
});

test("custom status codes cannot overrule invalid IDs or structural findings", () => {
  const expected = ["A", "A", "B", "C", ""].map(assignment_id => ({ assignment_id }));
  const submissions = ["A", "B", "B", "D", ""].map(assignment_id => ({ assignment_id, status: "yes" }));
  const { report, findings } = diagnose(expected, submissions, { complete: ["yes"] });
  assert.equal(report.summary.groups_by_outcome.complete, 0);
  assert.deepEqual(findings.map(f => f.code), [
    "ambiguous_assignment", "multiple_submissions", "missing", "unexpected", "invalid_id", "invalid_id",
  ]);
});

test("diagnostic messages keep codes private and distinguish blanks", () => {
  const { findings } = diagnose([{ assignment_id: "A" }, { assignment_id: "B" }],
    [{ assignment_id: "A", status: "" }, { assignment_id: "B", status: "private-answer" }],
    { complete: ["private-code"] });
  assert.match(findings[0].reason, /blank/);
  assert.match(findings[1].reason, /recognized code/);
  assert.doesNotMatch(JSON.stringify(findings), /private-/);
});

test("dashboard and command use the same rules with custom headers and repeated flags", () => {
  const bytes = name => readFileSync(new URL("../examples/" + name, import.meta.url));
  const files = { expected: { bytes: bytes("roster.csv") }, submissions: { bytes: bytes("visits.csv") } };
  const mapping = {
    expected: { assignment_id: "household_code" },
    submissions: { assignment_id: "Respondent ID", status: "interview_status", visit_no: "visit_number" },
  };
  const codes = { complete: ["done", "complete"], incomplete: ["retry", "partial"] };
  const model = overview(files, mapping, codes);
  const run = command("examples/roster.csv", "examples/visits.csv", "--expected-id", "household_code",
    "--submission-id", "Respondent ID", "--status", "interview_status", "--visit-no", "visit_number",
    "--complete-code", "done", "--complete-code", "complete",
    "--incomplete-code", "retry", "--incomplete-code", "partial");
  assert.equal(run.status, 0, run.stderr);
  const counts = JSON.parse(run.stdout);
  assert.deepEqual(counts.groups_by_outcome, model.summary.groups_by_outcome);
  assert.equal(counts.findings, model.findings.length);
  assert.equal(counts.groups_by_outcome.complete, 1);
  assert.equal(counts.groups_by_outcome.unknown_status, 1);
  assert.doesNotMatch(run.stdout, /retry|partial|done/);
});

function command(...args) {
  return spawnSync(process.execPath, ["check.mjs", ...args], {
    cwd: fileURLToPath(new URL("../", import.meta.url)), encoding: "utf8",
  });
}

test("a second incomplete code changes only the pending example's classification", () => {
  const run = command("examples/expected.csv", "examples/submissions.csv",
    "--incomplete-code", "incomplete", "--incomplete-code", "pending");
  assert.equal(run.status, 0, run.stderr);
  const summary = JSON.parse(run.stdout);
  assert.equal(summary.groups_by_outcome.incomplete, 2);
  assert.equal(summary.groups_by_outcome.unknown_status, 0);
  assert.equal(summary.findings, 14);
});

test("invalid command rules produce a usage error without identifiers or a partial report", () => {
  for (const args of [
    ["--complete-code", "private-code", "--incomplete-code", "private-code"],
    ["--incomplete-code", "0", "--incomplete-code", " 0 "],
    ["--complete-code", " "], ["--complete-code"],
  ]) {
    const run = command("examples/expected.csv", "examples/submissions.csv", ...args);
    assert.equal(run.status, 2);
    assert.equal(run.stdout, "");
    assert.doesNotMatch(run.stderr, /private-code|HH00|examples\//);
  }
});
