/**
 * SMS-hjälpare för klienten. normalizePhone och smsSegments SPEGLAR supabase/functions/sms/index.ts och ska hållas
 * byte-lika i logiken — annars visar förhandsvisningen ett annat pris än det som faktiskt debiteras.
 */
import type { Lang } from "@/lib/notiser-i18n";

export const SENDER_RE = /^[A-Za-z0-9]{3,11}$/;

// Svenskt mobilnummer → +467XXXXXXXX (eller null).
export function normalizePhone(v: unknown): string | null {
  let s = String(v ?? "").replace(/[\s\-().]/g, "");
  if (s.startsWith("00")) s = "+" + s.slice(2);
  if (s.startsWith("+")) s = s.slice(1);
  if (s.startsWith("46")) s = s.slice(2);
  else if (s.startsWith("0")) s = s.slice(1);
  return /^7\d{8}$/.test(s) ? "+46" + s : null;
}

const GSM_BASIC = "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞ\u001bÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà";
const GSM_EXT = "^{}\\[~]|€\f";

export function smsSegments(text: string): { segments: number; unicode: boolean } {
  let units = 0, unicode = false;
  for (const ch of text) {
    if (GSM_BASIC.includes(ch)) units += 1;
    else if (GSM_EXT.includes(ch)) units += 2;
    else { unicode = true; break; }
  }
  if (!unicode) return { segments: units === 0 ? 0 : units <= 160 ? 1 : Math.ceil(units / 153), unicode: false };
  const len = text.length;
  return { segments: len === 0 ? 0 : len <= 70 ? 1 : Math.ceil(len / 67), unicode: true };
}

export const UNSUB_LABEL: Record<Lang, string> = { sv: "Avsluta", en: "Stop", ar: "إلغاء", ur: "بند کریں", ps: "بندول", fa: "لغو", sq: "Ndalo", tr: "Çıkış" };
const TOKEN_PLACEHOLDER = "00000000-0000-0000-0000-000000000000";

export function siteOrigin(): string { return typeof window !== "undefined" ? window.location.origin : "https://app.bayt.se"; }

/** Texten som en mottagare faktiskt får: meddelandet + avsluta-länk sist. */
export function smsTextFor(msg: string, lang: Lang, token = TOKEN_PLACEHOLDER): string {
  return `${msg}\n${UNSUB_LABEL[lang] ?? UNSUB_LABEL.sv}: ${siteOrigin()}/notiser?avsluta=${token}`;
}

export const MAX_SEGMENTS = 6;

export const stripOrgNr = (name: string) => name.replace(/\s*\b\d{6}-\d{4}\b\s*/g, " ").replace(/\s{2,}/g, " ").trim();

export const kr = (ore: number) => `${(ore / 100).toLocaleString("sv-SE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} kr`;

export function isMissingSmsTable(e: unknown): boolean {
  const x = e as { code?: string; message?: string } | null;
  return !!x && (x.code === "42P01" || x.code === "PGRST205" || x.code === "PGRST202" || /sms_|does not exist|schema cache/i.test(x.message ?? ""));
}

export async function smsCall<T = Record<string, unknown>>(
  invoke: (body: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>,
  body: Record<string, unknown>,
): Promise<T & { error?: string; code?: string }> {
  const { data, error } = await invoke(body);
  if (error) {
    try {
      const j = await (error as { context?: Response }).context?.json();
      if (j?.error) return { error: String(j.error), code: j.code ? String(j.code) : undefined } as T & { error?: string; code?: string };
    } catch { /* fall through */ }
    return { error: "error" } as T & { error?: string };
  }
  return data as T & { error?: string; code?: string };
}
