// sms — SMS-utskick till boende via 46elks. Ersätter webpush. Se CLAUDE.md, avsnittet "SMS-utskick".
//
// Publika actions (anon-nyckeln räcker): config, register, verify, status, unsubscribe.
// Inloggade actions (admin, medarbetare, styrelse kopplad till föreningen — kontrolleras HÄR eftersom verify_jwt
// släpper in den publika nyckeln): send, drain, add_manual, stop_subscriber.
// Secrets: ELKS_API_USER, ELKS_API_PASSWORD. Valfria: SITE_URL (standard https://app.bayt.se), ELKS_DRYRUN=yes (46elks
// tar emot men skickar inget — för test).

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { headers: { ...corsHeaders, "Content-Type": "application/json" }, status });
}
type Db = ReturnType<typeof createClient>;

const LANGS = ["sv", "en", "ar", "ur", "ps", "fa", "sq", "tr"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SENDER_RE = /^[A-Za-z0-9]{3,11}$/;
const SITE = (Deno.env.get("SITE_URL") || "https://app.bayt.se").replace(/\/+$/, "");
const MAX_BODY = 600;
const MAX_SEGMENTS = 6;          // per SMS och mottagare
const MAX_RECIPIENTS = 3000;
const RATE_PER_MIN = 80;         // 46elks tillåter 100/min för hela kontot; resten sparas åt verifieringskoder
const CODE_MINUTES = 15;
const CODE_MAX_ATTEMPTS = 3;

// Speglar normalizeTrappa i src/lib/apartment-tokens.ts: bara siffror.
function normalizeTrappa(v: unknown): string {
  return String(v ?? "").replace(/\D+/g, "").slice(0, 6);
}

// Svenskt mobilnummer → +467XXXXXXXX. Speglar normalizePhone i src/lib/sms.ts.
function normalizePhone(v: unknown): string | null {
  let s = String(v ?? "").replace(/[\s\-().]/g, "");
  if (s.startsWith("00")) s = "+" + s.slice(2);
  if (s.startsWith("+")) s = s.slice(1);
  if (s.startsWith("46")) s = s.slice(2);
  else if (s.startsWith("0")) s = s.slice(1);
  return /^7\d{8}$/.test(s) ? "+46" + s : null;
}

// ---- Segmenträkning. Speglar src/lib/sms.ts (håll byte-lika) ----
const GSM_BASIC = "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞ\u001bÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà";
const GSM_EXT = "^{}\\[~]|€\f";
function smsSegments(text: string): { segments: number; unicode: boolean } {
  let units = 0, unicode = false;
  for (const ch of text) {
    if (GSM_BASIC.includes(ch)) units += 1;
    else if (GSM_EXT.includes(ch)) units += 2;
    else { unicode = true; break; }
  }
  if (!unicode) return { segments: units === 0 ? 0 : units <= 160 ? 1 : Math.ceil(units / 153), unicode: false };
  const len = text.length; // UTF-16-enheter, som nätet räknar
  return { segments: len === 0 ? 0 : len <= 70 ? 1 : Math.ceil(len / 67), unicode: true };
}

const UNSUB_LABEL: Record<string, string> = {
  sv: "Avsluta", en: "Stop", ar: "إلغاء", ur: "بند کریں", ps: "بندول", fa: "لغو", sq: "Ndalo", tr: "Çıkış",
};
const unsubLink = (token: string) => `${SITE}/notiser?avsluta=${token}`;
function withUnsub(msg: string, lang: string, token: string): string {
  return `${msg}\n${UNSUB_LABEL[lang] ?? UNSUB_LABEL.sv}: ${unsubLink(token)}`;
}

const CODE_TEXT: Record<string, (name: string, code: string) => string> = {
  sv: (n, c) => `Din kod för SMS från ${n}: ${c}. Gäller i 15 minuter.`,
  en: (n, c) => `Your code for SMS from ${n}: ${c}. Valid for 15 minutes.`,
  ar: (n, c) => `رمزك للرسائل من ${n}: ${c}. صالح لمدة 15 دقيقة.`,
  ur: (n, c) => `${n} کے SMS کے لیے آپ کا کوڈ: ${c}۔ 15 منٹ تک درست۔`,
  ps: (n, c) => `د ${n} SMS لپاره ستاسو کوډ: ${c}. ۱۵ دقیقې اعتبار لري.`,
  fa: (n, c) => `کد شما برای پیامک از ${n}: ${c}. ۱۵ دقیقه معتبر است.`,
  sq: (n, c) => `Kodi juaj për SMS nga ${n}: ${c}. Vlen 15 minuta.`,
  tr: (n, c) => `${n} SMS kodunuz: ${c}. 15 dakika geçerlidir.`,
};

// deno-lint-ignore no-control-regex
const clean = (s: unknown, max: number) => String(s ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/\r\n/g, "\n").trim().slice(0, max);
const stripOrgNr = (name: string) => name.replace(/\s*\b\d{6}-\d{4}\b\s*/g, " ").replace(/\s{2,}/g, " ").trim();

// Rate limit per IP — best effort i minnet (en isolate i taget). Per-nummer- och per-förening-gränserna ligger i databasen.
const hits = new Map<string, number[]>();
function limited(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  const arr = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  arr.push(now);
  hits.set(key, arr);
  if (hits.size > 5000) hits.clear();
  return arr.length > max;
}

async function sha256Hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

type ElksResult = { ok: true; cost_ore: number } | { ok: false; status: number; error: string };
async function elks(to: string, from: string, message: string): Promise<ElksResult> {
  const user = Deno.env.get("ELKS_API_USER");
  const pass = Deno.env.get("ELKS_API_PASSWORD");
  if (!user || !pass) return { ok: false, status: 500, error: "ELKS_API_USER/ELKS_API_PASSWORD är inte satta." };
  const form = new URLSearchParams({ from, to, message });
  if (Deno.env.get("ELKS_DRYRUN") === "yes") form.set("dryrun", "yes");
  try {
    const res = await fetch("https://api.46elks.com/a1/sms", {
      method: "POST",
      headers: { Authorization: "Basic " + btoa(`${user}:${pass}`), "Content-Type": "application/x-www-form-urlencoded" },
      body: form,
    });
    const text = await res.text();
    if (!res.ok) return { ok: false, status: res.status, error: text.slice(0, 300) };
    let raw = 0;
    try { const j = JSON.parse(text); raw = Number(j.cost ?? j.estimated_cost ?? 0) || 0; } catch { /* svar utan JSON */ }
    // 46elks anger kostnad i 1/10000 av kontots valuta → öre = /100.
    return { ok: true, cost_ore: Math.round(raw / 100) };
  } catch (e) {
    return { ok: false, status: 0, error: (e as Error).message };
  }
}

type Settings = { enabled: boolean; price_per_segment_ore: number; monthly_fee_ore: number; sender_name: string | null };
async function getSettings(db: Db, propertyId: string): Promise<Settings | null> {
  const r = await db.from("sms_settings").select("enabled, price_per_segment_ore, monthly_fee_ore, sender_name").eq("property_id", propertyId).maybeSingle();
  return (r.data as Settings | null) ?? null;
}

type Staff = { userId: string; role: string; name: string | null };
async function staffFor(req: Request, db: Db, propertyId: string): Promise<Staff | Response> {
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: userData } = await db.auth.getUser(jwt);
  const userId = userData?.user?.id;
  if (!userId) return json({ error: "Du måste vara inloggad." }, 401);
  const me = await db.from("profiles").select("role, full_name").eq("id", userId).maybeSingle();
  const row = me.data as { role?: string; full_name?: string | null } | null;
  const role = row?.role ?? "";
  if (role !== "admin" && role !== "medarbetare" && role !== "styrelse") return json({ error: "Du har inte behörighet." }, 403);
  if (role === "styrelse") {
    const link = await db.from("styrelse_properties").select("property_id").eq("profile_id", userId).eq("property_id", propertyId);
    if (!link.data || link.data.length === 0) return json({ error: "Du har inte behörighet för den här föreningen." }, 403);
  }
  return { userId, role, name: row?.full_name ?? null };
}

