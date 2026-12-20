import { parseArgs } from "node:util";
import { readFile } from "node:fs/promises";
import { CsvError, parseCheckCsv } from "./src/csv.mjs";
import { diagnose } from "./src/diagnose.mjs";
import { StatusCodeError } from "./src/reconcile.mjs";

async function load(path, source, mapping) {
  let bytes;
  try {
    bytes = await readFile(path);
  } catch {
    // A file path may itself reveal a respondent or project name.
    throw new CsvError(source, "read_failed", "Cannot read file. Check the path and permissions.");
  }
  return parseCheckCsv(bytes, source, mapping);
}

const usage = `Usage: node check.mjs <expected.csv> <submissions.csv> [options]

  --expected-id NAME     Assignment ID in the expected file (default assignment_id)
  --submission-id NAME   Assignment ID in the submissions file (default assignment_id)
  --status NAME          Interview status in submissions (default status)
  --visit-no NAME        Visit number in submissions (default visit_no if present)
  --complete-code TEXT   Count this status as complete (repeat for alternatives)
  --incomplete-code TEXT Count this status as incomplete (repeat for alternatives)
  -h, --help             Show this help

Quote names and codes with spaces. Codes are case-sensitive.
Each list replaces its default (complete or incomplete) for this check.`;

const flags = {
  "expected-id": ["expected", "assignment_id"],
  "submission-id": ["submissions", "assignment_id"],
  status: ["submissions", "status"],
  "visit-no": ["submissions", "visit_no"],
};

function argumentsForCheck() {
  const options = {
    help: { type: "boolean", short: "h" },
    "complete-code": { type: "string", multiple: true },
    "incomplete-code": { type: "string", multiple: true },
  };
  for (const name of Object.keys(flags)) options[name] = { type: "string", multiple: true };

  let parsed;
  try {
    parsed = parseArgs({ options, allowPositionals: true });
  } catch {
    // Built-in parse errors may include file paths or other user-supplied values.
    return { error: "Check option names and supply a value after each mapping or status code flag." };
  }
  const { values, positionals } = parsed;
  if (values.help) return { help: true };
  if (positionals.length !== 2) return { error: "Supply both CSV files in order." };

  const mappings = { expected: {}, submissions: {} };
  for (const [name, [source, role]] of Object.entries(flags)) {
    const choices = values[name];
    if (!choices) continue;
    if (choices.length !== 1) return { error: `Specify --${name} only once.` };
    mappings[source][role] = choices[0];
  }
  const statusCodes = {};
  if (values["complete-code"]) statusCodes.complete = values["complete-code"];
  if (values["incomplete-code"]) statusCodes.incomplete = values["incomplete-code"];
  return { paths: positionals, mappings, statusCodes };
}

const { paths, mappings, statusCodes, help, error } = argumentsForCheck();
if (help) {
  console.log(usage);
} else if (error) {
  console.error(error, "\n" + usage);
  process.exitCode = 2;
} else {
  try {
    const expected = await load(paths[0], "expected", mappings.expected);
    const submissions = await load(paths[1], "submissions", mappings.submissions);
    const { report, findings } = diagnose(expected, submissions, statusCodes);
    console.log(JSON.stringify({
      ...report.summary,
      invalid_expected_ids: report.invalid_id_rows.expected.length,
      invalid_submitted_ids: report.invalid_id_rows.submissions.length,
      findings: findings.length,
    }, null, 2));
  } catch (error) {
    if (!(error instanceof CsvError || error instanceof StatusCodeError)) throw error;
    console.error(error.message);
    process.exitCode = error instanceof StatusCodeError ? 2 : 1;
  }
}
