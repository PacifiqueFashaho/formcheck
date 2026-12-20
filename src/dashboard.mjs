import { readHeaders, CsvError } from "./csv.mjs";
import { categories, filterFindings, summaryCsv } from "./overview.mjs";
import { defaultStatusCodes, trimEdges } from "./reconcile.mjs";

const $ = id => document.getElementById(id);
const pageSize = 7;
const sources = ["expected", "submissions"];
const labels = {
  expected: { assignment_id: "Assignment ID" },
  submissions: { assignment_id: "Submission ID", status: "Interview status", visit_no: "Visit number (optional)" },
};
let current = null;
let draft = null;
let page = 0;
let version = 0;
let active = null;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const use = document.createElementNS(svg.namespaceURI, "use");
  use.setAttribute("href", "#" + name);
  svg.setAttribute("aria-hidden", "true");
  svg.append(use);
  return svg;
}

function showChart({ breakdown, findings }) {
  const total = findings.length;
  $("arcs").replaceChildren();
  $("legend").replaceChildren();
  $("total").textContent = total;
  $("totalLabel").textContent = total === 1 ? "Finding" : "Findings";
  let offset = 0;
  function arc(code, size, gap) {
    const circle = document.createElementNS($("arcs").namespaceURI, "circle");
    const attrs = { cx: 60, cy: 60, r: 52, pathLength: 100,
      "stroke-dasharray": (size - gap) + " 100", "stroke-dashoffset": -offset };
    for (const [key, val] of Object.entries(attrs)) circle.setAttribute(key, val);
    if (code) circle.classList.add(code);
    $("arcs").append(circle);
    offset += size;
  }
  if (!total) arc(null, 100, 0);
  for (const { code, count } of breakdown) {
    const size = 100 * count / total;
    arc(code, size, breakdown.length > 1 ? Math.min(0.85, size / 4) : 0);
    const item = element("li", categories[code], code);
    item.append(element("b", count));
    $("legend").append(item);
  }
}

function updateExpandButton() {
  const collapsed = $("rows").querySelector('[aria-expanded="false"]');
  $("expandAll").querySelector("span").textContent = collapsed ? "Expand page" : "Collapse page";
}

function expand(button, open) {
  button.setAttribute("aria-expanded", String(open));
  button.closest("tr").classList.toggle("open", open);
  $(button.getAttribute("aria-controls")).hidden = !open;
}

function addFinding(finding, index) {
  const { code, id, expected_rows, submission_rows, reason, next_step } = finding;
  const row = element("tr", undefined, "item");
  const detail = element("tr", undefined, "detail");
  detail.id = "detail-" + index;
  detail.hidden = true;
  const text = element("td");
  text.colSpan = 5;
  for (const [title, explanation] of [["Reason", reason], ["Next step", next_step]]) {
    const p = element("p");
    p.append(element("b", title), " ", explanation);
    text.append(p);
  }
  detail.append(text);
  const name = element("td");
  name.append(element("bdi", id ?? "Blank"));
  const badge = element("td");
  badge.append(element("span", categories[code], "tag " + code));
  const toggle = element("button", undefined, "toggle quiet");
  toggle.type = "button";
  toggle.append(icon("right"));
  toggle.setAttribute("aria-controls", detail.id);
  toggle.setAttribute("aria-expanded", "false");
  const reference = id ?? (expected_rows.length
    ? "assignment row " + expected_rows[0] : "submission row " + submission_rows[0]);
  toggle.setAttribute("aria-label", `Finding ${index + 1}, ${categories[code]}, ${reference}`);
  const cell = element("td");
  cell.append(toggle);
  row.append(name, badge, element("td", expected_rows.join(", ") || "—"),
    element("td", submission_rows.join(", ") || "—"), cell);
  row.addEventListener("click", () => {
    expand(toggle, detail.hidden);
    updateExpandButton();
  });
  $("rows").append(row, detail);
}

function applyFilters() {
  const code = $("findingType").value;
  const search = $("idSearch").value;
  $("resetFilters").disabled = !code && !search;
  current.visible = filterFindings(current.data.findings, code, search);
  page = 0;
  showPage();
}

