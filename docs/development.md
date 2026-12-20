# Developing FormCheck

[Back to FormCheck](../README.md) · [User guide](usage.md) · [Reconciliation rules](reconciliation-rules.md)

Run commands from the project root. To try the JavaScript examples, start `node` there and enter the snippets in order within each section.

## Run the checks

Run `node --test` from the FormCheck directory. The [CSV tests](../test/csv.test.mjs) exercise the importer and command. The [mapping tests](../test/mapping.test.mjs) check header selection, conflicts and the resulting diagnostics. The [reconciliation tests](../test/reconcile.test.mjs) use the same importer to compare the example files with the hand-prepared JSON.

The [scale tests](../test/scale.test.mjs) check large round totals, equivalence with the full importer, malformed unused fields and a single ID with 20,001 submissions. Timing thresholds are excluded from correctness tests.

The [status tests](../test/status-codes.test.mjs) cover code lists, literal matching, rule conflicts and command output. The [review tests](../test/review.test.mjs) verify filter combinations, literal searches and CSV counts against the hand-prepared totals. The [dashboard tests](../test/dashboard.test.mjs) check header inspection, summary totals and the local server. To run the separate [browser suite](../browser/run.mjs), use the following command.

```sh
node browser/run.mjs
```

This uses an installed Microsoft Edge on Windows. Set `FORMCHECK_BROWSER` to a compatible Chromium executable for a different installation. The suite creates and removes a temporary browser profile in this folder, uses its own loopback port and tests synthetic browser File objects.

It checks widths from 320 to 1200 pixels, selected text and control contrast, input errors, session clearing, focus, result controls and the generated CSV download in memory.

Worker checks cover startup and runtime errors, stale messages, cancel events and focus. The suite cancels a 50,000-row check during processing, retries with the same inputs and checks all four progress stages, pagination, searching, export and session clearing with 20,000 findings.

The suite also checks for unexpected requests at the test server, inspects browser storage, simulates delayed file reads and download failures, and dispatches a page history event to check cleanup. It does not exercise the native file picker, actual Back/Forward cache behavior or screen-reader speech.

## Use the importer from JavaScript

[parseCsv](../src/csv.mjs) accepts UTF-8 bytes (`Uint8Array` or Node.js `Buffer`) or an already decoded string. Pass bytes to detect invalid UTF-8. Use the source name `"expected"` or `"submissions"` to select the required columns. The function returns an array of records or throws a `CsvError` with a stable `code`, `source`, and available `row`, `line` and `column` numbers. Header errors use row 0. Unavailable positions are `null`.

```js
const { parseCsv } = await import("./src/csv.mjs");
const rows = parseCsv('assignment_id,note\n001,"Visit 1, morning"', "expected");
rows[0].assignment_id // "001"
```

Pass an optional third argument to select headers. Each key is a FormCheck field and its value is the source header. Use only `assignment_id` for assignments. Submissions also support `status` and `visit_no`.

```js
const visits = parseCsv("Respondent ID,Result\n001,complete", "submissions", {
  assignment_id: "Respondent ID",
  status: "Result",
});
visits[0] // { assignment_id: "001", status: "complete" }
```

The importer resolves all choices against the original header once, so selections can swap columns without overwriting each other. An unsupported field or blank choice produces `invalid_mapping`. A missing header produces `missing_column`, and a reused column produces `column_conflict`. These errors stop the import before any records reach reconciliation.

The importer scans a fixed CSV format in memory. Keep files small enough for the source text, parsed records and diagnostics to fit together. It does not guess delimiters or column names. File selection and header inspection, copying data between threads, filtering and rendering still require work on the main thread. Pass `visit_no: null` to ignore a default visit column when using the submissions API.

## Use the engine

Start `node` from the project root.

```js
const { reconcile } = await import("./src/reconcile.mjs");
const expected = [{ assignment_id: "001" }, { assignment_id: "1" }];
const submissions = [{ assignment_id: "1", status: "complete" }];
const report = reconcile(expected, submissions);
report.groups.map(group => [group.id, group.outcome]);
// [ [ '001', 'missing' ], [ '1', 'complete' ] ]
```

Pass two arrays of records, excluding headers. Both require a string `assignment_id`. Submissions also require a string `status`. Missing or non-string fields raise a `TypeError` so numeric conversion cannot silently merge different IDs. A blank ID is recorded separately. A blank status on a one-to-one match yields `unknown_status`.

The result includes `summary`, `invalid_id_rows` and `groups`. Row numbers start at one in each input. The engine preserves the inputs, keeps all row references and applies one outcome per distinct ID. Reports include identifiers, so handle them as carefully as the original records.

### Custom rules in JavaScript

Pass an optional third argument to `reconcile` or `diagnose`. Each supplied key must be `complete` or `incomplete`, and its value must be a nonempty array of strings. Omitted keys use the original defaults. Invalid settings throw `StatusCodeError` without echoing code values.

```js
const codes = { complete: ["1", "Yes", "Terminé"], incomplete: ["0", "Partial"] };
const result = reconcile([{ assignment_id: "A" }], [{ assignment_id: "A", status: "1" }], codes);
result.groups[0].outcome // "complete"
```

