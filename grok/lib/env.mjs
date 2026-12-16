import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(__dirname, "../..");

/**
 * Load KEY=VALUE pairs from a dotenv file into process.env (does not override existing).
 */
export function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
    const i = trimmed.indexOf("=");
    const key = trimmed.slice(0, i).trim();
    let value = trimmed.slice(i + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (key && process.env[key] === undefined) process.env[key] = value;
  }
}

export function loadProjectEnv() {
  loadEnvFile(path.join(REPO_ROOT, ".env"));
  loadEnvFile(path.join(REPO_ROOT, ".env.local"));
}

export function readJsonIfExists(filePath) {
  if (!fs.existsSync(filePath)) return null;
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

export function env(name, fallback = "") {
  const v = process.env[name];
  return v == null || v === "" ? fallback : String(v);
}

export function requireEnv(name) {
  const v = env(name);
  if (!v) throw new Error(`Missing required env: ${name}`);
  return v;
}

export function parseArgs(argv = process.argv.slice(2)) {
  const flags = new Set();
  const positionals = [];
  let jsonPath = null;
  let htmlPath = null;
  let jobPath = null;
  let modelLabel = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--dry-run" || a === "--dry") flags.add("dry-run");
    else if (a === "--skip-design-trigger") flags.add("skip-design-trigger");
    else if (a === "--finalize") flags.add("finalize");
    else if (a === "--claude-api") flags.add("claude-api");
    else if (a === "--personal-api") flags.add("personal-api");
    else if (a === "--queue-only") flags.add("queue-only");
    else if (a === "--help" || a === "-h") flags.add("help");
    else if (a === "--payload" || a === "-p") {
      jsonPath = argv[++i];
    } else if (a === "--html") {
      htmlPath = argv[++i];
    } else if (a === "--job") {
      jobPath = argv[++i];
    } else if (a === "--model-label") {
      modelLabel = argv[++i];
    } else if (a === "--provider") {
      flags.add(`provider:${argv[++i]}`);
    } else if (!a.startsWith("-")) {
      positionals.push(a);
    }
  }
  return {
    flags,
    positionals,
    jsonPath,
    htmlPath,
    jobPath,
    modelLabel,
    dryRun: flags.has("dry-run"),
  };
}
