# FormCheck

[![FormCheck CI status on main](https://github.com/PacifiqueFashaho/formcheck/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/PacifiqueFashaho/formcheck/actions/workflows/ci.yml)
[![Latest FormCheck release](https://img.shields.io/github/v/release/PacifiqueFashaho/formcheck)](https://github.com/PacifiqueFashaho/formcheck/releases/latest)

FormCheck helps survey supervisors find missing interviews, repeated submissions and ID conflicts before closing a survey round. It compares an assignment list with a submission export on your computer. You can review individual findings in a browser or get counts from the command line.

[Try the FormCheck live demo](https://pacifiquefashaho.me/formcheck/) with synthetic survey data. It opens in your browser without any installation.

**Why compare IDs?** The sample has 13 assignments and 13 submissions. The totals look balanced, yet three assigned IDs have no submission and two submitted IDs are unexpected. FormCheck points to the source records and suggests what to check next.

## Quick start

To run FormCheck locally, you need Node.js (tested with 24.24.0) and a browser that supports module Web Workers. The local server uses `import.meta.main`. There are no packages to install, build steps or accounts. Once you have the files and runtime, FormCheck works offline.

From the project folder, run

```sh
node serve.mjs
```

Open [FormCheck on this computer](http://127.0.0.1:4186/) while the server is running. Use this address so the browser can load the worker. Press **Ctrl+C** in the terminal to stop the server.

### Try the synthetic round

1. Look for **Sample data**. You should see seven IDs in both files, two unambiguous completions and **14 findings**.
2. Filter by **Missing submission** and search for `HH`. The two matches are `HH003` and `HH008`. Clear the filters to see the third missing ID, `001`. FormCheck treats `001` and `1` as distinct.
3. Expand `HH005`. Two visits could indicate a return visit after an incomplete interview. Review the visit log before deciding what to count.
4. Choose **Export summary CSV** for 15 counts covering the full round, even when filters are active. The download omits IDs, file names and row references.

The [manual walkthrough](docs/manual-check.md) accounts for every row in the [sample assignments](examples/expected.csv) and [submissions](examples/submissions.csv). The [answer key](examples/expected-results.json) contains only synthetic data.

## Check your own round

Prepare two UTF-8, comma-separated CSVs with headers. Select the same survey round and cutoff time in your source system before exporting.

| File | Required by default | Optional |
| --- | --- | --- |
| Assignments | `assignment_id` | Other columns such as `route` |
| Submissions | `assignment_id`, `status` | `visit_no` for repeat visits |

Choose **New check**, select both files and map your columns. If your codebook uses different values from `complete` and `incomplete`, expand **Interview status codes** and enter one accepted value per line. Choose **Run check**. **Cancel check** returns to your inputs and preserves the last successful report.

A finding represents one unresolved nonblank ID or one record with a blank ID. The sample has ten unresolved IDs and four blank records. A shared ID counts as complete only when exactly one assignment and one submission match and the status is recognized as complete.

See the [user guide](docs/usage.md) for custom headers, status rules, keyboard controls and error recovery. The [decision table](docs/reconciliation-rules.md#decision-table) explains how conflicting evidence is prioritized.

## Command line

To print JSON counts without opening the dashboard, put the assignments first.

```sh
node check.mjs examples/expected.csv examples/submissions.csv
node check.mjs --help
```

Exit code `0` means the check finished, even if it found issues. File or CSV errors return `1`. Invalid arguments or status lists return `2`. See the [column mapping example](docs/usage.md#map-columns-from-your-survey) for a second pair of files.

## Privacy and limitations

- Keep real survey files outside the project. Selected files stay in browser memory. The app does not upload them or save a review history. **Clear session** removes the active report and revokes its download link.
- IDs and file names appear on screen. Small counts can still be sensitive. Clear session cannot erase downloaded files, operating system history or shell arguments. Read the [privacy notes](docs/usage.md#privacy-and-local-processing) before using a shared device.
- FormCheck compares the supplied records. It cannot verify that a visit happened, resolve duplicates for you or repair source files. Matching preserves case and leading zeros. Only outer spaces and tabs are trimmed.
- Both files and the report must fit in memory. The worker keeps checks responsive, but copying data and displaying large results can still take time. See the [local measurements](docs/development.md#measure-larger-rounds).

## Development and verification

The dashboard and CLI share the [CSV importer](src/csv.mjs), [reconciliation rules](src/reconcile.mjs) and [diagnostics](src/diagnose.mjs). The dashboard runs the calculation in a [Web Worker](src/check-worker.mjs). The CLI uses Node.js directly.

| Command | Purpose |
| --- | --- |
| `node --test` | Run the core, CLI, server and scale tests. |
| `node browser/run.mjs` | Exercise the dashboard in a temporary browser profile. |
| `node bench/run.mjs` | Measure synthetic rounds of up to 100,000 rows per file. |

The browser suite defaults to Microsoft Edge on Windows. Set `FORMCHECK_BROWSER` to the executable path of another installed Chromium browser if needed. The [developer guide](docs/development.md) covers test scope, JavaScript APIs, complexity and benchmarking.

Use synthetic records in tests, screenshots and issue reports. The [ignore rules](.gitignore) exclude common survey formats and local outputs, with explicit exceptions for the five example files. Check the contents of every proposed change before sharing it.

## License

FormCheck is available under the [MIT License](LICENSE). Copyright © 2026 Pacifique Fashaho.
