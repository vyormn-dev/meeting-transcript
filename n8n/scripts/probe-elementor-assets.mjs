import fs from "node:fs";

const wp = JSON.parse(
  fs.readFileSync(
    "D:/Projects/meeting transcript/n8n/secrets/wordpress.local.json",
    "utf8",
  ),
);
const base = String(wp.wordpressBaseUrl || "").replace(/\/$/, "");
const auth =
  "Basic " +
  Buffer.from(
    `${wp.wordpressUsername}:${String(wp.wordpressAppPassword).replace(/\s+/g, "")}`,
    "utf8",
  ).toString("base64");

const checks = {};
for (const path of [
  "/wp-content/plugins/elementor/assets/css/frontend.min.css",
  "/wp-content/plugins/elementor/elementor.php",
  "/wp-admin/admin.php?page=elementor",
  "/wp-json/elementor/v1",
  "/wp-json/elementor/v1/globals",
]) {
  try {
    const res = await fetch(base + path, {
      method: "GET",
      headers: { Authorization: auth, Accept: "*/*" },
      redirect: "manual",
    });
    checks[path] = { status: res.status, location: res.headers.get("location") };
  } catch (e) {
    checks[path] = { error: String(e?.message || e) };
  }
}

const me = await (
  await fetch(base + "/wp-json/wp/v2/users/me?context=edit", {
    headers: { Authorization: auth, Accept: "application/json" },
  })
).json();

console.log(
  JSON.stringify(
    {
      checks,
      me: me?.id
        ? {
            id: me.id,
            name: me.name,
            roles: me.roles,
            capabilities: me.capabilities
              ? Object.keys(me.capabilities).filter((k) => me.capabilities[k]).slice(0, 40)
              : null,
          }
        : me,
    },
    null,
    2,
  ),
);
