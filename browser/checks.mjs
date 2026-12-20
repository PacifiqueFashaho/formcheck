import { syntheticRound } from "../bench/round.mjs";

const frame = document.querySelector("iframe");
const output = document.querySelector("output");
const checks = [];
function check(condition, label) {
  if (!condition) throw new Error(label);
  checks.push(label);
}
const tick = () => new Promise(resolve => setTimeout(resolve, 20));
async function waitFor(test, name) {
  // Virtual timers can run ahead of background threads in headless browsers.
  for (let i = 0; i < 400; i++) {
    if (test()) return;
    await fetch("/wait");
  }
  throw new Error("Timed out waiting for " + name);
}
try {
  await waitFor(() => frame.contentDocument.getElementById("total")?.textContent === "14", "sample");
  const doc = frame.contentDocument;
  const $ = id => doc.getElementById(id);
  const all = selector => Array.from(doc.querySelectorAll(selector));
  const click = id => $(id).click();
  async function runCheck() {
    click("run");
    await waitFor(() => $("running").hidden, "background check");
  }

  check(!$("sample").hidden && $("matches").textContent === "7" && $("complete").textContent === "2", "sample counts");
  check(all("#legend b").reduce((n, e) => n + Number(e.textContent), 0) === 14, "legend total");
  check(all("#arcs circle").length === 7, "chart categories");
  const style = node => frame.contentWindow.getComputedStyle(node);
  function contrast(a, b) {
    function luminance(rgb) {
      const [r, g, blue] = rgb.match(/\d+/g).map(channel => {
        const x = Number(channel) / 255;
        return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * blue;
    }
    const left = luminance(a) + 0.05;
    const right = luminance(b) + 0.05;
    return Math.max(left, right) / Math.min(left, right);
  }
  const clearBoundary = node => contrast(style(node).borderTopColor, style(node).backgroundColor) >= 3;
  check([$("idSearch"), $("findingType")].every(clearBoundary), "filter control boundaries reach 3 to 1 contrast");
  check(all(".tag, #start, #sample").every(node => contrast(style(node).color, style(node).backgroundColor) >= 4.5),
    "sample tags and primary action reach 4.5 to 1 text contrast");
  check(["idSearch", "findingType"].every(id => $(id).labels[0].innerText.trim()),
    "filters retain visible labels after entry");
  $("main").focus();
  check(style($("pageTitle")).outlineStyle === "solid", "dashboard focus highlights the title");
  const context = doc.createElement("canvas").getContext("2d");
  for (const width of [1200, 960, 931, 768, 651, 600, 390, 320]) {
    frame.width = width;
    await tick();
    const html = doc.documentElement;
    const filter = $("findingType");
    context.font = style(filter).font;
    check(Array.from(filter.options).every(option =>
      context.measureText(option.textContent).width + 38 <= filter.clientWidth),
      "sample finding labels fit at " + width);
    check(frame.contentWindow.innerWidth === width && html.scrollWidth <= html.clientWidth &&
      all(".queue, .item, .chart").every(e => e.scrollWidth <= e.clientWidth + 1), "layout at " + width);
  }
  const first = all(".toggle")[0];
  first.focus();
  check(doc.activeElement === first, "focusable disclosure");
  first.click();
  check(first.getAttribute("aria-expanded") === "true" && !$("detail-0").hidden &&
    $("detail-0").innerText.includes("possible repeat upload"), "expanded reason and next step");
  click("expandAll");
  check(all(".detail:not([hidden])").length === 7 && $("expandAll").textContent === "Collapse page", "expand current page");
  click("expandAll");
  check(all(".detail:not([hidden])").length === 0, "collapse current page");
  click("next");
  check($("next").disabled && $("range").textContent.includes("8–14") &&
    doc.activeElement === $("queueTitle") && style($("queueTitle")).outlineStyle === "solid",
    "pagination and visible focus");
  click("prev");
  click("next");
  function search(value) {
    $("idSearch").value = value;
    $("idSearch").dispatchEvent(new Event("input"));
  }
  function selectType(value) {
    $("findingType").value = value;
    $("findingType").dispatchEvent(new Event("change"));
  }
  const visibleIds = () => all("#rows bdi").map(node => node.textContent).join(",");
  const download = $("exportSummary");
  const sampleUrl = download.href;
  const revoked = url => fetch(url).then(() => false, () => true);
  check(download.protocol === "blob:" && download.download === "formcheck-summary.csv",
    "local summary download target");
  const response = await fetch(sampleUrl);
  const sampleCsv = await response.text();
  check(response.headers.get("content-type").startsWith("text/csv") &&
    sampleCsv.includes("groups_missing,3") && sampleCsv.endsWith("findings,14\r\n") &&
    !/HH|expected\.csv|submissions\.csv/i.test(sampleCsv), "full sample CSV without identifiers");
  search("HH");
  check($("prev").disabled && !$("next").disabled && $("range").textContent.includes("1–7 of 8"),
    "search resets pagination");
  click("next");
  check(visibleIds() === "HH999", "filtered page two");
  selectType("missing");
  check(visibleIds() === "HH003,HH008" && $("page").textContent === "Page 1 of 1" &&
    $("range").textContent.includes("14 total"), "intersect type with search across pages");
  click("expandAll");
  check(all(".detail:not([hidden])").length === 2, "expand only matching findings");
  search("hh008");
  check($("table").hidden && $("paging").hidden && $("expandAll").hidden && $("clean").hidden &&
    !$("filters").hidden && $("noMatches").textContent.includes("No matching"), "no matches is distinct from clean");
  check($("total").textContent === "14" && $("matches").textContent === "7" && download.href === sampleUrl &&
    (await (await fetch(download.href)).text()) === sampleCsv, "filters preserve totals and the full export");
  selectType("unexpected");
  check(visibleIds() === "hh008" && !$("noMatches").textContent, "case-sensitive search");
  click("resetFilters");
  check(doc.activeElement === $("idSearch") && !$("idSearch").value && !$("findingType").value &&
    $("resetFilters").disabled && all(".item").length === 7, "clear filters restores focus and rows");
  selectType("invalid_id");
  check(visibleIds() === "Blank,Blank,Blank,Blank", "blank IDs accessible by type");
  check(all(".toggle").every(button => /(?:assignment|submission) row \d+/.test(button.getAttribute("aria-label"))),
    "blank ID disclosures identify file and row");
  selectType("missing");
  search("001");
  click("guide");
  check($("help").open, "guide");
  $("help").querySelector(".close").click();
  click("edit");
  check($("submissions-status").value === "status", "default column detection");
  check($("expected-file").getAttribute("aria-label") === "Choose CSV for assignments" &&
    $("submissions-file").getAttribute("aria-label") === "Choose CSV for submissions",
    "file controls include their visible label and purpose");
  check(all(".picker, #slots select, .code-fields textarea").every(clearBoundary),
    "file, mapping and status controls reach 3 to 1 boundary contrast");
  const realWorker = frame.contentWindow.Worker;
  frame.contentWindow.Worker = class {
    constructor() { throw new Error("private worker error"); }
  };
  await runCheck();
  check($("problem").textContent.includes("background check failed") &&
    !$("problem").textContent.includes("private") && !$("run").disabled &&
    download.href === sampleUrl, "worker startup failure allows retry without exposing internal errors");
  const pending = [];
  frame.contentWindow.Worker = class {
    postMessage() { pending.push(this); }
    terminate() { this.terminated = true; }
  };
  click("run");
  click("cancelCheck");
  click("run");
  pending[0].onmessage({ data: { type: "complete", result: null } });
  pending[0].onerror();
  check(pending[0].terminated && !$("running").hidden && !pending[1].terminated &&
    $("total").textContent === "14" && download.href === sampleUrl,
    "a canceled worker is terminated and late messages cannot replace a new check");
  pending[1].onerror();
  check(pending[1].terminated && $("running").hidden && !$("run").disabled &&
    doc.activeElement === $("problem") && visibleIds() === "001",
    "worker failure restores focus and keeps the filtered report");
  frame.contentWindow.Worker = realWorker;
  const originalCreate = frame.contentWindow.URL.createObjectURL;
  frame.contentWindow.URL.createObjectURL = () => { throw new Error("private URL error"); };
  try {
    await runCheck();
  } finally {
    frame.contentWindow.URL.createObjectURL = originalCreate;
  }
  check($("setup").open && !$("run").disabled && $("problem").textContent.includes("summary") &&
    !$("problem").textContent.includes("private") && download.href === sampleUrl &&
    visibleIds() === "001" && $("idSearch").value === "001", "failed summary creation preserves last successful report");
  click("run");
  check(!$("running").hidden && $("inputForm").hidden && $("run").disabled &&
    doc.activeElement === $("cancelCheck") && $("setup").scrollWidth <= $("setup").clientWidth,
    "running view focuses cancel and fits a 320px display");
  const escape = new Event("cancel", { cancelable: true });
  $("setup").dispatchEvent(escape);
  check(escape.defaultPrevented && $("setup").open && $("running").hidden &&
    !$("inputForm").hidden && doc.activeElement === $("run") && $("stopped").textContent.includes("canceled"),
    "dialog cancel event stops work and restores the draft");
  $("submissions-status").value = "assignment_id";
  await runCheck();
  check($("setup").open && $("submissions-error").textContent.includes("separate columns") &&
    $("submissions-error").textContent.includes("Interview status") && doc.activeElement === $("submissions-status") &&
    $("submissions-status").getAttribute("aria-describedby") === "submissions-error" &&
    $("submissions-status").getAttribute("aria-invalid") === "true", "mapping collision identifies the affected field");
  $("submissions-status").value = "status";
  $("submissions-status").dispatchEvent(new Event("change"));
  check(!$("submissions-status").hasAttribute("aria-invalid") && !$("submissions-error").textContent,
    "changing the conflicting selection clears the associated error");
  $("setup").querySelector(".close").click();
  await tick();
  check(!$("setup").open && $("total").textContent === "14", "cancel retains report");

  check(visibleIds() === "001" && download.href === sampleUrl, "failed edit and cancel preserve filters and CSV");

  async function choose(index, contents, name) {
    const input = all('input[type="file"]')[index];
    const data = new DataTransfer();
    data.items.add(new File([contents], name, { type: "text/csv" }));
    input.files = data.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await waitFor(() => all(".filename")[index].textContent !== "Reading…", name);
  }
  click("edit");
  await choose(0, "assignment_id\nA", "real.csv");
  await runCheck();
  check($("setup").open && $("submissions-error").textContent.includes("both sample files") && doc.activeElement === $("submissions-file"), "reject mixed sample and user files");
  $("setup").close();
  await tick();

  function enterCodes(field, text) {
    $(field).value = text;
    $(field).dispatchEvent(new Event("input", { bubbles: true }));
  }

  click("start");
  await choose(0, "assignment_id\n001\n002\n003\n004", "survey-round-".repeat(7) + "assigned.csv");
  check($("expected-filename").scrollWidth <= $("expected-filename").clientWidth &&
    $("expected-filename").offsetHeight > 25, "long filenames wrap in a narrow dialog");
  await choose(1, "assignment_id,status\n001,1\n002,Oui\n003,0\n004,01", "coded.csv");
  $("codePanel").querySelector("summary").click();
  check($("codePanel").open && $("completeCodes").value === "complete" &&
    $("incompleteCodes").value === "incomplete", "default codes visible");
  enterCodes("completeCodes", "1\nOui\n");
  enterCodes("incompleteCodes", "0\n 1 ");
  check($("codeMode").textContent === "Custom" && $("setup").scrollWidth <= $("setup").clientWidth,
    "custom code controls fit at 320px");
  await runCheck();
  check($("setup").open && $("problem").textContent.includes("also a complete code") &&
    doc.activeElement === $("incompleteCodes") && $("total").textContent === "14",
    "overlap focuses the field and preserves the prior report");
  enterCodes("incompleteCodes", "  ");
  $("codePanel").open = false;
  await runCheck();
  check($("codePanel").open && $("problem").textContent.includes("nonblank") &&
    $("incompleteCodes").getAttribute("aria-invalid") === "true", "blank rule opens error panel");
  enterCodes("incompleteCodes", "0");
  check(!$("incompleteCodes").hasAttribute("aria-invalid") && !$("problem").textContent,
    "editing clears the validation error");
  await runCheck();
  await tick();
  check($("leftName").scrollWidth <= $("leftName").clientWidth &&
    doc.documentElement.scrollWidth <= doc.documentElement.clientWidth, "long filenames fit on the dashboard");
  check(!$("customCodes").hidden && $("complete").textContent === "2" && $("total").textContent === "2" &&
    $("rows").innerText.includes("Incomplete") && $("rows").innerText.includes("Unknown status"),
    "custom statuses affect counts and findings");
  check(!$("idSearch").value && !$("findingType").value && $("findingType").options.length === 3 &&
    await revoked(sampleUrl), "successful round resets filters and releases the old export");
  const customCsv = await (await fetch(download.href)).text();
  check(customCsv.includes("groups_unknown_status,1") && customCsv.includes("groups_complete,2") &&
    !/Oui|assigned\.csv|coded\.csv|004/.test(customCsv), "CSV reflects custom rules without exposing labels");
  click("edit");
  check($("codePanel").open && $("completeCodes").value === "1\nOui" &&
    $("incompleteCodes").value === "0", "edit retains normalized lists");
  click("restoreCodes");
  check($("codeMode").textContent === "Default" && $("completeCodes").value === "complete",
    "restore defaults resets the draft");
  $("setup").querySelector(".close").click();
  await tick();
  click("edit");
  check($("completeCodes").value === "1\nOui" && $("complete").textContent === "2",
    "cancel discards the draft without changing the active rules");
  click("restoreCodes");
  await runCheck();
  await tick();
  check($("customCodes").hidden && $("complete").textContent === "0" && $("total").textContent === "4",
    "running with defaults recalculates all statuses");
  click("edit");
  enterCodes("completeCodes", "1");
  enterCodes("incompleteCodes", "0");
  await runCheck();
  await tick();
  click("start");
  check($("completeCodes").value === "complete" && $("incompleteCodes").value === "incomplete",
    "a new round starts independently");
  $("setup").close();
  await tick();
  click("clear");
  check($("customCodes").hidden && $("completeCodes").value === "complete" &&
    $("incompleteCodes").value === "incomplete", "clear session discards custom rules");

  click("start");
  check($("run").disabled, "new check requires files");
  await choose(0, "ID,ID\nA,A", "duplicate.csv");
  check($("expected-error").textContent.includes("distinct name") && $("run").disabled &&
    doc.activeElement === $("expected-file") && $("expected-file").getAttribute("aria-invalid") === "true" &&
    $("expected-file").getAttribute("aria-describedby").includes("expected-error"), "duplicate header focuses file picker");
  await choose(0, "Household,route\n001,X\n1,X\nHH003,Y\nHH004,Y", "roster.csv");
  await choose(1, "Result,Respondent ID,Visit\nincomplete,HH003,1\ncomplete,001,1\nincomplete,1,1\ncomplete,HH003,2\ncomplete,HH999,1", "visits.csv");
  check(!$("expected-error").textContent && !$("expected-file").hasAttribute("aria-invalid") &&
    $("expected-file").getAttribute("aria-describedby") === "expected-filename", "file replacement clears error state");
  check(!$("inputForm").checkValidity(), "unmapped required columns");
  $("expected-assignment_id").value = "Household";
  $("submissions-assignment_id").value = "Respondent ID";
  $("submissions-status").value = "Result";
  $("submissions-visit_no").value = "Visit";
  check($("setup").scrollWidth <= $("setup").clientWidth, "small screen file dialog");
  await runCheck();
  await tick();
  check(!$("setup").open && $("sample").hidden && $("total").textContent === "4" &&
    $("matches").textContent === "3" && $("complete").textContent === "1", "mapped local report");
  check($("rows").textContent.includes("distinct visit number"), "mapped visit evidence");
  click("edit");
  check($("submissions-visit_no").value === "Visit", "retained mapping");
  $("submissions-visit_no").value = "";
  await runCheck();
  await tick();
  check($("rows").textContent.includes("visit numbers are unavailable"), "ignored optional column");
  click("start");
  await choose(0, "assignment_id\nA", "expected.csv");
  await choose(1, "assignment_id,status\nprivate", "ragged.csv");
  await runCheck();
  check($("submissions-error").textContent.includes("record 1") &&
    !$("submissions-error").textContent.includes("private") && doc.activeElement === $("submissions-file") &&
    $("total").textContent === "4", "malformed data preserves previous report");
  await choose(1, "assignment_id,status\nA,complete", "clean.csv");
  await runCheck();
  await tick();
  check($("filters").hidden && (await (await fetch(download.href)).text()).includes("findings,0"),
    "clean round hides filters and exports zero findings");
  check(!$("clean").hidden && $("clean").innerText.includes("No findings") && $("table").hidden, "clean data");
  click("start");
  await choose(0, "assignment_id", "empty.csv");
  await choose(1, "assignment_id,status", "header.csv");
  await runCheck();
  await tick();
  check($("clean").innerText.includes("No records") && $("coverage").innerText.includes("No assigned"), "header-only data");
  click("start");
  await choose(0, 'assignment_id\n<img src=x>', "literal.csv");
  await choose(1, "assignment_id,status", "empty.csv");
  await runCheck();
  await tick();
  check($("rows").textContent.includes("<img src=x>") && !$("rows").querySelector("img"), "IDs treated as text");
  search("<img");
  selectType("missing");
  const finalUrl = download.href;
  click("clear");
  check(!$("idSearch").value && !$("findingType").options.length && !download.hasAttribute("href") &&
    await revoked(finalUrl), "clear session removes filters and revokes the export");
  check($("results").hidden && !$("empty").hidden && !$("leftName").textContent &&
    !$("rows").textContent && !all('input[type="file"]').length, "clear session");
  $("loadSample").focus();
  click("loadSample");
  await waitFor(() => !$("results").hidden, "reload sample");
  check(!$("sample").hidden && $("total").textContent === "14" && doc.activeElement === $("main"),
    "reloading the sample moves focus from the hidden control to the dashboard");
  frame.width = 1200;
  const large = syntheticRound(50000, 24);
  click("start");
  await choose(0, large.expected.bytes, "large-assignments.csv");
  await choose(1, large.submissions.bytes, "large-visits.csv");
  const priorUrl = download.href;
  const stages = [];
  const observer = new MutationObserver(() => {
    if ($("stage").textContent.startsWith("Step")) stages.push($("progress").value);
  });
  observer.observe($("stage"), { childList: true });
  click("run");
  await waitFor(() => stages.includes(1) || $("running").hidden, "large check progress");
  check(!$("running").hidden && $("progress").max === 4 && $("run").disabled &&
    $("total").textContent === "14" && download.href === priorUrl,
    "background processing reports progress before publishing results");
  click("cancelCheck");
  check($("setup").open && !$("inputForm").hidden && !$("run").disabled &&
    $("expected-filename").textContent === "large-assignments.csv" &&
    $("submissions-status").value === "status" && $("total").textContent === "14" &&
    download.href === priorUrl, "cancel during a large check preserves inputs and previous report");
  stages.length = 0;
  await runCheck();
  observer.disconnect();
  check(stages.join(",") === "0,1,2,3" && $("running").hidden && !$("setup").open &&
    doc.activeElement === $("main"), "retry reaches all four stages in order and restores dashboard focus");
  await tick();
  check(!$("setup").open && $("complete").textContent === "32500" && $("total").textContent === "20000",
    "50,000 records per file with 24 extra submission fields");
  check(all(".item").length === 7 && $("page").textContent === "Page 1 of 2858",
    "large report renders only the first page");
  selectType("missing");
  search("HH00049995");
  check(visibleIds() === "HH00049995" && $("rows").textContent.includes("49996"),
    "large report finds a missing assignment near the end");
  check((await (await fetch(download.href)).text()).includes("findings,20000"),
    "large filtered report exports full counts");
  click("clear");
  check(!$("rows").childElementCount && !$("idSearch").value && $("results").hidden,
    "large report clears successfully");
  // Control completion order without real files or clock assumptions.
  function beginRead(read) {
    const input = $("expected-file");
    const files = new DataTransfer();
    files.items.add(new File([""], "private-read.csv", { type: "text/csv" }));
    input.files = files.files;
    input.files[0].arrayBuffer = read;
    return input.onchange();
  }
  click("start");
  await beginRead(async () => { throw new Error("PRIVATE-READ"); });
  check($("run").disabled && $("expected-error").textContent.includes("Could not read") &&
    !doc.body.textContent.includes("PRIVATE-READ"), "failed file reads omit raw errors");
  let resolveRead;
  const delayed = beginRead(() => new Promise(resolve => { resolveRead = resolve; }));
  await choose(0, "assignment_id\nPRIVATE-12", "replacement.csv");
  resolveRead(new TextEncoder().encode("old_header\nOLD").buffer);
  await delayed;
  check($("expected-filename").textContent === "replacement.csv" &&
    $("expected-assignment_id").value === "assignment_id", "late file read cannot replace the newer selection");

  // Simulate entering the browser's history cache with a report and draft open.
  await choose(1, "assignment_id,status", "private-visits.csv");
  await runCheck();
  search("PRIVATE-12");
  const privateUrl = download.href;
  click("edit");
  enterCodes("completeCodes", "PRIVATE-CODE");
  const app = frame.contentWindow;
  check(visibleIds() === "PRIVATE-12" && !app.location.href.includes("PRIVATE") &&
    app.localStorage.length === 0 && app.sessionStorage.length === 0 && !doc.cookie &&
    !(await app.indexedDB.databases()).length && !(await app.caches.keys()).length,
    "active round leaves URL and browser storage free of survey data");
  const abandoned = beginRead(() => new Promise(resolve => { resolveRead = resolve; }));
  app.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
  resolveRead(new TextEncoder().encode("assignment_id\nLATE").buffer);
  await abandoned;
  await tick();
  check($("results").hidden && !$("setup").open && !$("idSearch").value &&
    !$("slots").childElementCount && !doc.body.textContent.includes("PRIVATE-12") &&
    $("completeCodes").value === "complete" && !$("leftName").textContent &&
    !download.hasAttribute("href") && await revoked(privateUrl), "leaving the page clears report, draft and export");
  check(!doc.body.innerHTML.includes("PRIVATE-12") && !doc.body.innerHTML.includes("private-read.csv") &&
    !doc.body.innerHTML.includes("private-visits.csv"), "late file read after cleanup cannot restore private content");
  click("loadSample");
  await waitFor(() => !$("results").hidden, "sample after history transition");
  click("edit");
  const beforeExit = download.href;
  let terminating;
  app.Worker = class {
    postMessage() { terminating = this; }
    terminate() { this.terminated = true; }
  };
  click("run");
  app.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
  terminating.onmessage({ data: { type: "complete", result: null } });
  app.Worker = realWorker;
  check(terminating.terminated && $("results").hidden && !$("setup").open && $("running").hidden &&
    await revoked(beforeExit), "leaving during a check stops the worker and ignores stale results");
  output.textContent = "PASS " + checks.length + " browser checks\n" + checks.join("\n");
} catch (error) {
  output.textContent = "FAIL after " + checks.length + " checks: " + error.message + "\n" + error.stack;
}
