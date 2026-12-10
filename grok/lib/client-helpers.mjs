export function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

export function parseAgencyDomains(raw) {
  return String(raw || "")
    .split(",")
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);
}

export function isAgencyEmail(email, agencyDomains) {
  const normalized = normalizeEmail(email);
  const domain = normalized.split("@")[1] || "";
  return agencyDomains.some((d) => domain === d || domain.endsWith(`.${d}`));
}

/**
 * Resolve client email from Google Calendar attendees.
 * Prefers external (non-agency) attendees; flags ambiguity when multiple.
 */
export function resolveClientEmail(attendees, agencyDomainsRaw) {
  const agencyDomains = parseAgencyDomains(agencyDomainsRaw);
  const list = Array.isArray(attendees) ? attendees : [];

  const external = list
    .map((a) => ({
      email: normalizeEmail(a.email || a.emailAddress),
      displayName: a.displayName || a.display_name || null,
      organizer: Boolean(a.organizer),
      self: Boolean(a.self),
      responseStatus: a.responseStatus || a.response_status || null,
    }))
    .filter((a) => a.email && !a.self && !isAgencyEmail(a.email, agencyDomains));

  if (external.length === 0) {
    return {
      clientEmail: null,
      ambiguity: true,
      ambiguityNote: "No external (non-agency) attendees found on the calendar event.",
      candidates: [],
    };
  }

  if (external.length === 1) {
    return {
      clientEmail: external[0].email,
      displayName: external[0].displayName,
      ambiguity: false,
      ambiguityNote: null,
      candidates: external.map((e) => e.email),
    };
  }

  const nonOrganizer = external.filter((e) => !e.organizer);
  const chosen = (nonOrganizer[0] || external[0]).email;

  return {
    clientEmail: chosen,
    displayName: (nonOrganizer[0] || external[0]).displayName,
    ambiguity: true,
    ambiguityNote: `Multiple external attendees; selected ${chosen}. Candidates: ${external
      .map((e) => e.email)
      .join(", ")}`,
    candidates: external.map((e) => e.email),
  };
}

export function meetingFileName(endedAt) {
  const d = endedAt ? new Date(endedAt) : new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `Meeting_${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}_${pad(
    d.getUTCHours(),
  )}${pad(d.getUTCMinutes())}`;
}

export function extractMeetCode(event) {
  const fromConference = event?.conferenceData?.conferenceId;
  if (fromConference) return String(fromConference).toLowerCase();

  const entryPoints = event?.conferenceData?.entryPoints || [];
  for (const ep of entryPoints) {
    const uri = ep.uri || "";
    const match = uri.match(/meet\.google\.com\/([a-z0-9-]+)/i);
    if (match) return match[1].toLowerCase();
  }

  const hangout = event?.hangoutLink || "";
  const hangoutMatch = hangout.match(/meet\.google\.com\/([a-z0-9-]+)/i);
  if (hangoutMatch) return hangoutMatch[1].toLowerCase();

  return null;
}

export const CLIENT_SUBFOLDERS = [
  { key: "transcripts_folder_id", name: "01_Meeting_Transcripts" },
  { key: "brand_folder_id", name: "02_Brand_Guidelines" },
  { key: "logos_folder_id", name: "03_Logos_And_Visual_Assets" },
  { key: "testimonials_folder_id", name: "04_Testimonials" },
  { key: "images_folder_id", name: "05_Images_And_Videos" },
  { key: "content_folder_id", name: "06_Website_Content" },
  { key: "requirements_folder_id", name: "07_Requirements_And_Approvals" },
  { key: "generations_folder_id", name: "08_Website_Generations" },
  { key: "revisions_folder_id", name: "09_Revisions_And_History" },
];

export const PROVIDER_LABELS = {
  anthropic: "Claude",
  openai: "ChatGPT",
  gemini: "Gemini",
};

export function normalizeProvider(value) {
  const raw = String(value || "")
    .trim()
    .toLowerCase();
  if (!raw) return null;
  if (raw === "anthropic" || raw === "claude") return "anthropic";
  if (raw === "openai" || raw === "gpt" || raw === "chatgpt") return "openai";
  if (raw === "gemini" || raw === "google" || raw === "google_gemini") return "gemini";
  return raw;
}
