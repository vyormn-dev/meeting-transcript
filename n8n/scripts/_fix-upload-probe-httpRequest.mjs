/**
 * One-shot: fix Upload Package to WordPress probe to use n8n httpRequest
 * (Code nodes have no global fetch → "fetch is not defined").
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const workflowPath = path.join(
  __dirname,
  "../workflows/AIWP-53-transcript-to-website-design.json",
);

const wf = JSON.parse(fs.readFileSync(workflowPath, "utf8"));
const node = wf.nodes.find((x) => x.name === "Upload Package to WordPress");
if (!node) throw new Error("Upload Package to WordPress node missing");

let code = node.parameters.jsCode;

const start = code.indexOf("async function probeElementorRest(baseUrl, authHeader)");
if (start < 0) throw new Error("probeElementorRest not found");
const end = code.indexOf("\nfunction ensureFullDocument", start);
if (end < 0) throw new Error("end of probe block not found");

const newProbe = `async function probeElementorRest(baseUrl, authHeader, httpRequest) {
  const base = String(baseUrl || "").replace(/\\/$/, "");
  const url = \`\${base}/wp-json/wp/v2/pages?per_page=1&context=edit\`;
  const headers = { Authorization: authHeader, Accept: "application/json" };
  try {
    let pages;
    if (typeof httpRequest === "function") {
      const response = await httpRequest({
        method: "GET",
        url,
        headers,
        json: true,
        returnFullResponse: true,
        ignoreHttpStatusErrors: true,
      });
      const status = response.statusCode || response.status || 0;
      if (status < 200 || status >= 300) {
        return { ok: false, reason: \`pages HTTP \${status}\` };
      }
      pages = response.body;
    } else {
      const res = await fetch(url, { headers });
      if (!res.ok) return { ok: false, reason: \`pages HTTP \${res.status}\` };
      pages = await res.json();
    }
    const sample = Array.isArray(pages) ? pages[0] : null;
    const meta = sample?.meta || {};
    const ready = "_elementor_edit_mode" in meta && "_elementor_data" in meta;
    return { ok: ready, reason: ready ? "elementor_meta_ready" : "elementor_meta_missing" };
  } catch (e) {
    return { ok: false, reason: String(e?.message || e) };
  }
}
`;

code = code.slice(0, start) + newProbe + code.slice(end);

const oldCall = "const probe = await probeElementorRest(baseUrl, authHeader);";
const newCall = `const probe = await probeElementorRest(
    baseUrl,
    authHeader,
    this.helpers.httpRequest.bind(this.helpers),
  );`;
if (!code.includes(oldCall)) throw new Error("probe call site not found");
code = code.replace(oldCall, newCall);

node.parameters.jsCode = code;
fs.writeFileSync(workflowPath, JSON.stringify(wf, null, 2) + "\n");

console.log("fixed local workflow", {
  hasBind: code.includes("httpRequest.bind(this.helpers)"),
  probeUsesOptionalHttp: code.includes('typeof httpRequest === "function"'),
});
