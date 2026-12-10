/**
 * Deploy aiwp-apply-elementor.zip via WordPress admin upload
 * (custom plugins cannot be installed through wp/v2/plugins).
 *
 * Usage: node n8n/scripts/deploy-aiwp-apply-elementor.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "../..");
const secretsPath = path.join(root, "n8n/secrets/wordpress.local.json");
const pluginDir = path.join(root, "n8n/wordpress-plugin/aiwp-apply-elementor");
const zipPath = path.join(root, "n8n/wordpress-plugin/aiwp-apply-elementor.zip");

const wp = JSON.parse(fs.readFileSync(secretsPath, "utf8"));
const base = String(wp.wordpressBaseUrl || "").replace(/\/$/, "");
const user = String(wp.wordpressUsername || "");
const appPass = String(wp.wordpressAppPassword || "").replace(/\s+/g, "");

function zipPlugin() {
  if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);
  const ps = spawnSync(
    "powershell",
    [
      "-NoProfile",
      "-Command",
      // Zip the folder so WordPress extracts to aiwp-apply-elementor/
      `Compress-Archive -Path '${pluginDir}' -DestinationPath '${zipPath}' -Force`,
    ],
    { encoding: "utf8" },
  );
  if (ps.status !== 0) throw new Error(`Zip failed: ${ps.stderr || ps.stdout}`);
  return zipPath;
}

function cookieJar() {
  const jar = new Map();
  return {
    store(res) {
      const raw = res.headers.getSetCookie?.() || [];
      const fallback = res.headers.get("set-cookie");
      const list = raw.length ? raw : fallback ? [fallback] : [];
      for (const line of list) {
        const part = String(line).split(";")[0];
        const eq = part.indexOf("=");
        if (eq > 0) jar.set(part.slice(0, eq), part.slice(eq + 1));
      }
    },
    header() {
      return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
    },
  };
}

async function main() {
  const zipped = zipPlugin();
  console.log("zip", zipped, fs.statSync(zipped).size);

  // Prefer Application Password REST activate after upload. First try:
  // if plugin files already exist (manual), just activate.
  const auth =
    "Basic " + Buffer.from(`${user}:${appPass}`, "utf8").toString("base64");
  const restHeaders = {
    Authorization: auth,
    Accept: "application/json",
    "Content-Type": "application/json",
  };

  const pluginFile = "aiwp-apply-elementor/aiwp-apply-elementor.php";
  const existing = await fetch(
    `${base}/wp-json/wp/v2/plugins/${encodeURIComponent(pluginFile)}`,
    { headers: restHeaders },
  );
  if (existing.ok) {
    const body = await existing.json();
    if (body.status !== "active") {
      const act = await fetch(
        `${base}/wp-json/wp/v2/plugins/${encodeURIComponent(pluginFile)}`,
        {
          method: "POST",
          headers: restHeaders,
          body: JSON.stringify({ status: "active" }),
        },
      );
      console.log("activateExisting", act.status, (await act.text()).slice(0, 300));
    } else {
      console.log("alreadyActive");
    }
  } else {
    // Upload via plugin-install form using Application Passwords is not supported
    // for cookie login. Use media upload + Hostinger path OR cookie login with
    // application password as password (may fail — WP app passwords are for REST).
    //
    // Workaround: put plugin PHP into an existing writable location via the
    // Plugin File Editor REST isn't available. Instead use multipart to
    // /wp-admin/update.php with a logged-in session.
    //
    // Try XML-RPC / cookie login with the same admin username and app password
    // (WordPress accepts app passwords for wp-login in recent versions when
    // APPLICATION_PASSWORD is used as the password).
    const jar = cookieJar();
    const loginPage = await fetch(`${base}/wp-login.php`, {
      redirect: "manual",
    });
    jar.store(loginPage);

    const loginBody = new URLSearchParams({
      log: user,
      pwd: appPass,
      "wp-submit": "Log In",
      redirect_to: `${base}/wp-admin/plugin-install.php`,
      testcookie: "1",
    });
    const loginRes = await fetch(`${base}/wp-login.php`, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Cookie: jar.header() + "; wordpress_test_cookie=WP%20Cookie%20check",
      },
      body: loginBody.toString(),
      redirect: "manual",
    });
    jar.store(loginRes);
    console.log("login", loginRes.status, loginRes.headers.get("location"));

    const installPage = await fetch(`${base}/wp-admin/plugin-install.php?tab=upload`, {
      headers: { Cookie: jar.header() },
      redirect: "manual",
    });
    jar.store(installPage);
    const installHtml = await installPage.text();
    console.log("installPage", installPage.status, installHtml.includes("pluginzip"));

    if (installPage.status === 200 && installHtml.includes("pluginzip")) {
      const nonceMatch =
        installHtml.match(/name="_wpnonce"\s+value="([^"]+)"/) ||
        installHtml.match(/id="_wpnonce"\s+value="([^"]+)"/);
      const nonce = nonceMatch?.[1];
      if (!nonce) throw new Error("Could not find upload nonce");

      const zipBuf = fs.readFileSync(zipped);
      const boundary = "----AIWP" + Date.now();
      const parts = [];
      const pushField = (name, value) => {
        parts.push(
          `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
        );
      };
      pushField("_wpnonce", nonce);
      pushField("_wp_http_referer", "/wp-admin/plugin-install.php?tab=upload");
      parts.push(
        `--${boundary}\r\nContent-Disposition: form-data; name="pluginzip"; filename="aiwp-apply-elementor.zip"\r\nContent-Type: application/zip\r\n\r\n`,
      );
      const head = Buffer.from(parts.join(""), "utf8");
      const mid = zipBuf;
      const tail = Buffer.from(
        `\r\n--${boundary}\r\nContent-Disposition: form-data; name="install-plugin-submit"\r\n\r\nInstall Now\r\n--${boundary}--\r\n`,
        "utf8",
      );
      const body = Buffer.concat([head, mid, tail]);

      const uploadRes = await fetch(`${base}/wp-admin/update.php?action=upload-plugin`, {
        method: "POST",
        headers: {
          Cookie: jar.header(),
          "Content-Type": `multipart/form-data; boundary=${boundary}`,
          "Content-Length": String(body.length),
        },
        body,
        redirect: "manual",
      });
      const uploadText = await uploadRes.text();
      console.log(
        "upload",
        uploadRes.status,
        /Plugin installed successfully|already installed|Destination folder already exists/i.test(
          uploadText,
        ),
        uploadText.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 400),
      );

      // Activate via REST
      const act = await fetch(
        `${base}/wp-json/wp/v2/plugins/${encodeURIComponent(pluginFile)}`,
        {
          method: "POST",
          headers: restHeaders,
          body: JSON.stringify({ status: "active" }),
        },
      );
      console.log("activate", act.status, (await act.text()).slice(0, 500));
    } else {
      console.log(
        "Admin upload unavailable (cookie login failed). Place zip manually:",
        zipped,
      );
      console.log("installHtmlSnippet", installHtml.replace(/\s+/g, " ").slice(0, 300));
    }
  }

  const health = await fetch(`${base}/wp-json/aiwp/v1/health`, {
    headers: restHeaders,
  });
  console.log("health", health.status, (await health.text()).slice(0, 500));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
