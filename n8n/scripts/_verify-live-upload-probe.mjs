import fs from "node:fs";

function readEnv(filePath) {
  const out = {};
  try {
    for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
      if (!line || line.startsWith("#") || !line.includes("=")) continue;
      const i = line.indexOf("=");
      out[line.slice(0, i)] = line.slice(i + 1);
    }
  } catch {}
  return out;
}

const key = String(readEnv("D:/Projects/AIwebsite/.env.local").N8N_API_KEY || "").trim();
const res = await fetch("https://n8n.bestechvision.com/api/v1/workflows/McrZ5MO59AboCcB2", {
  headers: { "X-N8N-API-KEY": key },
});
const wf = await res.json();
const node = wf.nodes?.find((x) => x.name === "Upload Package to WordPress");
const code = node?.parameters?.jsCode || "";
console.log({
  ok: res.ok,
  name: wf.name,
  updatedAt: wf.updatedAt || wf.updated_at || null,
  hasBind: code.includes("httpRequest.bind(this.helpers)"),
  hasOptionalHttp: code.includes('typeof httpRequest === "function"'),
  stillBareCall: /const probe = await probeElementorRest\(baseUrl, authHeader\);/.test(code),
});
