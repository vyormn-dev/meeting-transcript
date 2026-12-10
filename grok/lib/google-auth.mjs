import fs from "node:fs";
import path from "node:path";
import { google } from "googleapis";
import { REPO_ROOT, env, readJsonIfExists } from "./env.mjs";

export const GOOGLE_SCOPES = [
  "https://www.googleapis.com/auth/calendar.readonly",
  "https://www.googleapis.com/auth/meetings.space.readonly",
  "https://www.googleapis.com/auth/drive",
  "https://www.googleapis.com/auth/documents.readonly",
];

/**
 * Resolve Google credentials for scripts (replaces n8n OAuth credential vault).
 *
 * Precedence:
 * 1. GOOGLE_APPLICATION_CREDENTIALS / GOOGLE_SERVICE_ACCOUNT_JSON (service account path or JSON)
 * 2. n8n/secrets/google.local.json
 * 3. GOOGLE_OAUTH_CLIENT_ID + GOOGLE_OAUTH_CLIENT_SECRET + GOOGLE_REFRESH_TOKEN
 */
export async function getGoogleAuth({ subject } = {}) {
  const localPath = path.join(REPO_ROOT, "n8n/secrets/google.local.json");
  const local = readJsonIfExists(localPath);

  const saPath =
    env("GOOGLE_APPLICATION_CREDENTIALS") ||
    env("GOOGLE_SERVICE_ACCOUNT_JSON") ||
    (local?.type === "service_account" ? localPath : "");

  if (saPath) {
    let credentials;
    if (saPath.trim().startsWith("{")) {
      credentials = JSON.parse(saPath);
    } else if (fs.existsSync(saPath)) {
      credentials = JSON.parse(fs.readFileSync(saPath, "utf8"));
    } else if (local?.type === "service_account") {
      credentials = local;
    }
    if (credentials?.client_email) {
      const auth = new google.auth.JWT({
        email: credentials.client_email,
        key: credentials.private_key,
        scopes: GOOGLE_SCOPES,
        subject: subject || env("GOOGLE_WORKSPACE_IMPERSONATE") || undefined,
      });
      await auth.authorize();
      return auth;
    }
  }

  const clientId =
    env("GOOGLE_OAUTH_CLIENT_ID") ||
    local?.client_id ||
    local?.web?.client_id ||
    local?.installed?.client_id ||
    "";
  const clientSecret =
    env("GOOGLE_OAUTH_CLIENT_SECRET") ||
    local?.client_secret ||
    local?.web?.client_secret ||
    local?.installed?.client_secret ||
    "";
  const refreshToken = env("GOOGLE_REFRESH_TOKEN") || local?.refresh_token || "";

  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error(
      [
        "Google auth not configured.",
        "Create n8n/secrets/google.local.json from google.local.json.example",
        "with OAuth client_id, client_secret, refresh_token",
        "(or a service account JSON + optional GOOGLE_WORKSPACE_IMPERSONATE).",
      ].join(" "),
    );
  }

  const oauth2 = new google.auth.OAuth2(clientId, clientSecret);
  oauth2.setCredentials({ refresh_token: refreshToken });
  await oauth2.getAccessToken();
  return oauth2;
}

export function googleClients(auth) {
  return {
    calendar: google.calendar({ version: "v3", auth }),
    drive: google.drive({ version: "v3", auth }),
    // Meet REST is not in googleapis meet v2 fully for all methods — use fetch with token
    auth,
  };
}

export async function getAccessToken(auth) {
  const token = await auth.getAccessToken();
  const accessToken = typeof token === "string" ? token : token?.token;
  if (!accessToken) throw new Error("Failed to obtain Google access token");
  return accessToken;
}