$("findingType").onchange = applyFilters;
$("idSearch").oninput = applyFilters;
$("resetFilters").onclick = () => {
  $("findingType").value = "";
  $("idSearch").value = "";
  applyFilters();
  $("idSearch").focus();
};

function clearReview() {
  $("idSearch").value = "";
  $("findingType").replaceChildren();
  $("noMatches").textContent = "";
  const link = $("exportSummary");
  if (link.hasAttribute("href")) {
    URL.revokeObjectURL(link.href);
    link.removeAttribute("href");
  }
}

function showPage() {
  const { summary, findings } = current.data;
  const count = current.visible.length;
  const start = page * pageSize;
  const end = Math.min(start + pageSize, count);
  $("rows").replaceChildren();
  for (const id of ["table", "paging", "expandAll"]) $(id).hidden = !count;
  $("filters").hidden = !findings.length;
  $("clean").hidden = findings.length > 0;
  $("noMatches").textContent = findings.length && !count
    ? "No matching findings. Try a different ID or clear the filters." : "";
  if (!count) {
    $("range").textContent = "";
    $("page").textContent = "";
    if (findings.length) return;
    const empty = !summary.expected_records && !summary.submission_records;
    $("clean").querySelector("h3").textContent = empty ? "No records to check" : "No findings";
    $("clean").querySelector("p").textContent = empty
      ? "Both files contain headers only. Check the export dates and try again."
      : "Each assigned ID has one matching submission marked complete.";
    return;
  }
  for (let i = start; i < end; i++) addFinding(current.visible[i], i);
  updateExpandButton();
  const scope = count < findings.length ? " (" + findings.length + " total)" : "";
  $("range").textContent = `Showing ${start + 1}–${end} of ${count}` + scope;
  $("page").textContent = `Page ${page + 1} of ${Math.ceil(count / pageSize)}`;
  $("prev").disabled = page === 0;
  $("next").disabled = end === count;
}

const codeFields = Object.keys(defaultStatusCodes);

function isCustom(codes) {
  return codeFields.some(field => codes[field].length !== 1 ||
    codes[field][0] !== defaultStatusCodes[field][0]);
}

function readCodes() {
  // Allow a single final line ending when pasting a list from a codebook.
  return Object.fromEntries(codeFields.map(field => {
    const input = $(field + "Codes").value.replace(/\n$/, "");
    return [field, input.split("\n").map(trimEdges)];
  }));
}

function updateCodeMode() {
  $("codeMode").textContent = isCustom(readCodes()) ? "Custom" : "Default";
  for (const field of codeFields) {
    const input = $(field + "Codes");
    input.removeAttribute("aria-invalid");
    input.setAttribute("aria-describedby", "codeHint");
  }
  $("problem").textContent = "";
}

function fillCodes(codes) {
  for (const field of codeFields) $(field + "Codes").value = codes[field].join("\n");
  updateCodeMode();
}

$("codePanel").addEventListener("input", updateCodeMode);
$("restoreCodes").onclick = () => {
  fillCodes(defaultStatusCodes);
  $("completeCodes").focus();
};

function display(files, mapping, statusCodes, data, exportUrl) {
  version++;
  current = { files, mapping, data, statusCodes };
  $("customCodes").hidden = !isCustom(statusCodes);
  const { summary: s, findings } = data;
  const sample = sources.every(side => files[side].sample);
  $("sample").hidden = !sample;
  $("leftName").textContent = files.expected.name;
  $("rightName").textContent = files.submissions.name;
  $("assignments").textContent = s.expected_records;
  $("visits").textContent = s.submission_records;
  $("matches").textContent = s.ids_in_both;
  $("complete").textContent = s.groups_by_outcome.complete;
  const distinct = count => count + (count === 1 ? " distinct ID" : " distinct IDs");
  $("assigned").textContent = distinct(s.distinct_expected_ids);
  $("submitted").textContent = distinct(s.distinct_submitted_ids);
  $("coverage").textContent = s.distinct_expected_ids
    ? (s.ids_in_both / s.distinct_expected_ids).toLocaleString("en", { style: "percent", maximumFractionDigits: 1 }) + " of assigned IDs"
    : "No assigned IDs";
  showChart(data);
  clearReview();
  $("exportSummary").href = exportUrl;
  $("findingType").add(new Option("All finding types", ""));
  for (const { code, count } of data.breakdown) {
    $("findingType").add(new Option(categories[code] + " (" + count + ")", code));
  }
  applyFilters();
  for (const id of ["results", "edit", "sources"]) $(id).hidden = false;
  $("empty").hidden = true;
  $("clear").disabled = false;
  $("notice").className = "sr";
  $("notice").textContent = (sample ? "Sample data. " : "") + `Check complete. ${findings.length} ${findings.length === 1 ? "finding" : "findings"}.`;
}

