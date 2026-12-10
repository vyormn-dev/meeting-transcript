import fs from "node:fs";

const id = process.argv[2] || "950";
const key = fs
  .readFileSync("D:/Projects/AIwebsite/.env.local", "utf8")
  .split(/\r?\n/)
  .find((l) => l.startsWith("N8N_API_KEY="))
  ?.slice("N8N_API_KEY=".length)
  .trim();
const headers = { "X-N8N-API-KEY": key, Accept: "application/json" };

for (let i = 0; i < 48; i++) {
  const j = await (
    await fetch(`https://n8n.bestechvision.com/api/v1/executions/${id}`, {
      headers,
    })
  ).json();
  console.log(
    JSON.stringify({
      i,
      status: j.status,
      stoppedAt: j.stoppedAt || null,
    }),
  );
  if (j.status && j.status !== "running") break;
  await new Promise((r) => setTimeout(r, 5000));
}
