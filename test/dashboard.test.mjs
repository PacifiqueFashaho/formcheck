import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { readHeaders, parseCsv } from "../src/csv.mjs";
import { overview } from "../src/overview.mjs";
import { get } from "node:http";
import { dashboardServer } from "../serve.mjs";

const example = file => readFileSync(new URL("../examples/" + file, import.meta.url));

test("header inspection accepts custom names before mapping and obeys CSV quoting", () => {
  const csv = '\uFEFF"ID, code", outcome , "visit"';
  assert.deepEqual(readHeaders('\uFEFF"ID, code", outcome ,"visit"\n001,complete,1', "submissions"),
    ["ID, code", "outcome", "visit"]);
  assert.throws(() => readHeaders(csv, "submissions"), { code: "unexpected_quote" });
  assert.throws(() => readHeaders("id, id ", "expected"), { code: "duplicate_header" });
  assert.throws(() => readHeaders("", "expected"), { code: "missing_header" });
});

test("an explicitly ignored visit number stays out of parsed data", () => {
  const input = "assignment_id,status,visit_no\nX,complete,2";
  assert.equal(parseCsv(input, "submissions")[0].visit_no, "2");
  assert.deepEqual(parseCsv(input, "submissions", { visit_no: null }),
    [{ assignment_id: "X", status: "complete" }]);
  assert.throws(() => parseCsv(input, "submissions", { status: null }), { code: "invalid_mapping" });
});

test("dashboard summary agrees with the original answer and includes each blank ID separately", () => {
  const result = overview({
    expected: { bytes: example("expected.csv") },
    submissions: { bytes: example("submissions.csv") },
  }, { expected: {}, submissions: {} });
  assert.deepEqual(result.summary, JSON.parse(example("expected-results.json")).summary);
  assert.equal(result.findings.length, 14);
  assert.deepEqual(result.breakdown.map(({ code, count }) => [code, count]), [
    ["invalid_id", 4], ["missing", 3], ["multiple_submissions", 2], ["unexpected", 2],
    ["incomplete", 1], ["ambiguous_assignment", 1], ["unknown_status", 1],
  ]);
});

test("progress marks real stages without changing the overview or reporting input values", () => {
  const files = {
    expected: { bytes: example("expected.csv") },
    submissions: { bytes: example("submissions.csv") },
  };
  const stages = [];
  const result = overview(files, {}, undefined, stage => stages.push(stage));
  assert.deepEqual(stages, ["assignments", "submissions", "reconcile", "report"]);
  assert.deepEqual(result, overview(files, {}));
});

test("invalid files and status rules stop before reporting completion", () => {
  const files = { expected: { bytes: "assignment_id" }, submissions: { bytes: "assignment_id,status\nA" } };
  const stages = [];
  const run = () => overview(files, {}, { complete: [] }, stage => stages.push(stage));
  assert.throws(run, { code: "field_count" });
  assert.deepEqual(stages, ["assignments", "submissions"]);
  files.submissions.bytes = "assignment_id,status";
  stages.length = 0;
  assert.throws(run, { name: "StatusCodeError", field: "complete" });
  assert.deepEqual(stages, ["assignments", "submissions", "reconcile"]);
});

test("empty and one-category charts have no invented segments", () => {
  const files = { expected: { bytes: "assignment_id" }, submissions: { bytes: "assignment_id,status" } };
  assert.deepEqual(overview(files, {}).breakdown, []);
  files.expected.bytes += "\nA\nB";
  assert.deepEqual(overview(files, {}).breakdown, [{ code: "missing", count: 2 }]);
});

test("the preview server only serves dashboard assets and rejects uploads", async t => {
  const server = dashboardServer();
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const origin = "http://127.0.0.1:" + server.address().port;
  const home = await fetch(origin);
  assert.equal(home.status, 200);
  assert.equal(home.headers.get("cache-control"), "no-store");
  assert.equal(home.headers.get("x-content-type-options"), "nosniff");
  assert.equal(home.headers.get("referrer-policy"), "no-referrer");
  assert.equal(home.headers.get("cross-origin-resource-policy"), "same-origin");
  assert.equal(home.headers.get("access-control-allow-origin"), null);
  assert.match(home.headers.get("content-security-policy"), /frame-ancestors 'none'/);
  assert.match(home.headers.get("content-security-policy"), /connect-src 'self'/);
  assert.match(home.headers.get("content-security-policy"), /form-action 'none'/);
  assert.match(home.headers.get("content-security-policy"), /worker-src 'self';/);
  assert.match(await home.text(), /FormCheck/);
  for (const path of ["/src/dashboard.mjs", "/src/check-worker.mjs", "/dashboard.css", "/examples/expected.csv"]) {
    const response = await fetch(origin + path, { method: "HEAD" });
    assert.equal(response.status, 200);
  }
  for (const path of ["/check.mjs", "/browser/checks.mjs", "/bench/round.mjs", "/examples/roster.csv", "/private.csv"]) {
    assert.equal((await fetch(origin + path)).status, 404);
  }
  const post = await fetch(origin, { method: "POST", body: "synthetic" });
  assert.equal(post.status, 405);
  assert.equal(post.headers.get("allow"), "GET, HEAD");
});

test("local only host names and an offline worker policy are enforced", async t => {
  const server = dashboardServer();
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const port = server.address().port;
  const origin = "http://127.0.0.1:" + port;
  const worker = await fetch(origin + "/src/check-worker.mjs");
  assert.equal(worker.status, 200);
  assert.match(worker.headers.get("content-security-policy"), /connect-src 'none'/);
  assert.match(worker.headers.get("content-security-policy"), /worker-src 'none'/);
  function statusFor(host) {
    return new Promise((resolve, reject) => {
      get(origin, { headers: { Host: host } }, response => {
        response.resume();
        resolve(response.statusCode);
      }).on("error", reject);
    });
  }
  assert.equal(await statusFor("localhost:" + port), 200);
  assert.equal(await statusFor("example.invalid:" + port), 403);
  assert.equal(await statusFor("127.0.0.1:1"), 403);
});
