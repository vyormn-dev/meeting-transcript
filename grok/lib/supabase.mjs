export function createSupabase(url, key) {
  const base = String(url || "").replace(/\/$/, "");
  if (!base) throw new Error("SUPABASE_URL missing");
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY missing");

  const headers = {
    apikey: key,
    Authorization: `Bearer ${key}`,
    "Content-Type": "application/json",
  };

  async function request(method, pathAndQuery, { body, prefer, extraHeaders } = {}) {
    const res = await fetch(`${base}/rest/v1/${pathAndQuery.replace(/^\//, "")}`, {
      method,
      headers: {
        ...headers,
        ...(prefer ? { Prefer: prefer } : {}),
        ...(extraHeaders || {}),
      },
      body: body == null ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = text;
    }
    if (!res.ok) {
      const msg = typeof json === "string" ? json : JSON.stringify(json);
      throw new Error(`Supabase ${method} ${pathAndQuery} → ${res.status}: ${msg}`);
    }
    return json;
  }

  return {
    base,
    async get(table, query) {
      return request("GET", `${table}?${query}`);
    },
    async upsert(table, row, onConflict) {
      const q = onConflict ? `?on_conflict=${encodeURIComponent(onConflict)}` : "";
      return request("POST", `${table}${q}`, {
        body: row,
        prefer: "resolution=merge-duplicates,return=representation",
      });
    },
    async insert(table, row) {
      return request("POST", table, {
        body: row,
        prefer: "return=representation",
      });
    },
  };
}
