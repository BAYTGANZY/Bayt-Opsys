// konto-klart — mejlar den som just skapat sitt lösenord, med en länk tillbaka till inloggningen.
//
// Inbjudningslänken i det första mejlet fungerar bara en gång, så den som öppnar den igen
// får välja lösenord på nytt. Det här mejlet är den länk man sparar: inloggningssidan,
// och för en anställd även stämplingssidan.
// Funktionen tar inga parametrar: mottagaren är alltid inloggningens egen adress (ur JWT),
// aldrig något ur anropet — annars vore den en öppen mailrelä.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { SMTPClient } from "https://deno.land/x/denomailer@1.6.0/mod.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

// ---------------------------------------------------------------------------
// Subject-raden kodas för hand — denomailer gör det fel
//
// denomailer 1.6.0 kodar en subject-rad som innehåller icke-ASCII till ETT
// enda encoded-word (`=?utf-8?Q?…?=`) och bryter det sedan var 74:e tecken
// med `=\r\n` — en "soft line break" som bara betyder något i en *brödtext*.
// I en header saknar fortsättningsraden inledande blanksteg, så mottagarens
// klient läser den som en ny (ogiltig) header, avslutar hela headerblocket
// där, och visar resten av meddelandet — From/To/Date/Content-Type, MIME-
// gränserna och alltihop — som brödtext. Det var därför mejlen kom fram som
// rå MIME i stället för som HTML. Brytningen äter dessutom upp ett par tecken
// mitt i en =XX-sekvens, så även rubriktexten blev fel.
//
// Vägen runt är att aldrig lämna över något till denomailer som triggar dess
// kodning: `quotedPrintableEncodeInline` rör bara strängar som innehåller
// icke-ASCII eller börjar med "=?" — ren ASCII skrivs ordagrant till tråden.
// Så vi returnerar antingen ren ASCII, eller egna base64-encoded-words
// (RFC 2047: ≤75 tecken var, vikta med CRLF + blanksteg) med ett inledande
// blanksteg så att strängen inte börjar med "=?". Blanksteget är
// vikningsblanksteg efter "Subject:" och kastas av varje klient.
//
// Kopior finns i notify-progress.ts och entreprenor-portal.ts och ska hållas
// byte-identiska — samma kontrakt som normalizeTrappa ↔ submit-felanmalan.ts.
// ---------------------------------------------------------------------------
const SUBJECT_MAX_CHARS = 160;

function encodeMailSubject(raw: string): string {
  // CR/LF i en subject-rad är header-injektion, och titeln är fritext från en
  // boende. Bort med dem före allt annat.
  let subject = String(raw ?? "").replace(/\s+/g, " ").trim();
  if (!subject) subject = "BAYT";
  const chars = Array.from(subject); // kodpunkter, så en emoji inte klipps itu
  if (chars.length > SUBJECT_MAX_CHARS) {
    subject = chars.slice(0, SUBJECT_MAX_CHARS - 1).join("").trimEnd() + "…";
  }

  // deno-lint-ignore no-control-regex
  if (!/[^\u0000-\u007f]/.test(subject) && !subject.startsWith("=?")) return subject;

  // 39 byte per encoded-word: base64 gör 39 byte till 52 tecken, plus
  // "=?utf-8?B?" + "?=" = 12 → 64. Encoded-word:et ryms i RFC 2047:s gräns på
  // 75, och "Subject:  " + 64 = 74 håller hela raden under RFC 5322:s 78.
  const bytes = new TextEncoder().encode(subject);
  const words: string[] = [];
  for (let i = 0; i < bytes.length;) {
    let end = Math.min(i + 39, bytes.length);
    // Varje encoded-word måste avkoda till giltig text på egen hand, så ett
    // flerbytestecken får aldrig delas. 0b10xxxxxx är en fortsättningsbyte —
    // backa tills vi står på en teckenstart.
    while (end > i && end < bytes.length && (bytes[end] & 0xc0) === 0x80) end--;
    let bin = "";
    for (let j = i; j < end; j++) bin += String.fromCharCode(bytes[j]);
    words.push(`=?utf-8?B?${btoa(bin)}?=`);
    i = end;
  }
  return " " + words.join("\r\n ");
}


const APP_URL = "https://app.bayt.se";
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

