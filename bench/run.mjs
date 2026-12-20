import assert from "node:assert/strict";
import { parseCheckCsv } from "../src/csv.mjs";
import { diagnose } from "../src/diagnose.mjs";
import { filterFindings, overview } from "../src/overview.mjs";
import { syntheticRound } from "./round.mjs";

function measure(files, blocks) {
  const start = performance.now();
  const left = parseCheckCsv(files.expected.bytes, "expected");
  const right = parseCheckCsv(files.submissions.bytes, "submissions");
  const parsed = performance.now();
  const result = diagnose(left, right);
  const diagnosed = performance.now();
  const matches = filterFindings(result.findings, "missing", "HH");
  const filtered = performance.now();
  assert.equal(result.report.summary.groups_by_outcome.complete, 13 * blocks);
  assert.equal(result.findings.length, 8 * blocks);
  assert.equal(matches.length, blocks);
  return { import: parsed - start, diagnose: diagnosed - parsed, filter: filtered - diagnosed };
}

function measureOverview(files, blocks) {
  const start = performance.now();
  const data = overview(files, {});
  const elapsed = performance.now() - start;
  assert.equal(data.summary.ids_in_both, 17 * blocks);
  assert.equal(data.findings.length, 8 * blocks);
  return elapsed;
}

const results = [];
for (const [rows, extra] of [[1000, 24], [10000, 24], [50000, 0], [50000, 24], [100000, 0]]) {
  const blocks = rows / 20;
  const files = syntheticRound(rows, extra);
  const samples = [];
  for (let i = -2; i < 7; i++) {
    const times = measure(files, blocks);
    times.overview = measureOverview(files, blocks);
    if (i >= 0) samples.push(times);
  }
  const result = { rows, extra };
  for (const key of Object.keys(samples[0])) {
    const times = samples.map(sample => sample[key]).sort((a, b) => a - b);
    result[key] = Number(times[3].toFixed(2));
  }
  results.push(result);
}
console.log(process.version, "median milliseconds, 7 runs after 2 warmups, rows per file");
console.table(results);
