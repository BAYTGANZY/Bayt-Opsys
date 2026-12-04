// webpush — webbnotiser (Web Push) till boende, skickade av styrelsen. Se CLAUDE.md, avsnittet "Webbnotiser".
//
// Publika actions (anon-nyckeln räcker, ingen inloggning): config, subscribe, unsubscribe, test, list.
// Inloggad action: send (admin, medarbetare eller styrelse kopplad till föreningen — kontrolleras HÄR,
// eftersom verify_jwt släpper in den publika nyckeln).
//
// VAPID-nycklar: secrets VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY om de är satta, annars skapas ett par första gången
// och sparas i tabellen push_config (bara service role kommer åt den). Subject: VAPID_SUBJECT eller mailto:info@brf-rtb.se.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { headers: { ...corsHeaders, "Content-Type": "application/json" }, status });
}

const LANGS = ["sv", "en", "ar", "ur", "ps", "fa", "sq", "tr"];
const MAX_TITLE = 60;
const MAX_BODY = 200;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Speglar normalizeTrappa i src/lib/apartment-tokens.ts: bara siffror.
function normalizeTrappa(v: unknown): string {
  return String(v ?? "").replace(/\D+/g, "").slice(0, 6);
}

// Rate limit per IP — best effort i minnet (en isolate i taget), räcker mot enkla missbruk.
const hits = new Map<string, number[]>();
function limited(ip: string, max = 30, windowMs = 60_000): boolean {
  const now = Date.now();
  const arr = (hits.get(ip) ?? []).filter((t) => now - t < windowMs);
  arr.push(now);
  hits.set(ip, arr);
  if (hits.size > 5000) hits.clear();
  return arr.length > max;
}

// deno-lint-ignore no-control-regex
const clean = (s: unknown, max: number) => String(s ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/\r\n/g, "\n").trim().slice(0, max);

type Vapid = { publicKey: string; privateKey: string };
let vapidCache: Vapid | null = null;

async function getVapid(db: ReturnType<typeof createClient>): Promise<Vapid> {
  if (vapidCache) return vapidCache;
  const envPub = Deno.env.get("VAPID_PUBLIC_KEY");
  const envPriv = Deno.env.get("VAPID_PRIVATE_KEY");
  if (envPub && envPriv) return (vapidCache = { publicKey: envPub, privateKey: envPriv });
  const found = await db.from("push_config").select("vapid_public, vapid_private").eq("id", 1).maybeSingle();
  if (found.error) throw new Error("Tabellen push_config saknas. Kör SQL-filen webpush.sql.");
  const row = found.data as { vapid_public: string; vapid_private: string } | null;
  if (row) return (vapidCache = { publicKey: row.vapid_public, privateKey: row.vapid_private });
  const keys = webpush.generateVAPIDKeys();
  const ins = await db.from("push_config").insert({ id: 1, vapid_public: keys.publicKey, vapid_private: keys.privateKey });
  if (ins.error) {
    // Någon annan hann före: läs igen.
    const again = await db.from("push_config").select("vapid_public, vapid_private").eq("id", 1).maybeSingle();
    const r = again.data as { vapid_public: string; vapid_private: string } | null;
    if (!r) throw new Error("Kunde inte skapa VAPID-nycklar.");
    return (vapidCache = { publicKey: r.vapid_public, privateKey: r.vapid_private });
  }
  return (vapidCache = keys);
}

type Sub = { id: string; endpoint: string; p256dh: string; auth: string; lang: string };
type Translations = Record<string, { title?: string; body?: string }>;

function textFor(lang: string, title: string, body: string, tr: Translations) {
  const t = tr?.[lang];
  if (t && t.title && t.body) return { title: t.title, body: t.body };
  return { title, body };
}

