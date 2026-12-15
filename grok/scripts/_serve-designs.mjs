import http from "node:http";
import fs from "node:fs";
import path from "node:path";

const dir = path.resolve("grok/jobs/_figma_push");
const port = 8791;
const server = http.createServer((req, res) => {
  const name = decodeURIComponent((req.url || "/").split("?")[0].replace(/^\//, ""));
  const file = path.join(dir, name);
  if (!name || !file.startsWith(dir) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("not found");
    return;
  }
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  fs.createReadStream(file).pipe(res);
});
server.listen(port, "127.0.0.1", () => {
  console.log(`serving ${dir} at http://127.0.0.1:${port}`);
});
