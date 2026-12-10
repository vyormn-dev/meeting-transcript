import fs from "node:fs";

const key = fs
  .readFileSync("D:/Projects/AIwebsite/.env.local", "utf8")
  .split(/\r?\n/)
  .find((l) => l.startsWith("N8N_API_KEY="))
  ?.slice("N8N_API_KEY=".length)
  .trim();

const headers = { "X-N8N-API-KEY": key, Accept: "application/json" };
const w52 = await (
  await fetch("https://n8n.bestechvision.com/api/v1/workflows/SqWrfp1Sn3FpdW0X", {
    headers,
  })
).json();
const w53 = await (
  await fetch("https://n8n.bestechvision.com/api/v1/workflows/McrZ5MO59AboCcB2", {
    headers,
  })
).json();

const sign = w53.nodes.find((n) => n.name === "Sign Callback Next.js");
const code = String(sign?.parameters?.jsCode || "");
const driveNodes = w53.nodes.filter((n) =>
  [
    "Retrieve Google Drive Transcript",
    "Retrieve Relevant Client Assets",
    "Save Design To Drive",
  ].includes(n.name),
);

console.log(
  JSON.stringify(
    {
      aiwp52: {
        active: w52.active,
        hasTrigger: w52.nodes.some(
          (n) => n.name === "Trigger AIWP 53 Design Workflow",
        ),
        successTo: w52.connections?.["Success Summary"]?.main?.[0]?.[0]?.node,
      },
      aiwp53: {
        active: w53.active,
        driveBound: driveNodes.every(
          (n) =>
            n.credentials?.googleDriveOAuth2Api?.id &&
            !String(n.credentials.googleDriveOAuth2Api.id).includes("REPLACE"),
        ),
        hmacAssignmentStillPlaceholder: code.includes(
          "const secret = 'PASTE_SAME_SECRET_AS_N8N_WEBHOOK_HMAC_SECRET'",
        ),
        hasWait: w53.nodes.some((n) => n.name === "Wait for Approval"),
        hasWebhook: w53.nodes.some((n) => n.name === "Transcript Ready Trigger"),
      },
    },
    null,
    2,
  ),
);