// ---- Kön: skickar högst RATE_PER_MIN SMS per minut över hela kontot, oavsett vem som anropar ----
async function drain(db: Db, messageId: string): Promise<{ queued: number; wait: number }> {
  const m = await db.from("sms_messages").select("id, property_id").eq("id", messageId).maybeSingle();
  const msg = m.data as { id: string; property_id: string } | null;
  if (!msg) throw new Error("Utskicket hittades inte.");
  const st = await getSettings(db, msg.property_id);
  const sender = st?.sender_name ?? "";
  if (!SENDER_RE.test(sender)) throw new Error("Avsändarnamn saknas eller är ogiltigt (3–11 tecken, bara bokstäver och siffror).");

  const now = Date.now();
  const cutoff = new Date(now - 60_000).toISOString();
  const stale = new Date(now - 5 * 60_000).toISOString();
  const recentSent = await db.from("sms_outbox").select("id", { count: "exact", head: true }).gt("sent_at", cutoff);
  const recentClaimed = await db.from("sms_outbox").select("id", { count: "exact", head: true }).eq("status", "sending").gt("claimed_at", cutoff);
  const allowed = Math.max(0, RATE_PER_MIN - (recentSent.count ?? 0) - (recentClaimed.count ?? 0));
  let waited = 0;

  if (allowed > 0) {
    const pick = await db.from("sms_outbox").select("id").eq("message_id", messageId)
      .or(`status.eq.queued,and(status.eq.sending,claimed_at.lt.${stale})`).order("created_at").limit(allowed);
    const ids = ((pick.data ?? []) as Array<{ id: string }>).map((r) => r.id);
    if (ids.length) {
      // Samma filter i UPDATE gör att två samtidiga anrop aldrig får samma rader.
      const claimed = await db.from("sms_outbox").update({ status: "sending", claimed_at: new Date().toISOString() }).in("id", ids)
        .or(`status.eq.queued,and(status.eq.sending,claimed_at.lt.${stale})`).select("id, phone, text, attempts");
      const rows = (claimed.data ?? []) as Array<{ id: string; phone: string; text: string; attempts: number }>;
      for (let i = 0; i < rows.length; i += 10) {
        await Promise.all(rows.slice(i, i + 10).map(async (r) => {
          const res = await elks(r.phone, sender, r.text);
          if (res.ok) {
            await db.from("sms_outbox").update({ status: "sent", sent_at: new Date().toISOString(), cost_ore: res.cost_ore, error: null, attempts: r.attempts + 1 }).eq("id", r.id);
          } else {
            const transient = res.status === 0 || res.status === 429 || res.status >= 500;
            const giveUp = !transient || r.attempts + 1 >= 3;
            await db.from("sms_outbox").update({ status: giveUp ? "failed" : "queued", error: `46elks ${res.status}: ${res.error}`.slice(0, 400), attempts: r.attempts + 1 }).eq("id", r.id);
          }
        }));
      }
    }
  } else waited = 15;

  await db.rpc("sms_finalize", { p_message: messageId });
  const left = await db.from("sms_outbox").select("id", { count: "exact", head: true }).eq("message_id", messageId).in("status", ["queued", "sending"]);
  return { queued: left.count ?? 0, wait: waited };
}

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void } | undefined;
async function drainInBackground(db: Db, messageId: string) {
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 30_000));
    try { const r = await drain(db, messageId); if (r.queued === 0) return; } catch { return; }
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const serviceRoleKey = Deno.env.get("SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    if (!serviceRoleKey) return json({ error: "Serverkonfiguration saknas: SERVICE_ROLE_KEY är inte satt." }, 500);
    const db = createClient(Deno.env.get("SUPABASE_URL") ?? "", serviceRoleKey);

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") return json({ error: "Ogiltig förfrågan." }, 400);
    const action = String(body.action ?? "");
    const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "okand";

    // ---- Publik: förening + om SMS är påslaget ----
    if (action === "config") {
      if (limited(`cfg:${ip}`, 60, 60_000)) return json({ error: "För många förfrågningar." }, 429);
      const pid = String(body.property_id ?? "");
      if (!UUID.test(pid)) return json({ error: "Välj förening." }, 400);
      const prop = await db.from("properties").select("id, name").eq("id", pid).maybeSingle();
      if (!prop.data) return json({ error: "Föreningen hittades inte." }, 404);
      const st = await getSettings(db, pid);
      return json({ success: true, name: stripOrgNr(String((prop.data as { name: string }).name)), enabled: !!st?.enabled && SENDER_RE.test(st?.sender_name ?? "") });
    }

    // ---- Publik: anmäl nummer, skicka verifieringskod ----
    if (action === "register") {
      if (body.website) return json({ success: true }, 200); // honeypot
      if (limited(`reg:${ip}`, 8, 10 * 60_000)) return json({ error: "För många försök. Vänta en stund.", code: "rate" }, 429);
      const pid = String(body.property_id ?? "");
      if (!UUID.test(pid)) return json({ error: "Välj förening.", code: "property" }, 400);
      if (body.consent !== true) return json({ error: "Du måste godkänna villkoren.", code: "consent" }, 400);
      const phone = normalizePhone(body.phone);
      if (!phone) return json({ error: "Ogiltigt mobilnummer.", code: "phone" }, 400);
      const lang = LANGS.includes(String(body.lang)) ? String(body.lang) : "sv";
      const trappa = normalizeTrappa(body.trappa) || null;

      const prop = await db.from("properties").select("id, name").eq("id", pid).maybeSingle();
      if (!prop.data) return json({ error: "Föreningen hittades inte.", code: "property" }, 404);
      const st = await getSettings(db, pid);
      if (!st?.enabled || !SENDER_RE.test(st.sender_name ?? "")) return json({ error: "SMS är inte aktiverat för den här föreningen.", code: "disabled" }, 403);

      const since = new Date(Date.now() - 24 * 3600_000).toISOString();
      const day = await db.from("sms_usage").select("id", { count: "exact", head: true }).eq("property_id", pid).eq("kind", "verifiering").gt("created_at", since);
      if ((day.count ?? 0) >= 300) return json({ error: "För många anmälningar just nu. Försök igen senare.", code: "rate" }, 429);

      const found = await db.from("sms_subscribers").select("id, status, verify_sent_at, verify_window_start, verify_sent_count").eq("property_id", pid).eq("phone", phone).maybeSingle();
      let sub = found.data as { id: string; status: string; verify_sent_at: string | null; verify_window_start: string | null; verify_sent_count: number } | null;
      if (sub?.status === "active") return json({ success: true, already: true });

      const now = Date.now();
      if (sub?.verify_sent_at && now - new Date(sub.verify_sent_at).getTime() < 60_000) return json({ error: "Vänta en minut innan du ber om en ny kod.", code: "wait" }, 429);
      const windowStart = sub?.verify_window_start ? new Date(sub.verify_window_start).getTime() : 0;
      const inWindow = now - windowStart < 3600_000;
      const sentInWindow = inWindow ? (sub?.verify_sent_count ?? 0) : 0;
      if (sentInWindow >= 3) return json({ error: "För många koder har skickats till det här numret. Försök igen om en timme.", code: "rate" }, 429);

      if (!sub) {
        const ins = await db.from("sms_subscribers").insert({ property_id: pid, phone, trappa, lang, status: "pending", source: "app" }).select("id").maybeSingle();
        if (ins.error || !ins.data) return json({ error: "Det gick inte att spara anmälan. Har SQL-filen sms.sql körts?" }, 500);
        sub = { id: (ins.data as { id: string }).id, status: "pending", verify_sent_at: null, verify_window_start: null, verify_sent_count: 0 };
      }
      const digits = crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000;
      const code = String(digits).padStart(6, "0");
      const hash = await sha256Hex(`${code}:${sub.id}:${serviceRoleKey}`);
      const text = (CODE_TEXT[lang] ?? CODE_TEXT.sv)(stripOrgNr(String((prop.data as { name: string }).name)).slice(0, 40), code);
      const seg = smsSegments(text).segments;

      const sent = await elks(phone, st.sender_name as string, text);
      if (!sent.ok) return json({ error: "Det gick inte att skicka SMS just nu. Försök igen senare.", code: "send" }, 502);

      await db.from("sms_subscribers").update({
        status: "pending", trappa, lang, verify_code_hash: hash, verify_expires_at: new Date(now + CODE_MINUTES * 60_000).toISOString(),
        verify_attempts: 0, verify_sent_at: new Date(now).toISOString(),
        verify_window_start: inWindow ? sub.verify_window_start : new Date(now).toISOString(), verify_sent_count: sentInWindow + 1, stopped_at: null,
      }).eq("id", sub.id);
      await db.from("sms_usage").insert({ property_id: pid, kind: "verifiering", sms_count: 1, segments: seg, cost_ore: sent.cost_ore, price_ore: seg * (st.price_per_segment_ore ?? 0) });
      return json({ success: true });
    }

    // ---- Publik: bekräfta koden ----
    if (action === "verify") {
      if (limited(`ver:${ip}`, 20, 10 * 60_000)) return json({ error: "För många försök. Vänta en stund.", code: "rate" }, 429);
      const pid = String(body.property_id ?? "");
      const phone = normalizePhone(body.phone);
      const code = String(body.code ?? "").replace(/\D/g, "");
      if (!UUID.test(pid) || !phone || code.length !== 6) return json({ error: "Ogiltig kod.", code: "wrong" }, 400);
      const r = await db.from("sms_subscribers").select("id, status, verify_code_hash, verify_expires_at, verify_attempts, unsub_token, lang").eq("property_id", pid).eq("phone", phone).maybeSingle();
      const sub = r.data as { id: string; status: string; verify_code_hash: string | null; verify_expires_at: string | null; verify_attempts: number; unsub_token: string; lang: string } | null;
      if (!sub || sub.status !== "pending" || !sub.verify_code_hash) return json({ error: "Koden stämmer inte.", code: "wrong" }, 400);
      if (!sub.verify_expires_at || new Date(sub.verify_expires_at).getTime() < Date.now()) return json({ error: "Koden har gått ut. Be om en ny.", code: "expired" }, 400);
      if (sub.verify_attempts >= CODE_MAX_ATTEMPTS) return json({ error: "För många felaktiga försök. Be om en ny kod.", code: "attempts" }, 429);
      await db.from("sms_subscribers").update({ verify_attempts: sub.verify_attempts + 1 }).eq("id", sub.id);
      const hash = await sha256Hex(`${code}:${sub.id}:${serviceRoleKey}`);
      if (!safeEqual(hash, sub.verify_code_hash)) return json({ error: "Koden stämmer inte.", code: "wrong", attempts_left: Math.max(0, CODE_MAX_ATTEMPTS - sub.verify_attempts - 1) }, 400);
      const up = await db.from("sms_subscribers").update({ status: "active", verified_at: new Date().toISOString(), verify_code_hash: null, verify_expires_at: null, verify_attempts: 0, stopped_at: null }).eq("id", sub.id).select("id");
      if (up.error || !up.data?.length) return json({ error: "Något gick fel. Försök igen." }, 500);
      return json({ success: true, token: sub.unsub_token });
    }

    // ---- Publik: status för en avsluta-länk / sparad registrering ----
    if (action === "status") {
      if (limited(`st:${ip}`, 30, 60_000)) return json({ error: "För många förfrågningar." }, 429);
      const token = String(body.token ?? "");
      if (!UUID.test(token)) return json({ error: "Länken är ogiltig.", code: "token" }, 404);
      const r = await db.from("sms_subscribers").select("status, lang, property_id").eq("unsub_token", token).maybeSingle();
      const s = r.data as { status: string; lang: string; property_id: string } | null;
      if (!s) return json({ error: "Länken är ogiltig.", code: "token" }, 404);
      const prop = await db.from("properties").select("name").eq("id", s.property_id).maybeSingle();
      return json({ success: true, status: s.status, lang: s.lang, property_id: s.property_id, name: stripOrgNr(String((prop.data as { name?: string } | null)?.name ?? "")) });
    }

    // ---- Publik: avsluta (token är hemligheten) ----
    if (action === "unsubscribe") {
      if (limited(`un:${ip}`, 20, 60_000)) return json({ error: "För många förfrågningar." }, 429);
      const token = String(body.token ?? "");
      if (!UUID.test(token)) return json({ error: "Länken är ogiltig.", code: "token" }, 404);
      const up = await db.from("sms_subscribers").update({ status: "stopped", stopped_at: new Date().toISOString(), verify_code_hash: null }).eq("unsub_token", token).select("id");
      if (up.error || !up.data?.length) return json({ error: "Länken är ogiltig.", code: "token" }, 404);
      return json({ success: true });
    }

    // ---- Inloggad: skicka utskick ----
    if (action === "send") {
      const pid = String(body.property_id ?? "");
      if (!UUID.test(pid)) return json({ error: "Välj förening." }, 400);
      const who = await staffFor(req, db, pid);
      if (who instanceof Response) return who;
      const st = await getSettings(db, pid);
      if (!st?.enabled) return json({ error: "SMS är inte aktiverat för den här föreningen. Kontakta BAYT." }, 403);
      if (!SENDER_RE.test(st.sender_name ?? "")) return json({ error: "Avsändarnamn saknas för föreningen. Kontakta BAYT." }, 400);
      const text = clean(body.body, MAX_BODY);
      if (text.length < 2) return json({ error: "Skriv ett meddelande." }, 400);
      const trappa = normalizeTrappa(body.trappa) || null;
      const translations: Record<string, string> = {};
      for (const [l, v] of Object.entries((body.translations ?? {}) as Record<string, unknown>)) {
        if (!LANGS.includes(l) || l === "sv") continue;
        const t = clean(v, MAX_BODY);
        if (t) translations[l] = t;
      }

      let sq = db.from("sms_subscribers").select("id, phone, lang, unsub_token").eq("property_id", pid).eq("status", "active");
      if (trappa) sq = sq.eq("trappa", trappa);
      const subsRes = await sq.limit(MAX_RECIPIENTS + 1);
      const subs = (subsRes.data ?? []) as Array<{ id: string; phone: string; lang: string; unsub_token: string }>;
      if (subs.length === 0) return json({ error: "Det finns inga mottagare med SMS påslaget här än." }, 400);
      if (subs.length > MAX_RECIPIENTS) return json({ error: `Högst ${MAX_RECIPIENTS} mottagare per utskick.` }, 400);

      const items = subs.map((s) => {
        const t = withUnsub(translations[s.lang] ?? text, s.lang, s.unsub_token);
        return { s, t, seg: smsSegments(t).segments };
      });
      if (items.some((i) => i.seg > MAX_SEGMENTS)) return json({ error: `Meddelandet är för långt (högst ${MAX_SEGMENTS} SMS-delar per mottagare). Korta ner texten, särskilt på språk med arabiska tecken.` }, 400);
      const totalSeg = items.reduce((a, i) => a + i.seg, 0);

      const ins = await db.from("sms_messages").insert({
        property_id: pid, trappa, body: text, translations, sent_by: who.userId, sent_by_name: who.name,
        recipients: items.length, segments_total: 0, price_per_segment_ore: st.price_per_segment_ore ?? 0,
      }).select("id").maybeSingle();
      const msgId = (ins.data as { id?: string } | null)?.id;
      if (ins.error || !msgId) return json({ error: "Utskicket kunde inte sparas. Har SQL-filen sms.sql körts?" }, 500);

      for (let i = 0; i < items.length; i += 500) {
        const chunk = items.slice(i, i + 500).map((x) => ({ message_id: msgId, subscriber_id: x.s.id, phone: x.s.phone, text: x.t, segments: x.seg }));
        const o = await db.from("sms_outbox").insert(chunk);
        if (o.error) return json({ error: "Kön kunde inte skapas." }, 500);
      }
      let res: { queued: number; wait: number };
      try { res = await drain(db, msgId); } catch (e) { return json({ error: (e as Error).message, id: msgId }, 500); }
      if (res.queued > 0 && typeof EdgeRuntime !== "undefined" && EdgeRuntime) EdgeRuntime.waitUntil(drainInBackground(db, msgId));
      return json({ success: true, id: msgId, recipients: items.length, segments_planned: totalSeg, queued: res.queued });
    }

    // ---- Inloggad: fortsätt skicka ur kön (sidan anropar den medan något återstår) ----
    if (action === "drain") {
      const mid = String(body.message_id ?? "");
      if (!UUID.test(mid)) return json({ error: "Ogiltigt utskick." }, 400);
      const m = await db.from("sms_messages").select("property_id").eq("id", mid).maybeSingle();
      const pid = (m.data as { property_id?: string } | null)?.property_id;
      if (!pid) return json({ error: "Utskicket hittades inte." }, 404);
      const who = await staffFor(req, db, pid);
      if (who instanceof Response) return who;
      const r = await drain(db, mid);
      return json({ success: true, queued: r.queued, wait: r.wait });
    }

    // ---- Inloggad: lägg till nummer för boende utan smartphone/e-post — samtycke lämnat muntligt eller skriftligt ----
    if (action === "add_manual") {
      const pid = String(body.property_id ?? "");
      if (!UUID.test(pid)) return json({ error: "Välj förening." }, 400);
      const who = await staffFor(req, db, pid);
      if (who instanceof Response) return who;
      const phone = normalizePhone(body.phone);
      if (!phone) return json({ error: "Ogiltigt mobilnummer." }, 400);
      const note = clean(body.consent_note, 300);
      if (note.length < 3) return json({ error: "Skriv hur samtycket lämnades (t.ex. muntligt eller skriftligt, och när)." }, 400);
      const lang = LANGS.includes(String(body.lang)) ? String(body.lang) : "sv";
      const trappa = normalizeTrappa(body.trappa) || null;
      const row = { property_id: pid, phone, trappa, lang, status: "active", source: "styrelsen", consent_note: `${note} (inlagt av ${who.name ?? "okänd"})`, verified_at: new Date().toISOString(), stopped_at: null, verify_code_hash: null };
      const ex = await db.from("sms_subscribers").select("id, status").eq("property_id", pid).eq("phone", phone).maybeSingle();
      const exRow = ex.data as { id: string; status: string } | null;
      if (exRow?.status === "active") return json({ error: "Numret är redan registrerat." }, 409);
      const w = exRow ? await db.from("sms_subscribers").update(row).eq("id", exRow.id).select("id") : await db.from("sms_subscribers").insert(row).select("id");
      if (w.error || !w.data?.length) return json({ error: "Det gick inte att spara numret." }, 500);
      return json({ success: true });
    }

    // ---- Inloggad: avsluta en registrering (t.ex. ett manuellt inlagt nummer) ----
    if (action === "stop_subscriber") {
      const sid = String(body.id ?? "");
      if (!UUID.test(sid)) return json({ error: "Ogiltig förfrågan." }, 400);
      const s = await db.from("sms_subscribers").select("property_id").eq("id", sid).maybeSingle();
      const pid = (s.data as { property_id?: string } | null)?.property_id;
      if (!pid) return json({ error: "Hittades inte." }, 404);
      const who = await staffFor(req, db, pid);
      if (who instanceof Response) return who;
      const up = await db.from("sms_subscribers").update({ status: "stopped", stopped_at: new Date().toISOString() }).eq("id", sid).select("id");
      if (up.error || !up.data?.length) return json({ error: "Det gick inte att avsluta." }, 500);
      return json({ success: true });
    }

    return json({ error: "Okänd åtgärd." }, 400);
  } catch (e) {
    return json({ error: (e as Error).message || "Något gick fel." }, 500);
  }
});
