async function callAnthropic(apiKey, model, system, user, maxTokens = 4096) {
  // Sonnet 5.5+: adaptive thinking defaults to effort=high and counts toward
  // max_tokens. Without lowering effort / skipping up-front thinking, HTML
  // generation often returns empty text (blank Design Review preview).
  const resp = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model,
      max_tokens: maxTokens,
      // Sonnet 5.5+ rejects temperature / top_p / top_k.
      thinking: { type: "between_tools" },
      output_config: { effort: "medium" },
      system,
      messages: [{ role: "user", content: user }],
    }),
  });
  const json = await resp.json();
  if (!resp.ok) {
    throw new Error(`Anthropic ${resp.status}: ${JSON.stringify(json)}`);
  }
  return (json.content || [])
    .filter((c) => c.type === "text")
    .map((c) => c.text)
    .join("\n");
}

async function callOpenAI(apiKey, model, system, user, temperature = 0.2) {
  const resp = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    }),
  });
  const json = await resp.json();
  if (!resp.ok) {
    throw new Error(`OpenAI ${resp.status}: ${JSON.stringify(json)}`);
  }
  return json.choices?.[0]?.message?.content || "";
}

async function callGemini(apiKey, model, system, user, temperature = 0.2) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const resp = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: `${system}\n\n${user}` }] }],
      generationConfig: {
        temperature,
        maxOutputTokens: 16000,
      },
    }),
  });
  const json = await resp.json();
  if (!resp.ok) {
    throw new Error(`Gemini ${resp.status}: ${JSON.stringify(json)}`);
  }
  return (json.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("\n");
}

export async function callProvider(cfg, provider, system, user, { maxTokens, temperature } = {}) {
  if (provider === "openai") {
    const apiKey = String(cfg.openaiApiKey || "").trim();
    const model = String(cfg.openaiModel || "gpt-4.1").trim();
    if (!apiKey) return { text: "", model, liveAi: false, missing: "OPENAI_API_KEY" };
    return {
      text: await callOpenAI(apiKey, model, system, user, temperature),
      model,
      liveAi: true,
    };
  }
  if (provider === "gemini") {
    const apiKey = String(cfg.geminiApiKey || "").trim();
    const model = String(cfg.geminiModel || "gemini-2.0-flash").trim();
    if (!apiKey) return { text: "", model, liveAi: false, missing: "GEMINI_API_KEY" };
    return {
      text: await callGemini(apiKey, model, system, user, temperature),
      model,
      liveAi: true,
    };
  }
  const apiKey = String(cfg.anthropicApiKey || "").trim();
  const model = String(cfg.anthropicModel || "claude-sonnet-5-5").trim();
  if (!apiKey) return { text: "", model, liveAi: false, missing: "ANTHROPIC_API_KEY" };
  return {
    text: await callAnthropic(apiKey, model, system, user, maxTokens || 4096),
    model,
    liveAi: true,
  };
}

export function extractJson(text) {
  const raw = String(text || "").trim();
  const fence = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = fence ? fence[1].trim() : raw;
  const match = body.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    return JSON.parse(match[0]);
  } catch {
    return null;
  }
}

export function classifyRevision(feedback, hasPreviousHtml, opts = {}) {
  if (!hasPreviousHtml) return "full";
  const fb = String(feedback || "").trim();
  const revisionSource = opts.revisionSource;
  const transcriptText = opts.transcriptText;
  if (!fb && revisionSource === "followup_transcript" && transcriptText) return "surgical";
  if (!fb) return "surgical";
  const fullRedo =
    /\b((re)?do\s+(the\s+)?(entire|whole|full)\b|start\s+over|from\s+scratch|completely\s+(re)?design|redesign\s+(everything|the\s+whole|the\s+entire)|rebuild\s+(the\s+)?(entire|whole|site|website)|new\s+(website|design)\s+from\s+scratch|change\s+everything)\b/i.test(
      fb,
    );
  return fullRedo ? "full" : "surgical";
}