function clearSession() {
  version++;
  stopWorker();
  if ($("setup").open) $("setup").close();
  current = draft = null;
  page = 0;
  clearReview();
  fillCodes(defaultStatusCodes);
  $("slots").replaceChildren();
  for (const id of ["rows", "legend", "arcs", "leftName", "rightName", "assignments", "visits",
    "matches", "complete", "assigned", "submitted", "coverage", "range", "page", "total", "problem"]) {
    $(id).replaceChildren();
  }
  for (const id of ["sample", "customCodes", "edit", "sources", "results"]) $(id).hidden = true;
  $("empty").hidden = false;
  $("clear").disabled = true;
  $("loadSample").disabled = false;
  $("notice").className = "sr";
  $("notice").textContent = "Session cleared.";
}

$("expandAll").onclick = () => {
  const open = !!$("rows").querySelector('[aria-expanded="false"]');
  for (const button of $("rows").querySelectorAll(".toggle")) expand(button, open);
  updateExpandButton();
};
for (const [control, change] of [["prev", -1], ["next", 1]]) {
  $(control).onclick = () => {
    page += change;
    showPage();
    $("queueTitle").focus();
  };
}

function showFields(side, file, selected = {}) {
  const fields = $(side + "-fields");
  fields.replaceChildren();
  fields.hidden = !file;
  if (!file) return;
  for (const [role, title] of Object.entries(labels[side])) {
    const label = element("label", title);
    const select = element("select");
    select.id = side + "-" + role;
    const optional = role === "visit_no";
    select.required = !optional;
    select.add(new Option(optional ? "Ignore column" : "Select column", ""));
    for (const name of file.headers) select.add(new Option(name, name));
    const match = Object.hasOwn(selected, role) ? selected[role] : role;
    select.value = file.headers.includes(match) ? match : "";
    select.addEventListener("change", () => {
      if (fields.querySelector('[aria-invalid="true"]')) clearFieldError(side);
      $("problem").textContent = "";
    });
    label.append(select);
    fields.append(label);
  }
}

function problem(message) {
  $("problem").textContent = message;
  $("problem").focus();
}

function clearFieldError(side) {
  $(side + "-error").textContent = "";
  const picker = $(side + "-file");
  picker.removeAttribute("aria-invalid");
  picker.setAttribute("aria-describedby", side + "-filename");
  for (const field of $(side + "-fields").querySelectorAll("select")) {
    field.removeAttribute("aria-invalid");
    field.removeAttribute("aria-describedby");
  }
}

function fieldError(side, message, input = $(side + "-file")) {
  clearFieldError(side);
  const error = $(side + "-error");
  const fileError = input.type === "file";
  const target = fileError ? input.closest(".fileline") : $(side + "-fields");
  target.after(error);
  input.setAttribute("aria-invalid", "true");
  input.setAttribute("aria-describedby", fileError ? error.id + " " + side + "-filename" : error.id);
  error.textContent = message;
  input.focus();
  target.scrollIntoView({ block: "center" });
}