### How matching works

A single Map indexes the expected records and then the submissions. Each record adds one row reference to a group or to its file's invalid list. Once all rows are indexed, the engine classifies each group in first-seen order. This prevents a later repeat visit from overwriting an earlier one.

The engine builds one code lookup per check. For `n` assignments, `m` submissions and `k` configured codes, expected time and space are both O(n + m + k) for bounded-length fields and average constant-time Map operations. Longer strings add processing cost. Keeping every row reference in memory makes the findings traceable.

## Review flagged records

Use `diagnose(expected, submissions)` when a supervisor needs a review list. It calls `reconcile` once and returns both the original report and a separate array of findings. Try this example in the Node.js prompt from the project directory.

```js
const { diagnose } = await import("./src/diagnose.mjs");
const review = diagnose(
  [{ assignment_id: "HH005" }],
  [
    { assignment_id: "HH005", visit_no: "1", status: "incomplete" },
    { assignment_id: "HH005", visit_no: "2", status: "complete" },
  ]
);
review.findings[0]
```

The finding points to assignment row 1 and submission rows 1 and 2. Distinct visit numbers suggest a possible return visit. The supervisor can check the field log before deciding which interview to count. FormCheck never chooses a winner or edits the records.

| Field | Meaning |
| --- | --- |
| `code` | Primary outcome from the [decision table](reconciliation-rules.md), or `invalid_id` for a blank ID |
| `id` | Normalized assignment ID, or `null` for a blank ID |
| `expected_rows`, `submission_rows` | One-based data record numbers in each input, excluding the header. An empty list means no matching record on that side. |
| `reason` | Evidence for the finding |
| `next_step` | Suggested investigation for a supervisor |

Each group except `complete` produces one finding in report order. If an ID has two assignments and several submissions, the roster conflict takes priority and all row numbers remain visible. Blank IDs follow individually, assignments first and then submissions. An empty review list means no issues under these rules. It cannot prove the fieldwork was completed.

For `multiple_submissions`, optional string values in `visit_no` provide context. A repeated nonblank number suggests checking upload history, even when another number is missing. Otherwise, any missing, blank or non-string number leaves the visit history uncertain. When all numbers are present and distinct, check for return visits. Only outer spaces and tabs are removed, so `01` and `1` remain different. These details never change the report's outcome.

**Privacy.** Reasons and suggested actions omit raw field values. Findings still contain IDs and record references. Keep the full review list within the authorized team.

The [synthetic round](manual-check.md) produces **14 findings**. Ten of the twelve ID groups need review, and four individual records have blank IDs. The two complete groups stay in the report. The [diagnostic tests](../test/diagnose.test.mjs) cover ambiguous visits, status codes, privacy and isolation between results.

## Measure larger rounds

Run `node bench/run.mjs` to [benchmark](../bench/run.mjs) the current version. The [generator](../bench/round.mjs) builds synthetic files in memory. It creates 20 records per file per block, with 13 complete matches, six other ID outcomes and two blank ID records. That gives eight findings per block. The wider submissions include 24 extra fields with numbers, text, quoted commas and embedded newlines.

The dashboard and CLI use `parseCheckCsv`. It validates every field and retains only the mapped ID, status and optional visit number in the resulting records. The general-purpose `parseCsv` API still returns extra columns. Both paths use the same scanner and column validation.

### Import measurements

The before and after columns compare full-record imports with the optimized import that retains only selected fields. Running the benchmark today measures the current implementation. The table reports median milliseconds from seven timed runs after two warmups per workload on Windows with Node.js 24.24.0. Each row count applies to **each** input file. Import includes decoding and parsing both files. Overview measures the dashboard calculation from bytes through findings and chart counts in a separate run. It includes import. File picking, disk reads, synthetic data generation, browser worker startup, message copying and rendering are outside these timings.

| Rows per file | Extra submission columns | Import before | Import after | Overview before | Overview after |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1,000 | 24 | 12.0 | 3.3 | 11.6 | 4.0 |
| 10,000 | 24 | 167.3 | 32.2 | 211.6 | 40.2 |
| 50,000 | 0 | 96.7 | 40.0 | 220.7 | 74.1 |
| 50,000 | 24 | 805.0 | 162.6 | 952.9 | 199.1 |
| 100,000 | 0 | 260.8 | 79.6 | 503.4 | 193.9 |

The benchmark also times reconciliation with diagnostics and a filter for missing IDs containing `HH`. On the wide 50,000-row workload, filtering took under 3 ms both times. Import benefited most from avoiding construction of unused object properties and skipping quote replacement when there are no escaped quotes.

Timings vary with device, workload, memory pressure and other activity. The independently timed medians can differ slightly even on small inputs. FormCheck has no fixed row limit. The tested sizes give a reference for these particular files. The dashboard keeps the original bytes for editing and sends a copy to the worker so canceled checks can be retried. This can increase peak memory use. Very large files, long fields or many visits for one ID can consume significant memory and pause interaction. Validate representative synthetic exports on the target device before using real data.
