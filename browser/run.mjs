// Run the in-page checks with a disposable profile. No driver or open browser session required.
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { dashboardPolicy, dashboardServer } from "../serve.mjs";

const edge = process.env.FORMCHECK_BROWSER ||
  join(process.env["ProgramFiles(x86)"] || "", "Microsoft", "Edge", "Application", "msedge.exe");
const root = fileURLToPath(new URL("../", import.meta.url));
const html = await readFile(join(root, "index.html"));
const checks = await readFile(join(root, "browser/checks.mjs"));
const generator = await readFile(join(root, "bench/round.mjs"));
const assets = dashboardServer();
const testPolicy = dashboardPolicy.replace("frame-ancestors 'none'", "frame-ancestors 'self'");
let unexpectedRequest = false;
let finishPage;
// Only this test server permits framing the app for exact viewport sizes.
const server = createServer((req, res) => {
  // Flag unexpected traffic without retaining paths or file contents.
  if (req.method !== "GET" || req.url.includes("?") || req.headers["content-length"] ||
      req.headers["transfer-encoding"]) unexpectedRequest = true;
  if (req.url === "/") {
    // --dump-dom captures the page on load. Run the module while the document
    // is streaming and finish the response only once the checks have settled.
    res.writeHead(200, { "Content-Type": "text/html" });
    res.write('<!doctype html><meta charset="utf-8"><output>Waiting</output>' +
      '<iframe width="1200" height="860" src="/dashboard"></iframe>' +
      '<script type="module" async src="/checks.mjs"></script>');
    finishPage = () => res.end();
  } else if (req.url === "/dashboard") {
    res.writeHead(200, { "Content-Type": "text/html", "Content-Security-Policy": testPolicy }).end(html);
  } else if (req.url === "/bench/round.mjs") {
    res.writeHead(200, { "Content-Type": "text/javascript" }).end(generator);
  } else if (req.url === "/done") {
    res.writeHead(204).end();
    finishPage?.();
  } else if (req.url === "/checks.mjs") {
    res.writeHead(200, { "Content-Type": "text/javascript" }).end(checks);
  } else {
    res.on("finish", () => {
      if (res.statusCode !== 200 && req.url !== "/favicon.ico") unexpectedRequest = true;
    });
    assets.emit("request", req, res);
  }
});

const profile = await mkdtemp(join(root, ".formcheck-test-"));
try {
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const { stdout } = await promisify(execFile)(edge, [
    "--headless", "--no-first-run", "--no-default-browser-check", "--disable-background-networking",
    "--disable-component-update", "--disable-sync", "--disable-extensions", "--user-data-dir=" + profile,
    "--dump-dom", "http://127.0.0.1:" + server.address().port + "/",
  ], { windowsHide: true, timeout: 35000 });
  const result = stdout.match(/<output>(.*?)<\/output>/s)?.[1];
  if (unexpectedRequest) throw new Error("Unexpected dashboard request during the local checks.");
  console.log(result || "Browser returned no results");
  if (!result?.startsWith("PASS")) process.exitCode = 1;
} finally {
  server.close();
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