function makeSlot(side, selected) {
  const title = side === "expected" ? "Assignments" : "Submissions";
  const slot = element("section", undefined, "slot");
  const line = element("div", undefined, "fileline");
  const picker = element("label", undefined, "picker");
  const input = element("input");
  input.type = "file";
  input.accept = ".csv,text/csv";
  input.id = side + "-file";
  input.setAttribute("aria-label", "Choose CSV for " + title.toLowerCase());
  const name = element("bdi", draft[side]?.name ?? "No file selected", "filename");
  name.id = side + "-filename";
  name.setAttribute("role", "status");
  input.setAttribute("aria-describedby", name.id);
  const fields = element("div", undefined, "fields");
  fields.id = side + "-fields";
  picker.append(icon("folder"), "Choose CSV", input);
  line.append(picker, name);
  const error = element("p", "", "field-error");
  error.id = side + "-error";
  error.setAttribute("role", "alert");
  slot.append(element("h3", title), line, error, fields);
  $("slots").append(slot);
  showFields(side, draft[side], selected);

  let request = 0;
  input.onchange = async () => {
    const file = input.files[0];
    if (!file || !draft || !$("setup").open) return;
    const pending = ++request;
    const session = draft;
    input.value = "";
    delete session[side];
    clearFieldError(side);
    showFields(side, null);
    $("problem").textContent = "";
    name.textContent = "Reading…";
    $("run").disabled = true;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (draft !== session || request !== pending || !$("setup").open) return;
      const headers = readHeaders(bytes, side);
      session[side] = { name: file.name, bytes, headers };
      name.textContent = file.name;
      showFields(side, session[side]);
    } catch (error) {
      if (draft !== session || request !== pending || !$("setup").open) return;
      name.textContent = "Choose another file";
      fieldError(side, error instanceof CsvError ? error.message : "Could not read the selected CSV.");
    } finally {
      if (draft === session) $("run").disabled = !session.expected || !session.submissions;
    }
  };
}

function openSetup(edit) {
  // Starting a draft supersedes any pending sample fetch or background sample check.
  version++;
  stopWorker();
  $("stopped").textContent = "";
  if (!current) {
    $("empty").hidden = false;
    $("loadSample").disabled = false;
  }
  draft = edit ? { ...current.files } : {};
  $("slots").replaceChildren();
  $("setupTitle").textContent = edit ? "Edit inputs" : "New check";
  fillCodes(edit ? current.statusCodes : defaultStatusCodes);
  $("codePanel").open = edit && isCustom(current.statusCodes);
  for (const side of sources) makeSlot(side, edit ? current.mapping[side] : {});
  $("run").disabled = !edit;
  $("setup").showModal();
}

const stages = {
  assignments: "Reading assignments",
  submissions: "Reading submissions",
  reconcile: "Matching IDs and checking statuses",
  report: "Preparing the report",
};

function showStage(stage) {
  const keys = Object.keys(stages);
  const index = keys.indexOf(stage);
  $("progress").max = keys.length;
  if (index < 0) {
    $("progress").removeAttribute("value");
    $("stage").textContent = "Starting the local check…";
    return;
  }
  $("progress").value = index;
  $("stage").textContent = `Step ${index + 1} of ${keys.length} · ${stages[stage]}`;
}

function stopWorker() {
  if (!active) return;
  const job = active;
  active = null;
  job.worker?.terminate();
  if (job.fromSetup) {
    $("running").hidden = true;
    $("inputForm").hidden = false;
    $("setup").setAttribute("aria-labelledby", "setupTitle");
    $("run").disabled = false;
  } else {
    $("loadSample").disabled = false;
  }
}

function cancelCheck() {
  if (!active?.fromSetup) return;
  stopWorker();
  $("stopped").textContent = "Check canceled. Your inputs are ready to review or run again.";
  $("run").focus();
}

$("cancelCheck").onclick = cancelCheck;
$("setup").oncancel = event => {
  if (!active?.fromSetup) return;
  event.preventDefault();
  cancelCheck();
};

