# Reconciliation rules

A supervisor has one assignment list and one submission export for the same survey round and cutoff time. Each assignment should have one distinct ID. A submission records a visit, so several submissions can refer to one assignment. The report identifies records to investigate. It cannot establish whether a visit actually happened.

## How to compare records

1. Read both files as UTF-8, comma-separated CSV with a header. Number data records from **1** in each file independently. Exclude the header. Count a quoted multiline field as part of one record. Missing required columns or unreadable records make the input unsuitable for a report.
2. Read `assignment_id` as text. Remove only spaces and tabs at its two ends. Keep the original value in the input. Preserve case, internal spaces, punctuation and leading zeros. For instance, `001` differs from `1`, and `HH008` differs from `hh008`. This assumes the project treats case and leading zeros as significant.
3. Record each empty ID after trimming in that file's `invalid_id_rows`. Never match empty IDs to each other. Do not use a route, visit number or row position to invent a match.
4. For every remaining ID, list all record numbers from both files. Keep repeated rows even when their contents are identical. A list with more than one entry reveals repetition on that side.
5. Assign one primary outcome using the table below, starting at the top. A separate review of repeated IDs can always use the row lists, even if a higher-priority outcome applies.

## Decision table

Each of the two count columns refers to a single ID. Use the first matching row.

| Expected rows | Submission rows | Condition | Outcome | Supervisor's next check |
| --- | --- | --- | --- | --- |
| 2 or more | Any | Any | `ambiguous_assignment` | Resolve the conflicting assignment records first. |
| 0 | 1 or more | Any | `unexpected` | Check the round, list version and ID spelling. |
| 1 | 0 | Any | `missing` | Check pending uploads and field logs before scheduling a visit. |
| 1 | 2 or more | Any | `multiple_submissions` | Compare visit histories and look for repeat uploads. |
| 1 | 1 | Status matches a configured complete code | `complete` | Count one unambiguous completion. |
| 1 | 1 | Status matches a configured incomplete code | `incomplete` | Review the recorded reason for follow-up. |
| 1 | 1 | Other or blank status | `unknown_status` | Confirm the meaning with the team. |

### Status codes for one round

The submissions file needs a status column. Its default header is `status`. Column mapping selects the field. The code lists determine how to interpret the value.

The defaults are `complete` and `incomplete`. A custom list replaces the default for its outcome. Trim outer spaces and tabs on both the configured codes and submitted values. Match the remaining text exactly, preserving case, internal spaces and leading zeros. Each list must contain at least one nonblank single-line string. Reject duplicate codes within or across lists before producing a report.

Only a one-to-one match reaches the status lookup. Empty and unrecognized values remain unknown. For the [manual walkthrough](manual-check.md), `pending` is unknown under the default rules. Only assign it a meaning when the survey codebook supports that interpretation.

### Why repeated visits need review

Two identical submissions for the same visit could reflect a repeated upload. Two different visits could reflect a legitimate return after an incomplete interview. Both cases need the original record numbers. Automatically taking the last row assumes the export is chronological and the later entry is authoritative. Neither assumption is guaranteed.

### How to read the results

- `expected_records` and `submission_records` count all data records, including invalid IDs.
- Distinct ID counts exclude invalid IDs. `ids_in_both` counts IDs present on both sides, regardless of status or repetition.
- `groups_by_outcome` counts distinct IDs, never visits. A repeated assignment and repeated visits for the same ID produce one primary outcome.
- The reference JSON lists IDs in first appearance order, scanning assignments before submissions. The order is for readability. Compare groups by ID and record numbers within each file.

## Correctness checks

Every data record must appear exactly once, either in a group on its own side or in that side's invalid list. The number of groups must equal the two distinct ID counts added together minus their overlap. Summing the primary outcome counts must give the same number.

The [manual walkthrough](manual-check.md) applies these rules to both synthetic files.
