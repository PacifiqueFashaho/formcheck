# Using FormCheck

[Back to FormCheck](../README.md) · [Reconciliation rules](reconciliation-rules.md) · [Developer guide](development.md)

Run commands from the project root. All examples use synthetic data.

## Open the dashboard

Start the local server with Node.js (tested on 24.24.0). The server requires `import.meta.main` support.

```sh
node serve.mjs
```

Open [FormCheck on this computer](http://127.0.0.1:4186/). Keep the command running while you use the dashboard. Press **Ctrl+C** in that terminal to stop it.

1. **Explore the sample.** The opening round has 13 assignments, 13 submissions, seven shared IDs, two complete matches and 14 findings. Matched IDs include repeat visits. The displayed percentage uses distinct assigned IDs as its denominator.
2. **Review a finding.** Select a row or tab to its arrow and press Enter or Space. Each detail includes the reason and a suggested next step. **Expand page** opens up to seven findings on the current page. The chart and text legend cover the entire round.
3. **Try another round.** Choose **New check** and pick [roster.csv](../examples/roster.csv) and [visits.csv](../examples/visits.csv) from the examples folder. Choose `household_code`, `Respondent ID`, `interview_status` and `visit_number` in that order. Select **Run check**. Expect four findings.
4. **Revise a check.** Use **Edit inputs** to change a selection. Only exact default headers are preselected. You can ignore visit numbers. Both sample files must be replaced before using your own data. Cancel or Escape keeps the previous results. Invalid files or conflicting mappings leave the last successful report intact.
5. **Finish privately.** Select **Clear session** to remove file references and results from the page. Use **Load sample data** to return to the synthetic round.

## Privacy and local processing

The [server](../serve.mjs) binds to `127.0.0.1` and accepts `127.0.0.1` or `localhost` at its listening port. It serves a fixed list of dashboard files and two synthetic CSVs. It rejects uploads, disables response caching and restricts the dashboard to local resources. The worker can load its local modules and has no permission to fetch survey data over the network.

- **During review** the tab holds the selected files in memory. FormCheck sends copies to its worker and receives the results in memory. The app does not send those files to the preview server, write them to browser storage or modify the originals. Names, IDs, row references and search terms can be visible on screen.
- **If a check fails** the last successful report and its summary link stay available. This includes failures while preparing a replacement CSV. Correct the inputs or retry. Dismissing a draft leaves the previous report open.
- **When finished** choose **Clear session** before sharing your device. It stops any running check, drops file references and results, resets the filters and status codes, and revokes the summary link. Navigating away also requests cleanup when the browser fires `pagehide`. Returning via Back can show an empty dashboard or a fresh sample. Switching tabs keeps the current session.
- **Outside FormCheck** the original files, saved downloads, clipboard and operating system history remain under your control. Cleanup cannot guarantee immediate memory erasure, especially if the browser closes unexpectedly. Use a trusted device, keep real survey files outside the project and review small counts before sharing summaries.

## Keyboard navigation and error recovery

- Press **Tab** to reach **Skip to dashboard**, then **Enter** to move to the survey heading. Use **Tab** and **Shift+Tab** to move between controls. Press **Escape** to close a dialog.
- Choose **Edit inputs** and give **Submission ID** and **Interview status** the same column. **Run check** should focus a conflicting selection and show both field names in the error. Correct the selection and check that the message clears. File errors focus the relevant **Choose CSV** control.
- In **Review findings**, press **Enter** or **Space** on an arrow to show its reason and next step. Blank ID buttons identify the source and row. Page changes move focus to the review heading. **Clear filters** returns focus to the search box.
- Check a narrow window at 320 CSS pixels. Verify that both filter labels remain visible, the selected sample category fits and long file names wrap. The text legend gives the same counts as the chart.

## Run or cancel a background check

Use the local server and a browser that supports module Web Workers. When you select **Run check**, FormCheck opens a progress view and puts keyboard focus on **Cancel check**. The label shows the current step. The bar counts finished stages, so it can pause longer on a wider file. Small checks may finish before you see each step.

1. Read and validate the assignments CSV.
2. Read and validate the submissions CSV.
3. Match IDs, classify outcomes and prepare diagnostic findings.
4. Assemble the report and send it to the dashboard.

Select **Cancel check** or press **Escape** during processing to stop the worker. Your files, mappings and status codes stay in the input form for another attempt. Select **Cancel** in the form to discard the draft. Canceling or failing a check leaves the previous report, filters and summary download intact.

The dashboard starts a [dedicated worker](../src/check-worker.mjs) for each run, including the sample. It accepts results only from the active worker and terminates it on completion, error or cancellation. The worker uses the same [overview calculation](../src/overview.mjs) as the benchmark. It runs locally in the browser. The command line runs directly in Node.js.

## Filter findings and export counts

In **Review findings**, choose a type, enter part of an assignment ID, or do both. Each change returns to page one. Search checks literal ID text and ignores outer spaces and tabs. Capitalization, internal spaces and leading zeros matter. To see blank IDs, clear the search and select **Blank ID**.

Try **Missing submission** with `HH` in the sample. You should see `HH003` and `HH008`. Changing the search to `hh008` gives no matches because that ID is **Unexpected ID**. **Clear filters** restores the full list. A successful check also resets the filters. Canceling or failing a check preserves the current view.

**Export summary CSV** offers `formcheck-summary.csv` for the entire round. The chart, totals and export always cover all records, even when no rows match the filters. The CSV contains two columns, `metric` and `count`, with 15 fixed metrics.

- The first seven metrics count input records, distinct IDs per file, shared IDs and blank ID records per file.
- The seven `groups_` metrics count distinct nonblank IDs by outcome, including complete matches.
- `findings` counts unresolved groups plus individual blank ID records. The sample gives 14 findings, including four blank ID records.

The export omits IDs, row references, file names, search text and status code lists. Keep the applicable codebook with your round documentation so the counts can be interpreted later. Small counts may still reveal sensitive information. **Clear session** releases the current export link. It cannot remove files you already downloaded.

## Configure interview status codes

Use the survey codebook to decide which values belong in each list. In **New check** or **Edit inputs**, select the interview status column, then expand **Interview status codes**. Put one accepted code on each line. **Run check** applies the lists to this round. A **Custom status codes** label identifies reports using changed rules.

| List | Default | Example codes from a different survey |
| --- | --- | --- |
| Complete | `complete` | `1`, `Yes`, `Terminé` |
| Incomplete | `incomplete` | `0`, `Partial` |

- Each list replaces its previous values. Keep the default in the list if you still accept it. The dashboard accepts a single trailing newline. Commas within a code are literal.
- Outer spaces and tabs are ignored. Case, leading zeros and internal spaces matter. For example, `01` remains distinct from `1`. Include both spellings if the survey uses both.
- Supply at least one nonblank, single-line string per list. Duplicates and overlaps after trimming stop the check. Fix the highlighted list and try again. The last successful report stays intact.
- Blank and unlisted values on one-to-one matches produce `unknown_status`. Repeat visits and conflicting assignments still need review, regardless of their statuses.
- **Edit inputs** keeps the active lists. **Restore defaults** changes the draft until you run it. **Cancel** discards edits. **New check**, **Clear session** and reloading do not carry custom codes into a new round.

### Try a different rule locally

For a synthetic exercise, suppose the codebook explicitly treats `pending` as incomplete. In the sample round, open **Edit inputs** and add `pending` below `incomplete`. The incomplete count increases from one to two, unknown statuses drop from one to zero, and all 14 findings still need review. The original answer key describes the default rules.

The equivalent command repeats the flag for each accepted code. Omit a list to keep its default. Use `--complete-code` in the same way.

```sh
node check.mjs examples/expected.csv examples/submissions.csv --incomplete-code incomplete --incomplete-code pending
```

The `--status` flag selects a column. The two code flags interpret the cells in that column. Quote codes containing spaces. Invalid rule lists return exit code 2 without a summary. Use only codebook labels in the command, since shell history can retain arguments.

## Check two CSV files

From the FormCheck directory, use Node.js (tested on v24.24.0) to run the example. Put the assignments first and the submissions second.

```sh
node check.mjs examples/expected.csv examples/submissions.csv
```

The [command](../check.mjs) prints JSON counts only. For these files, expect 13 records per file, seven IDs in both files and 14 findings. It writes no report to disk. A successful run exits with code 0 even when it finds issues. If either file fails to load or parse, the command writes an error to standard error and exits with code 1 without printing a partial report. Invalid command syntax, including unknown or repeated mapping flags, returns code 2.

## Map columns from your survey

Run `node check.mjs --help` to see the options. Skip any flag whose default already matches your export. The expected file and submissions file can use different names for the same ID.

| File | Flag | Default header | Example header |
| --- | --- | --- | --- |
| Assignments | `--expected-id` | `assignment_id` | `household_code` |
| Submissions | `--submission-id` | `assignment_id` | `Respondent ID` |
| Submissions | `--status` | `status` | `interview_status` |
| Submissions | `--visit-no` | `visit_no` (optional) | `visit_number` |

Try the synthetic [roster](../examples/roster.csv) and [visits](../examples/visits.csv). Quote names containing spaces.

```sh
node check.mjs examples/roster.csv examples/visits.csv --expected-id household_code --submission-id "Respondent ID" --status interview_status --visit-no visit_number
```

The roster contains four assignments. Three IDs appear in both files. The ID `001` has one complete interview. The **four findings** cover an incomplete interview for `1`, two visits for `HH003`, a missing submission for `HH004` and an unexpected submission for `HH999`.

### How FormCheck chooses columns

- Match the actual header spelling and case. Outer spaces and tabs are ignored. Use each column mapping flag once. Status code flags can be repeated. Use `--status=-result` for a header beginning with a dash.
- Every named column must exist, even when the file has only a header. The visit number is optional until you select it explicitly.
- Each role needs a separate column within its file. This applies to default selections too. If you choose `status` as the submission ID, choose a different header for the interview status.
- An explicit selection overrides the default even if both columns exist. The dashboard and command validate every column and retain only the mapped fields for reconciliation. The [general-purpose importer](development.md#use-the-importer-from-javascript) also returns unrelated columns. The original CSV is unchanged.
- Mapping changes field names only. Choose ID columns that identify the same unit in both files. FormCheck cannot verify that choice. Set accepted values separately under [interview status codes](#configure-interview-status-codes).

The command prints counts only. Mapping flags take header names, never respondent values. Command arguments may remain in shell history.

## Accepted format

| Input | Required fields (default headers) | Optional fields |
| --- | --- | --- |
| Assignments | `assignment_id` | Extra columns such as `route` |
| Submissions | `assignment_id`, `status` | `visit_no` helps explain repeated visits. Other columns are allowed. |

- Use UTF-8 with an optional opening byte order mark, commas between fields, and CRLF, LF or CR between records.
- Headers are case-sensitive. Outer spaces and tabs are removed from header names. All names must be nonempty and distinct after this step. Column order is flexible.
- Quote fields containing commas, quotes or line breaks. Write an embedded quote twice, as in `"Visit 2, ""complete"""`. A closing quote must be followed immediately by a comma, a record boundary or the end of the file.
- Every record must have the same number of fields as the header. A header by itself is valid. A final line ending adds no extra row. A blank line within the data counts as one empty field, so a multi-column file will fail the width check.
- All data cells remain strings. Blank ID and status cells reach diagnostics. Missing columns, invalid UTF-8 bytes, NUL characters, broken quotes and incorrect field counts stop the import.

For example, a submissions row with only one field under a two-column header will produce an error identifying the record and the first missing column.

```text
submissions, record 2, line 4, column 2: Expected 2 fields, found 1. Check commas and quoting.
```

The record number excludes the header. The physical line counts every line break, including those inside quoted fields. Field-count errors point to the record's starting line and the first missing or extra column. Quoting errors point to the line where parsing failed. Column numbers count fields, not characters. Input errors omit the path and cell contents.

## Try the example

There are 13 assignments and 13 submissions in the example files. Does every expected ID have a submission?

1. Open [expected.csv](../examples/expected.csv) and [submissions.csv](../examples/submissions.csv) in a text editor. If using a spreadsheet, import `assignment_id` as text to keep `001` distinct from `1`.
2. Follow the [reconciliation rules](reconciliation-rules.md). First tally the IDs and record numbers, then consider the visit statuses.
3. Compare your results with the [manual walkthrough](manual-check.md) and [expected results](../examples/expected-results.json).

Three expected IDs have no exact match. Two submitted IDs are unexpected. The walkthrough shows how a repeat visit, a possible duplicate upload and a conflicting assignment affect the count of completed interviews.
