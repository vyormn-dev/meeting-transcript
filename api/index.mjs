import { waitUntil } from "@vercel/functions";
import { handleAiwpRequest } from "../grok/http-handler.mjs";

export const config = {
  maxDuration: 60,
};

export default async function handler(req, res) {
  await handleAiwpRequest(req, res, {
    waitUntil: (p) => {
      try {
        waitUntil(p);
      } catch {
        /* local / non-Vercel */
      }
    },
  });
}
