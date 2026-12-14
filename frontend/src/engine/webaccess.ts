// Webtoegang vanuit een browser: optionele toegangscode (zie engine-patch 08).
// De engine zet na een goede code een HttpOnly-cookie; daarna werkt alles gewoon.

import { isTauri } from "./client";

import { T } from "../i18n";
/** Moet deze browser eerst een code invoeren? (Nooit in de desktop-app.) */
export async function needsWebCode(baseUrl: string): Promise<boolean> {
  if (isTauri()) return false;
  try {
    const r = await fetch(`${baseUrl}/api/boltstation/web-auth`, { cache: "no-store", credentials: "same-origin" });
    return r.status === 401;
  } catch {
    return false;
  }
}

/** Code versturen. Geeft null bij succes, anders een melding. */
export async function webLogin(baseUrl: string, code: string): Promise<string | null> {
  try {
    const r = await fetch(`${baseUrl}/api/boltstation/web-login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ code }),
    });
    if (r.ok) return null;
    if (r.status === 429) return T("Te veel pogingen. Wacht een halve minuut.");
    return T("Onjuiste code.");
  } catch (e) {
    return `Engine niet bereikbaar: ${e}`;
  }
}