function mail(name: string, role: string) {
  const anst = role === "anstalld";
  const home = anst ? `${APP_URL}/stampla` : `${APP_URL}/login`;
  const intro = anst
    ? "Ditt konto är klart. Här är länken du använder varje gång du ska stämpla in eller ut. Lägg den gärna som ikon på telefonens hemskärm."
    : "Ditt konto är klart. Här är länken du använder varje gång du ska logga in.";
  const label = anst ? "Öppna stämplingen →" : "Logga in →";
  const html = `<!doctype html><html><body style="margin:0;background:#E9DFCB;font-family:Arial,Helvetica,sans-serif;color:#1E4D2B">
<div style="max-width:520px;margin:0 auto;padding:28px 16px"><div style="background:#FBF8F1;border-radius:18px;padding:32px 28px">
<img src="${APP_URL}/assets/bayt-logo-green.png" alt="BAYT" width="150" height="auto" style="display:block;margin:0 0 20px;font-weight:700;font-size:22px;color:#1E4D2B">
<div style="font-size:12px;letter-spacing:2px;color:#3D7A2C;font-weight:700">KONTOT ÄR KLART</div>
<h1 style="font-size:22px;margin:8px 0 12px">Hej ${esc(name)}! 🎉</h1>
<p style="font-size:15px;line-height:1.55;margin:0 0 22px">${intro}</p>
<a href="${home}" style="display:inline-block;background:#1E4D2B;color:#ffffff;text-decoration:none;font-weight:700;padding:14px 26px;border-radius:999px;font-size:15px">${label}</a>
<p style="font-size:13px;line-height:1.5;margin:22px 0 0;color:#4b5a4f">Fungerar inte knappen? Kopiera adressen:<br><a href="${home}" style="color:#3D7A2C">${home}</a></p>
<p style="font-size:13px;line-height:1.5;margin:14px 0 0;color:#4b5a4f">Du loggar in med den här e-postadressen och lösenordet du valde. Glömt det? Välj &quot;Glömt lösenord&quot; på inloggningssidan.</p>
</div></div></body></html>`;
  const text = `Hej ${name}!\n\n${intro}\n\n${home}\n\nDu loggar in med den här e-postadressen och lösenordet du valde.`;
  return { html, text };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const serviceRoleKey = Deno.env.get("SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    if (!serviceRoleKey) return json({ error: "Serverkonfiguration saknas: SERVICE_ROLE_KEY är inte satt." }, 500);
    const db = createClient(Deno.env.get("SUPABASE_URL") ?? "", serviceRoleKey);
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const who = token ? await db.auth.getUser(token) : null;
    const callerId = who?.data?.user?.id;
    if (!callerId) return json({ error: "Inte inloggad." }, 401);

    const p = await db.from("profiles").select("email, full_name, role, password_set").eq("id", callerId).maybeSingle();
    const prof = p.data as { email?: string | null; full_name?: string | null; role?: string | null; password_set?: boolean | null } | null;
    const to = String(prof?.email ?? who?.data?.user?.email ?? "").trim();
    if (!to) return json({ error: "Ingen adress." }, 400);
    if (prof?.password_set !== true) return json({ error: "Lösenordet är inte skapat." }, 409);

    const smtpHost = Deno.env.get("SMTP_HOST");
    const smtpUser = Deno.env.get("SMTP_USER");
    const smtpPass = Deno.env.get("SMTP_PASS");
    if (!smtpHost || !smtpUser || !smtpPass) return json({ error: "Mejl är inte konfigurerat." }, 500);
    const smtpPort = Number(Deno.env.get("SMTP_PORT") ?? "465");
    const client = new SMTPClient({
      connection: { hostname: smtpHost, port: smtpPort, tls: smtpPort === 465, auth: { username: smtpUser, password: smtpPass } },
    });
    const name = String(prof?.full_name ?? "").replace(/\s+/g, " ").trim().split(" ")[0] || "där";
    const m = mail(name, String(prof?.role ?? ""));
    try {
      await client.send({
        from: Deno.env.get("SMTP_FROM") || smtpUser,
        to,
        subject: encodeMailSubject("Ditt BAYT-konto är klart – spara den här länken"),
        content: m.text,
        html: m.html,
        headers: { "Message-ID": `<${crypto.randomUUID()}@bayt.se>` },
      });
    } finally {
      await client.close();
    }
    return json({ success: true }, 200);
  } catch (e) {
    console.error(`konto-klart: ${e instanceof Error ? e.message : e}`);
    return json({ error: "Mejlet kunde inte skickas." }, 500);
  }
});
