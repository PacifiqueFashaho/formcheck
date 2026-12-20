// Twenty records on each side per block. Keys are unique across blocks.
export function syntheticRound(size, extra = 0) {
  if (!Number.isSafeInteger(size) || size < 20 || size % 20 !== 0 ||
      !Number.isSafeInteger(extra) || extra < 0) {
    throw new RangeError("Use a positive multiple of 20 records and a nonnegative column count.");
  }
  const headers = Array.from({ length: extra }, (_, i) => ",answer_" + i).join("");
  const answers = Array.from({ length: extra }, (_, i) =>
    [',"North, zone"', ",yes", ",102", ',"two\nlines"'][i % 4]).join("");
  const expected = ["assignment_id,route"];
  const submissions = ["assignment_id,status,visit_no" + headers];
  const key = n => "HH" + String(n).padStart(8, "0");
  for (let i = 0; i < size; i++) {
    const slot = i % 20;
    // Slot 18 duplicates an assignment but submits an unassigned ID instead.
    expected.push((slot === 19 ? "" : key(slot === 18 ? i - 1 : i)) + ",R1");
    if (slot === 15) continue;
    const id = slot === 19 ? "" : key(i);
    const status = slot === 13 ? "incomplete" : slot === 14 ? "pending" : "complete";
    submissions.push(id + "," + status + ",1" + answers);
    if (slot === 16) submissions.push(id + ",complete,2" + answers);
  }
  const encode = rows => ({ bytes: new TextEncoder().encode(rows.join("\r\n")) });
  return { expected: encode(expected), submissions: encode(submissions) };
}