async function pushTo(sub: Sub, payload: Record<string, unknown>, vapid: Vapid): Promise<"ok" | "gone" | "fail"> {
  try {
    await webpush.sendNotification(
      { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
      JSON.stringify(payload),
      {
        TTL: 60 * 60 * 24,
        urgency: "normal",
        vapidDetails: { subject: Deno.env.get("VAPID_SUBJECT") || "mailto:info@brf-rtb.se", publicKey: vapid.publicKey, privateKey: vapid.privateKey },
      },
    );
    return "ok";
  } catch (e) {
    const code = (e as { statusCode?: number })?.statusCode;
    return code === 404 || code === 410 ? "gone" : "fail";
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

    // ---- Publik nyckel (klienten behöver den för pushManager.subscribe) ----
    if (action === "config") {
      const v = await getVapid(db);
      return json({ success: true, public_key: v.publicKey });
    }

    // ---- Prenumerera ----
    if (action === "subscribe") {
      if (body.website) return json({ success: true }, 200); // honeypot
      if (limited(ip, 10)) return json({ error: "För många försök. Vänta en stund." }, 429);
      const propertyId = String(body.property_id ?? "");
      if (!UUID.test(propertyId)) return json({ error: "Välj förening." }, 400);
      const prop = await db.from("properties").select("id").eq("id", propertyId).maybeSingle();
      if (!prop.data) return json({ error: "Föreningen hittades inte." }, 404);
      const sub = body.subscription as { endpoint?: string; keys?: { p256dh?: string; auth?: string } } | undefined;
      const endpoint = String(sub?.endpoint ?? "");
      const p256dh = String(sub?.keys?.p256dh ?? "");
      const authKey = String(sub?.keys?.auth ?? "");
      if (!/^https:\/\//.test(endpoint) || endpoint.length > 1000 || !p256dh || !authKey) return json({ error: "Ogiltig prenumeration." }, 400);
      const lang = LANGS.includes(String(body.lang)) ? String(body.lang) : "sv";
      const trappa = normalizeTrappa(body.trappa) || null;
      const row = {
        property_id: propertyId, trappa, lang, endpoint, p256dh, auth: authKey,
        user_agent: clean(req.headers.get("user-agent"), 300), fail_count: 0,
      };
      const up = await db.from("push_subscriptions").upsert(row, { onConflict: "endpoint" }).select("id");
      if (up.error) return json({ error: "Det gick inte att spara prenumerationen. Har SQL-filen webpush.sql körts?" }, 500);
      return json({ success: true });
    }

    // ---- Avprenumerera (endpointen är hemligheten; den som har den äger prenumerationen) ----
    if (action === "unsubscribe") {
      if (limited(ip, 20)) return json({ error: "För många försök." }, 429);
      const endpoint = String(body.endpoint ?? "");
      if (!endpoint) return json({ error: "Ogiltig förfrågan." }, 400);
      await db.from("push_subscriptions").delete().eq("endpoint", endpoint);
      return json({ success: true });
    }

    // ---- Testnotis till den egna mobilen ----
    if (action === "test") {
      if (limited(ip, 5)) return json({ error: "För många försök. Vänta en stund." }, 429);
      const endpoint = String(body.endpoint ?? "");
      const found = await db.from("push_subscriptions").select("id, endpoint, p256dh, auth, lang, property_id").eq("endpoint", endpoint).maybeSingle();
      const s = found.data as (Sub & { property_id: string }) | null;
      if (!s) return json({ error: "Prenumerationen hittades inte. Slå på notiser igen." }, 404);
      const TEST: Record<string, { title: string; body: string }> = {
        sv: { title: "Testnotis", body: "Notiser fungerar. Du får meddelanden från styrelsen här." },
        en: { title: "Test notification", body: "Notifications work. You will receive messages from the board here." },
        ar: { title: "إشعار تجريبي", body: "الإشعارات تعمل. ستصلك رسائل مجلس الإدارة هنا." },
        ur: { title: "ٹیسٹ اطلاع", body: "اطلاعات کام کر رہی ہیں۔ بورڈ کے پیغامات آپ کو یہاں ملیں گے۔" },
        ps: { title: "آزمایښتي خبرتیا", body: "خبرتیاوې کار کوي. د بورډ پیغامونه به تاسو ته دلته درسیږي." },
        fa: { title: "اعلان آزمایشی", body: "اعلان‌ها کار می‌کنند. پیام‌های هیئت‌مدیره را اینجا دریافت می‌کنید." },
        sq: { title: "Njoftim provë", body: "Njoftimet funksionojnë. Këtu do të merrni mesazhet nga bordi." },
        tr: { title: "Deneme bildirimi", body: "Bildirimler çalışıyor. Yönetimden gelen mesajları burada alacaksınız." },
      };
      const t = TEST[s.lang] ?? TEST.sv;
      const v = await getVapid(db);
      const r = await pushTo(s, { title: t.title, body: t.body, url: `/notiser?forening=${s.property_id}` }, v);
      if (r === "gone") { await db.from("push_subscriptions").delete().eq("id", s.id); return json({ error: "Prenumerationen har gått ut. Slå på notiser igen." }, 410); }
      if (r === "fail") return json({ error: "Testnotisen kunde inte skickas." }, 502);
      return json({ success: true });
    }

    // ---- Senaste meddelandena (publik) ----
    if (action === "list") {
      if (limited(ip, 60)) return json({ error: "För många förfrågningar." }, 429);
      const propertyId = String(body.property_id ?? "");
      if (!UUID.test(propertyId)) return json({ error: "Välj förening." }, 400);
      const lang = LANGS.includes(String(body.lang)) ? String(body.lang) : "sv";
      const trappa = normalizeTrappa(body.trappa);
      let q = db.from("push_messages").select("id, trappa, title, body, translations, url, created_at").eq("property_id", propertyId).order("created_at", { ascending: false }).limit(20);
      q = trappa ? q.or(`trappa.is.null,trappa.eq.${trappa}`) : q.is("trappa", null);
      const res = await q;
      if (res.error) return json({ success: true, messages: [] });
      const messages = ((res.data ?? []) as Array<{ id: string; title: string; body: string; translations: Translations; url: string | null; created_at: string }>).map((m) => {
        const t = textFor(lang, m.title, m.body, m.translations ?? {});
        return { id: m.id, title: t.title, body: t.body, url: m.url, created_at: m.created_at };
      });
      return json({ success: true, messages });
    }

    // ---- Skicka (inloggad personal/styrelse) ----
    if (action === "send") {
      const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
      const { data: userData } = await db.auth.getUser(jwt);
      const userId = userData?.user?.id;
      if (!userId) return json({ error: "Du måste vara inloggad." }, 401);
      const me = await db.from("profiles").select("role, full_name").eq("id", userId).maybeSingle();
      const meRow = me.data as { role?: string; full_name?: string | null } | null;
      const role = meRow?.role;
      if (role !== "admin" && role !== "medarbetare" && role !== "styrelse") return json({ error: "Du har inte behörighet." }, 403);
      const propertyId = String(body.property_id ?? "");
      if (!UUID.test(propertyId)) return json({ error: "Välj förening." }, 400);
      if (role === "styrelse") {
        const link = await db.from("styrelse_properties").select("property_id").eq("profile_id", userId).eq("property_id", propertyId);
        if (!link.data || link.data.length === 0) return json({ error: "Du har inte behörighet för den här föreningen." }, 403);
      }
      const title = clean(body.title, MAX_TITLE);
      const text = clean(body.body, MAX_BODY);
      if (title.length < 2) return json({ error: "Skriv en rubrik." }, 400);
      if (text.length < 2) return json({ error: "Skriv ett meddelande." }, 400);
      const trappa = normalizeTrappa(body.trappa) || null;
      let url = clean(body.url, 500);
      if (url && !/^https:\/\//i.test(url)) return json({ error: "Länken måste börja med https://" }, 400);
      if (!url) url = "";
      const translations: Translations = {};
      for (const [l, v] of Object.entries((body.translations ?? {}) as Record<string, { title?: string; body?: string }>)) {
        if (!LANGS.includes(l) || l === "sv") continue;
        const tt = clean(v?.title, MAX_TITLE);
        const tb = clean(v?.body, MAX_BODY);
        if (tt && tb) translations[l] = { title: tt, body: tb };
      }

      const ins = await db.from("push_messages").insert({
        property_id: propertyId, trappa, title, body: text, translations, url: url || null, sent_by: userId, sent_by_name: meRow?.full_name ?? null,
      }).select("id").maybeSingle();
      const msgId = (ins.data as { id?: string } | null)?.id;
      if (ins.error || !msgId) return json({ error: "Meddelandet kunde inte sparas. Har SQL-filen webpush.sql körts?" }, 500);

      let sq = db.from("push_subscriptions").select("id, endpoint, p256dh, auth, lang, fail_count").eq("property_id", propertyId);
      if (trappa) sq = sq.eq("trappa", trappa);
      const subsRes = await sq;
      const subs = (subsRes.data ?? []) as Array<Sub & { fail_count: number }>;
      const v = await getVapid(db);

      let sent = 0, failed = 0;
      const gone: string[] = [];
      const okIds: string[] = [];
      const failIds: Array<{ id: string; n: number }> = [];
      for (let i = 0; i < subs.length; i += 25) {
        const chunk = subs.slice(i, i + 25);
        const results = await Promise.all(chunk.map(async (s) => {
          const t = textFor(s.lang, title, text, translations);
          const r = await pushTo(s, { title: t.title, body: t.body, url: `/notiser?forening=${propertyId}&msg=${msgId}` }, v);
          return { s, r };
        }));
        for (const { s, r } of results) {
          if (r === "ok") { sent++; okIds.push(s.id); }
          else if (r === "gone") { failed++; gone.push(s.id); }
          else { failed++; failIds.push({ id: s.id, n: (s.fail_count ?? 0) + 1 }); }
        }
      }
      if (gone.length) await db.from("push_subscriptions").delete().in("id", gone);
      if (okIds.length) await db.from("push_subscriptions").update({ last_ok_at: new Date().toISOString(), fail_count: 0 }).in("id", okIds);
      for (const f of failIds) {
        if (f.n >= 5) await db.from("push_subscriptions").delete().eq("id", f.id);
        else await db.from("push_subscriptions").update({ fail_count: f.n }).eq("id", f.id);
      }
      await db.from("push_messages").update({ sent_count: sent, failed_count: failed }).eq("id", msgId);
      return json({ success: true, sent, failed, id: msgId });
    }

    return json({ error: "Okänd åtgärd." }, 400);
  } catch (e) {
    return json({ error: (e as Error).message || "Något gick fel." }, 500);
  }
});
