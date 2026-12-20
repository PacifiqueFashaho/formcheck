import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

const assets = new Map([
  ["/", "index.html"], ["/index.html", "index.html"],
  ["/dashboard.css", "dashboard.css"],
  ...["dashboard", "check-worker", "overview", "csv", "diagnose", "reconcile"].map(name =>
    ["/src/" + name + ".mjs", "src/" + name + ".mjs"]),
  ...["expected", "submissions"].map(name =>
    ["/examples/" + name + ".csv", "examples/" + name + ".csv"]),
]);
const types = { html: "text/html", css: "text/css", mjs: "text/javascript", csv: "text/csv" };

export const dashboardPolicy = "default-src 'none'; script-src 'self'; worker-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
// Worker modules load locally. Reconciliation itself requires no data requests.
const workerPolicy = "default-src 'none'; script-src 'self'; connect-src 'none'; worker-src 'none'";

export function dashboardServer() {
  return createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    res.setHeader("Content-Security-Policy", req.url === "/src/check-worker.mjs" ? workerPolicy : dashboardPolicy);
    const port = req.socket.localPort;
    if (req.headers.host !== `127.0.0.1:${port}` && req.headers.host !== `localhost:${port}`) {
      return res.writeHead(403).end();
    }
    if (req.method !== "GET" && req.method !== "HEAD") {
      return res.writeHead(405, { Allow: "GET, HEAD" }).end();
    }
    const file = assets.get(req.url);
    if (!file) return res.writeHead(404).end();
    try {
      const data = await readFile(new URL(file, import.meta.url));
      res.writeHead(200, { "Content-Type": types[file.split(".").pop()] + "; charset=utf-8" });
      res.end(data);
    } catch {
      res.writeHead(500).end();
    }
  });
}

if (import.meta.main) {
  const server = dashboardServer();
  server.listen(4186, "127.0.0.1", () => console.log("FormCheck is running at http://127.0.0.1:4186/"));
}
