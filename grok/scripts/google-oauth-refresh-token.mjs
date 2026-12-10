#!/usr/bin/env node
/**
 * One-time helper: open browser OAuth consent and write refresh_token
 * to n8n/secrets/google.local.json.
 *
 * Usage:
 *   node grok/scripts/google-oauth-refresh-token.mjs
 *
 * Uses loopback redirect http://127.0.0.1:53682/oauth2callback
 * Add that URI under Authorized redirect URIs in Google Cloud Console.
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { google } from "googleapis";
import { GOOGLE_SCOPES } from "../lib/google-auth.mjs";
import { REPO_ROOT, loadProjectEnv, env, readJsonIfExists } from "../lib/env.mjs";

loadProjectEnv();

const localPath = path.join(REPO_ROOT, "n8n/secrets/google.local.json");
const local = readJsonIfExists(localPath) || {};

const clientId =
  env("GOOGLE_OAUTH_CLIENT_ID") ||
  local.client_id ||
  local.web?.client_id ||
  "";
const clientSecret =
  env("GOOGLE_OAUTH_CLIENT_SECRET") ||
  local.client_secret ||
  local.web?.client_secret ||
  "";

if (!clientId || !clientSecret) {
  console.error("Set GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET in .env");
  process.exit(1);
}

const REDIRECT = "http://127.0.0.1:53682/oauth2callback";
const oauth2 = new google.auth.OAuth2(clientId, clientSecret, REDIRECT);
const url = oauth2.generateAuthUrl({
  access_type: "offline",
  prompt: "consent",
  scope: GOOGLE_SCOPES,
});

console.log("1) In Google Cloud → this OAuth client → Authorized redirect URIs, add:");
console.log(`   ${REDIRECT}`);
console.log("2) Open this URL, sign in as the Meet host Google account:\n");
console.log(url);
console.log("\nWaiting for redirect on", REDIRECT);

const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, REDIRECT);
    if (u.pathname !== "/oauth2callback") {
      res.writeHead(404);
      res.end("Not found");
      return;
    }
    const err = u.searchParams.get("error");
    if (err) {
      res.writeHead(400, { "Content-Type": "text/plain" });
      res.end(`OAuth error: ${err}`);
      console.error("OAuth error:", err);
      server.close();
      return;
    }
    const code = u.searchParams.get("code");
    if (!code) {
      res.writeHead(400);
      res.end("Missing code");
      return;
    }
    const { tokens } = await oauth2.getToken(code);
    const out = {
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: tokens.refresh_token || null,
    };
    fs.mkdirSync(path.dirname(localPath), { recursive: true });
    fs.writeFileSync(localPath, JSON.stringify(out, null, 2) + "\n", "utf8");

    res.writeHead(200, { "Content-Type": "text/plain" });
    if (tokens.refresh_token) {
      res.end("OK — google.local.json saved. You can close this tab.");
      console.log("\nSaved n8n/secrets/google.local.json (refresh_token present).");
    } else {
      res.end("No refresh_token returned. Close tab and see terminal.");
      console.warn(
        "\nNo refresh_token returned. Revoke app access at https://myaccount.google.com/permissions then retry.",
      );
    }
  } catch (e) {
    console.error(e);
    res.writeHead(500);
    res.end(String(e));
  } finally {
    server.close();
  }
});

server.listen(53682, "127.0.0.1");
