# Manual check of the synthetic survey round

Start with [expected.csv](../examples/expected.csv) and [submissions.csv](../examples/submissions.csv). To reproduce the check, number the data records in each file from 1, set aside empty IDs and write the matching submission numbers beside each expected ID. Then list any remaining submitted IDs. Keep the [reference JSON](../examples/expected-results.json) closed until you have your own tally.

## 1. Set aside invalid records

In **each** file, record 10 contains an empty ID and record 11 contains three spaces. These are four separate exceptions. Their identical positions in the files provide no evidence of a match.

## 2. Match the assignments by hand

A dash means that no matching record exists. The numbers refer to data records after the header.

| ID | Expected | Submitted | Outcome | Reason |
| --- | --- | --- | --- | --- |
| `HH001` | 1 | 4 | complete | Removing the outer spaces gives an exact match. |
| `HH002` | 2 | 1, 5 | multiple_submissions | Both rows say visit 1, complete. Investigate a possible repeated upload. |
| `HH003` | 3 | — | missing | No submission carries this ID. |
| `HH004` | 4 | 3 | incomplete | The single visit was marked incomplete. |
| `HH005` | 5 | 7, 8 | multiple_submissions | The synthetic scenario is a legitimate return visit. Visit 1 was incomplete and visit 2 complete. A supervisor should confirm that history. |
| `001` | 6 | — | missing | Submission 2 belongs to the distinct ID `1`. |
| `1` | 7 | 2 | complete | One complete visit matches this exact ID. |
| `HH006` | 8, 9 | 9 | ambiguous_assignment | Routes B and C both claim the ID. A single complete visit cannot settle the conflict. |
| `HH007` | 12 | 12 | unknown_status | The submission uses the unrecognized status `pending`. |
| `HH008` | 13 | — | missing | The lowercase spelling is a different key under this survey's rules. |

## 3. Review the remaining submissions

| ID | Expected | Submitted | Outcome | Reason |
| --- | --- | --- | --- | --- |
| `HH999` | — | 6 | unexpected | The assignment list has no such entry. |
| `hh008` | — | 13 | unexpected | Check this alongside the missing `HH008`. Keep both findings until someone verifies the spelling. |

## 4. Cross-check the totals

- Assignments have 13 records. Removing two invalid IDs leaves 11 records. The repeated `HH006` leaves 10 distinct IDs.
- Submissions have 13 records. Removing two invalid IDs leaves 11 records. Repetitions of `HH002` and `HH005` leave 9 distinct IDs.
- Seven IDs occur on both sides. Three appear only in assignments and two only in submissions. Therefore there are **12 groups** (`10 + 9 − 7`).
- The seven shared IDs split into two complete, one incomplete, one unknown status, two with multiple submissions and one ambiguous assignment. Adding the three missing and two unexpected IDs gives **12 outcomes**.
- On each side the tables account for records 1–9, 12 and 13 exactly once. Adding records 10 and 11 from the invalid lists accounts for all **26 source records**.

The two unambiguous completions are `HH001` and `1`. This is a conservative count under the [decision rules](reconciliation-rules.md). Other interviews may have been completed, but their records need review.