function startCheck(files, mapping, statusCodes, fromSetup) {
  if (active) return;
  const job = { fromSetup };
  active = job;
  if (fromSetup) {
    $("problem").textContent = "";
    $("stopped").textContent = "";
    $("inputForm").hidden = true;
    $("run").disabled = true;
    $("running").hidden = false;
    $("setup").setAttribute("aria-labelledby", "runningTitle");
    showStage();
    $("cancelCheck").focus();
  }

  function fail(error, fallback) {
    if (active !== job) return;
    stopWorker();
    const message = error?.type === "invalid" ? error.message : fallback ??
      "The background check failed. Check that the local server is running and your browser allows Web Workers, then retry.";
    if (!fromSetup) {
      $("empty").hidden = false;
      $("notice").className = "load-error";
      $("notice").textContent = message;
    } else if (sources.includes(error?.source)) {
      fieldError(error.source, message);
    } else if (codeFields.includes(error?.field)) {
      $("codePanel").open = true;
      const input = $(error.field + "Codes");
      input.setAttribute("aria-invalid", "true");
      input.setAttribute("aria-describedby", "problem codeHint");
      $("problem").textContent = message;
      input.focus();
    } else {
      problem(message);
    }
  }

  try {
    const worker = new Worker(new URL("./check-worker.mjs", import.meta.url), { type: "module" });
    job.worker = worker;
    worker.onerror = worker.onmessageerror = () => fail();
    worker.onmessage = ({ data }) => {
      // A canceled round must never publish a result into a newer check.
      if (active !== job) return;
      if (fromSetup && !$("setup").open) return stopWorker();
      if (data?.type === "progress") {
        if (fromSetup) showStage(data.stage);
        return;
      }
      if (data?.type !== "complete") return fail(data);
      // Preserve the active report and its download until the replacement is ready.
      let exportUrl;
      try {
        const csv = summaryCsv(data.result);
        exportUrl = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
      } catch {
        fail(null, "Could not prepare the summary download. Please retry the check.");
        return;
      }
      stopWorker();
      // A manual reload hides the sample button. Keep focus if the user moved elsewhere.
      const reloaded = !$("empty").hidden &&
        [document.body, $("loadSample")].includes(document.activeElement);
      if (fromSetup) $("setup").close();
      display(files, mapping, statusCodes, data.result, exportUrl);
      if (fromSetup || reloaded) $("main").focus();
    };
    // Keep the original buffers usable for retries and edits, including after termination.
    const inputs = Object.fromEntries(sources.map(side => [side, { bytes: files[side].bytes }]));
    worker.postMessage({ files: inputs, mapping, statusCodes });
  } catch {
    fail();
  }
}

$("inputForm").onsubmit = event => {
  event.preventDefault();
  if (active || !draft?.expected || !draft.submissions) return;
  if (Boolean(draft.expected.sample) !== Boolean(draft.submissions.sample)) {
    const side = draft.expected.sample ? "expected" : "submissions";
    fieldError(side, "Replace both sample files before running a check with your own data.");
    return;
  }
  const mapping = { expected: {}, submissions: {} };
  for (const side of sources) {
    clearFieldError(side);
    const selected = new Map();
    for (const [role, label] of Object.entries(labels[side])) {
      const input = $(side + "-" + role);
      const column = input.value;
      if (column && selected.has(column)) {
        fieldError(side, `Choose separate columns for ${selected.get(column)} and ${label}.`, input);
        return;
      }
      selected.set(column, label);
      mapping[side][role] = column || null;
    }
  }
  startCheck(draft, mapping, readCodes(), true);
};

$("setup").onclose = () => {
  if ($("setup").open) return;
  if (active?.fromSetup) stopWorker();
  $("stopped").textContent = "";
  draft = null;
  $("slots").replaceChildren();
  fillCodes(defaultStatusCodes);
};
for (const button of document.querySelectorAll(".close")) {
  button.onclick = () => button.closest("dialog").close();
}
$("edit").onclick = () => openSetup(true);
$("start").onclick = () => openSetup(false);
$("clear").onclick = () => {
  clearSession();
  $("start").focus();
};
// A browser can preserve the live document for Back/Forward navigation.
window.addEventListener("pagehide", clearSession);
$("guide").onclick = () => $("help").showModal();

async function loadSample() {
  const request = ++version;
  $("loadSample").disabled = true;
  try {
    const files = {};
    for (const side of sources) {
      if (version !== request) return;
      const name = side + ".csv";
      const response = await fetch("./examples/" + name);
      if (!response.ok) throw new Error("Sample unavailable");
      const bytes = new Uint8Array(await response.arrayBuffer());
      files[side] = { name, bytes, headers: readHeaders(bytes, side), sample: true };
    }
    if (version === request) startCheck(files, { expected: {}, submissions: {} }, defaultStatusCodes, false);
  } catch {
    if (version === request) {
      $("empty").hidden = false;
      $("notice").className = "load-error";
      $("notice").textContent = "The sample could not load. You can still choose two local files.";
    }
  } finally {
    if (!active) $("loadSample").disabled = false;
  }
}
$("loadSample").onclick = loadSample;
loadSample();
