import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { filterFindings, overview, summaryCsv } from "../src/overview.mjs";

const example = file => readFileSync(new URL("../examples/" + file, import.meta.url));
const round = (expected, submissions, codes) => overview({
  expected: { bytes: expected }, submissions: { bytes: submissions },
}, {}, codes);
const sample = round(example("expected.csv"), example("submissions.csv"));
const ids = (code, search) => filterFindings(sample.findings, code, search).map(row => row.id);

test("filters intersect in original order without modifying the report", () => {
  const original = structuredClone(sample);
  assert.deepEqual(ids("missing"), ["HH003", "001", "HH008"]);
  assert.deepEqual(ids("missing", " HH00\t"), ["HH003", "HH008"]);
  assert.deepEqual(ids("unexpected", "HH008"), []);
  assert.deepEqual(ids("", "008"), ["HH008", "hh008"]);
  assert.deepEqual(ids("", "hh008"), ["hh008"]);
  assert.deepEqual(ids("", "001"), ["001"]);
  assert.deepEqual(sample, original);
});

test("blank IDs are reviewable by type and never match text searches", () => {
  assert.equal(ids("", " \t").length, 14);
  assert.deepEqual(ids("invalid_id"), [null, null, null, null]);
  for (const query of ["Blank", "null", "10"]) assert.deepEqual(ids("invalid_id", query), []);
  assert.deepEqual(filterFindings([], "missing", "X"), []);
});

test("ID searches are literal, preserve internal spaces and ignore other fields", () => {
  const data = round("assignment_id\nA.*[\nA  B\nAB\n01\n1", "assignment_id,status");
  const search = text => filterFindings(data.findings, "", text).map(item => item.id);
  assert.deepEqual(search(".*["), ["A.*["]);
  assert.deepEqual(search("A B"), []);
  assert.deepEqual(search("01"), ["01"]);
  assert.deepEqual(search("missing"), []);
});

test("the CSV agrees with the hand-checked totals and separates records from groups", () => {
  const csv = summaryCsv(sample);
  const { summary, invalid_id_rows } = JSON.parse(example("expected-results.json"));
  const { groups_by_outcome, ...metrics } = summary;
  const lines = csv.split("\r\n");
  assert.equal(lines.shift(), "metric,count");
  assert.equal(lines.pop(), "");
  assert.equal(lines.length, 15);
  const values = Object.fromEntries(lines.map(line => {
    assert.match(line, /^[a-z_]+,[0-9]+$/);
    const [key, count] = line.split(",");
    return [key, Number(count)];
  }));
  assert.deepEqual(values, {
    ...metrics,
    invalid_expected_ids: invalid_id_rows.expected.length,
    invalid_submitted_ids: invalid_id_rows.submissions.length,
    ...Object.fromEntries(Object.entries(groups_by_outcome).map(([name, count]) => ["groups_" + name, count])),
    findings: 14,
  });
});

test("empty and fully complete rounds have zero findings and distinct counts", () => {
  const empty = summaryCsv(round("assignment_id", "assignment_id,status"));
  assert.equal(empty.split(",0\r\n").length - 1, 15);
  const clean = summaryCsv(round("assignment_id\nA", "assignment_id,status\nA,complete"));
  assert.match(clean, /groups_complete,1\r\n/);
  assert.match(clean, /findings,0\r\n$/);
});

test("equivalent counts produce identical files even for formula-like IDs and private codes", () => {
  const privateRound = round('assignment_id\n"=SUM(1,2)"\n@person',
    'assignment_id,status\n"=SUM(1,2)",+private', { complete: ["+private"], incomplete: ["-private"] });
  privateRound.summary.group_name = "private";
  privateRound.summary.groups_by_outcome.secret = "private";
  assert.equal(summaryCsv(privateRound),
    summaryCsv(round("assignment_id\nA\nB", "assignment_id,status\nA,complete")));
  privateRound.summary.ids_in_both = "=1";
  assert.throws(() => summaryCsv(privateRound), /Invalid count/);
});
