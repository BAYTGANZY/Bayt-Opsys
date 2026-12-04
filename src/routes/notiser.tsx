import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { PublicBrand, useSetBrand } from "@/lib/public-brand";
import { normalizeTrappa } from "@/lib/apartment-tokens";
import { detectLang, LANGS, RTL, STRINGS, type Lang } from "@/lib/notiser-i18n";
import { normalizePhone, smsCall, stripOrgNr } from "@/lib/sms";

/**
 * Publik SMS-sida — ingen inloggning. Länkas från föreningens hemsida:
 *   /notiser?forening=<fastighetens id>    anmäl mobilnummer (kod med SMS bekräftar numret)
 *   /notiser?avsluta=<token>                länken som står sist i varje SMS
 * Allt skrivs av edge-funktionen sms (service role). Sidan läser bara public_properties.
 * Ingen service worker, inget manifest, ingen Web Push. Se CLAUDE.md, "SMS-utskick".
 */
export const Route = createFileRoute("/notiser")({
  ssr: false,
  head: () => ({ meta: [{ title: "SMS" }] }),
  component: NotiserPage,
});

const C = { border: "#E5E7EB", primary: "#3D8A30", secondary: "#6B7280", text: "#1a1a1a", error: "#DC2626", card: "#fff", accentBg: "#F3F9F1", accentBorder: "#CFE7C6" };
const shellStyle: React.CSSProperties = { minHeight: "100vh", background: "radial-gradient(ellipse at top, #15332c 0%, #0e1f1a 70%)", display: "flex", justifyContent: "center", padding: 16, fontFamily: "Inter, system-ui, sans-serif" };
const cardStyle: React.CSSProperties = { background: C.card, borderRadius: 12, padding: 24, width: "100%", boxSizing: "border-box", display: "grid", gap: 14, minWidth: 0, boxShadow: "0 1px 4px rgba(0,0,0,0.06)" };
const inputStyle: React.CSSProperties = { width: "100%", minWidth: 0, height: 44, padding: "0 12px", border: `1px solid ${C.border}`, borderRadius: 8, fontSize: 16, boxSizing: "border-box", fontFamily: "inherit" };
const btn = (kind: "primary" | "ghost", disabled?: boolean): React.CSSProperties => ({
  height: 48, borderRadius: 8, fontSize: 16, fontWeight: 600, fontFamily: "inherit", cursor: disabled ? "not-allowed" : "pointer", opacity: disabled ? 0.6 : 1,
  border: kind === "primary" ? "none" : `1px solid ${C.border}`, background: kind === "primary" ? C.primary : "#fff", color: kind === "primary" ? "#fff" : C.text,
});

const call = <T = Record<string, unknown>,>(body: Record<string, unknown>) => smsCall<T>((b) => supabase.functions.invoke("sms", { body: b }), body);
const store = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* */ } },
  del: (k: string) => { try { localStorage.removeItem(k); } catch { /* */ } },
};

function NotiserPage() {
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const unsubToken = params.get("avsluta");
  const [lang, setLang] = useState<Lang>(() => { const s = store.get("notiser-lang") as Lang | null; return s && s in STRINGS ? s : detectLang(); });
  const t = STRINGS[lang];
  const dir = RTL.has(lang) ? "rtl" : "ltr";

  useEffect(() => { document.documentElement.dir = dir; document.documentElement.lang = lang; store.set("notiser-lang", lang); return () => { document.documentElement.dir = "ltr"; }; }, [dir, lang]);

  return (
    <div style={shellStyle} dir={dir}>
      <div style={{ width: "min(560px, 100%)", display: "flex", flexDirection: "column", alignItems: "center", padding: "24px 0", gap: 20, minWidth: 0 }}>
        {unsubToken ? <UnsubscribePage token={unsubToken} lang={lang} setLang={setLang} /> : <RegisterPage initialId={params.get("forening") ?? ""} lang={lang} setLang={setLang} />}
      </div>
    </div>
  );
}

function LangSelect({ lang, setLang }: { lang: Lang; setLang: (l: Lang) => void }) {
  return (
    <select aria-label={STRINGS[lang].language} value={lang} onChange={(e) => setLang(e.target.value as Lang)} style={{ ...inputStyle, width: "auto", height: 36, fontSize: 14 }}>
      {LANGS.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
    </select>
  );
}

function Head({ title, lang, setLang }: { title: string; lang: Lang; setLang: (l: Lang) => void }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
      <h1 style={{ fontFamily: "Outfit, sans-serif", fontSize: 22, margin: 0, color: C.text }}>{title}</h1>
      <LangSelect lang={lang} setLang={setLang} />
    </div>
  );
}

function RegisterPage({ initialId, lang, setLang }: { initialId: string; lang: Lang; setLang: (l: Lang) => void }) {
  const t = STRINGS[lang];
  const listQ = useQuery({
    queryKey: ["public-properties-sms"],
    queryFn: async () => ((await supabase.from("public_properties").select("id, name").order("name")).data ?? []) as Array<{ id: string; name: string }>,
  });
  const list = listQ.data ?? [];
  const [picked, setPicked] = useState("");
  // Länken styr; finns bara en förening väljs den automatiskt; annars den man senast använde.
  const propertyId = initialId || picked || (list.length === 1 ? list[0].id : "") || store.get("notiser-forening") || "";
  const prop = list.find((p) => p.id === propertyId);
  useSetBrand({ id: propertyId, name: prop ? stripOrgNr(prop.name) : undefined });
  useEffect(() => { if (propertyId) store.set("notiser-forening", propertyId); }, [propertyId]);

  const cfgQ = useQuery({
    queryKey: ["sms-config", propertyId], enabled: !!propertyId,
    queryFn: () => call<{ name?: string; enabled?: boolean }>({ action: "config", property_id: propertyId }),
  });
  const name = stripOrgNr(cfgQ.data?.name ?? prop?.name ?? "");

  const tokenKey = `notiser-token-${propertyId}`;
  const [token, setToken] = useState<string | null>(null);
  const [step, setStep] = useState<"form" | "code" | "done">("form");
  const [phone, setPhone] = useState("");
  const [trappa, setTrappa] = useState("");
  const [consent, setConsent] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [stoppedNow, setStoppedNow] = useState(false);

  // Är den här enheten redan registrerad?
  useEffect(() => {
    if (!propertyId) return;
    const saved = store.get(tokenKey);
    if (!saved) return;
    void call<{ status?: string }>({ action: "status", token: saved }).then((r) => {
      if (r.status === "active") { setToken(saved); setStep("done"); } else store.del(tokenKey);
    });
  }, [propertyId, tokenKey]);

  const msg = (code?: string) => ({ phone: t.errPhone, wrong: t.errWrong, expired: t.errExpired, attempts: t.errAttempts, rate: t.errRate, wait: t.errRate, disabled: t.errDisabled, consent: t.errConsent } as Record<string, string>)[code ?? ""] ?? t.error;

  const sendCode = async () => {
    setErr(null);
    if (!normalizePhone(phone)) return setErr(t.errPhone);
    if (!consent) return setErr(t.errConsent);
    setBusy(true);
    const r = await call<{ already?: boolean }>({ action: "register", property_id: propertyId, phone, trappa: normalizeTrappa(trappa), lang, consent: true, website: "" });
    setBusy(false);
    if (r.error) return setErr(msg(r.code));
    if (r.already) { setErr(null); setStep("done"); setToken(null); return; }
    setCode(""); setStep("code");
  };
  const verify = async () => {
    setErr(null); setBusy(true);
    const r = await call<{ token?: string }>({ action: "verify", property_id: propertyId, phone, code });
    setBusy(false);
    if (r.error || !r.token) return setErr(msg(r.code));
    store.set(tokenKey, r.token); setToken(r.token); setStep("done");
  };
  const stop = async () => {
    if (!token) return;
    setErr(null); setBusy(true);
    const r = await call({ action: "unsubscribe", token });
    setBusy(false);
    if (r.error) return setErr(t.error);
    store.del(tokenKey); setToken(null); setStoppedNow(true); setStep("form"); setPhone(""); setConsent(false);
  };

  const noProp = !propertyId && list.length > 1;
  const disabled = cfgQ.data && cfgQ.data.enabled === false;

  return (
    <>
      <PublicBrand hideOrgNr />
      <div style={cardStyle}>
        <Head title={t.title} lang={lang} setLang={setLang} />
        {name && <div style={{ color: C.secondary, fontWeight: 600 }}>{name}</div>}

        {noProp ? (
          <label style={{ fontSize: 13, color: C.secondary }}>{t.chooseForening}
            <select value={picked} onChange={(e) => setPicked(e.target.value)} style={{ ...inputStyle, marginTop: 4 }}>
              <option value="">—</option>
              {list.map((p) => <option key={p.id} value={p.id}>{stripOrgNr(p.name)}</option>)}
            </select>
          </label>
        ) : !propertyId && !listQ.isLoading ? <p style={{ color: C.error, margin: 0 }}>{t.noForening}</p>
        : disabled ? <p style={{ color: C.error, margin: 0 }}>{t.errDisabled}</p>
        : step === "done" ? (
          <div style={{ display: "grid", gap: 10 }}>
            <div style={{ background: C.accentBg, border: `1px solid ${C.accentBorder}`, borderRadius: 8, padding: 12, color: "#2d6a24" }}>
              <div style={{ fontWeight: 700 }}>✓ {t.registered}</div>
              <div style={{ marginTop: 4 }}>{t.registeredText}</div>
            </div>
            {token && <button style={btn("ghost", busy)} disabled={busy} onClick={stop}>{busy ? t.stopping : t.stop}</button>}
          </div>
        ) : step === "code" ? (
          <div style={{ display: "grid", gap: 10 }}>
            <strong>{t.codeTitle}</strong>
            <div style={{ color: C.secondary }}>{t.codeSent} <span dir="ltr" style={{ fontWeight: 600, color: C.text }}>{normalizePhone(phone)}</span></div>
            <input aria-label={t.codeLabel} inputMode="numeric" autoComplete="one-time-code" maxLength={6} dir="ltr" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="000000" style={{ ...inputStyle, letterSpacing: 6, textAlign: "center", fontSize: 22 }} />
            <button style={btn("primary", busy || code.length !== 6)} disabled={busy || code.length !== 6} onClick={verify}>{busy ? t.verifying : t.verify}</button>
            <div style={{ display: "flex", gap: 10, justifyContent: "space-between", flexWrap: "wrap" }}>
              <button type="button" onClick={() => { setErr(null); setStep("form"); }} style={{ background: "none", border: "none", color: C.primary, cursor: "pointer", fontSize: 14, padding: 0 }}>{t.wrongNumber}</button>
              <button type="button" onClick={sendCode} disabled={busy} style={{ background: "none", border: "none", color: C.primary, cursor: "pointer", fontSize: 14, padding: 0 }}>{t.resend}</button>
            </div>
          </div>
        ) : (
          <div style={{ display: "grid", gap: 12 }}>
            {stoppedNow ? <div style={{ background: C.accentBg, border: `1px solid ${C.accentBorder}`, borderRadius: 8, padding: 12, color: "#2d6a24" }}>{t.stopped}</div> : <p style={{ margin: 0, color: C.secondary, lineHeight: 1.5 }}>{t.intro}</p>}
            <label style={{ fontSize: 13, color: C.secondary }}>{t.phoneLabel}
              <input type="tel" inputMode="tel" autoComplete="tel" dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder={t.phoneHint} style={{ ...inputStyle, marginTop: 4 }} />
            </label>
            <label style={{ fontSize: 13, color: C.secondary }}>{t.trappaLabel}
              <input inputMode="numeric" value={trappa} onChange={(e) => setTrappa(normalizeTrappa(e.target.value))} placeholder={t.trappaHint} style={{ ...inputStyle, marginTop: 4 }} />
            </label>
            <label style={{ display: "flex", gap: 10, alignItems: "flex-start", fontSize: 13.5, color: C.text, lineHeight: 1.5 }}>
              <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} style={{ width: 20, height: 20, marginTop: 2, flexShrink: 0 }} />
              <span>{t.consent}</span>
            </label>
            <button style={btn("primary", busy)} disabled={busy} onClick={sendCode}>{busy ? t.sending : t.sendCode}</button>
          </div>
        )}
        {err && <div role="alert" style={{ color: C.error, fontSize: 14 }}>{err}</div>}
      </div>
    </>
  );
}

function UnsubscribePage({ token, lang, setLang }: { token: string; lang: Lang; setLang: (l: Lang) => void }) {
  const t = STRINGS[lang];
  const [state, setState] = useState<"loading" | "ask" | "done" | "invalid" | "already">("loading");
  const [propertyId, setPropertyId] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useSetBrand({ id: propertyId, name: name || undefined });

  useEffect(() => {
    void call<{ status?: string; lang?: Lang; property_id?: string; name?: string }>({ action: "status", token }).then((r) => {
      if (r.error) return setState("invalid");
      setPropertyId(r.property_id ?? ""); setName(r.name ?? "");
      if (r.lang && r.lang in STRINGS && !store.get("notiser-lang")) setLang(r.lang);
      setState(r.status === "stopped" ? "already" : "ask");
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  // Ett eget knapptryck krävs: länkar i SMS förhandshämtas ibland, och en GET får aldrig avsluta av sig själv.
  const stop = async () => {
    setBusy(true); setErr(null);
    const r = await call({ action: "unsubscribe", token });
    setBusy(false);
    if (r.error) return setErr(t.error);
    setState("done");
  };

  return (
    <>
      <PublicBrand hideOrgNr />
      <div style={cardStyle}>
        <Head title={t.unsubTitle} lang={lang} setLang={setLang} />
        {name && <div style={{ color: C.secondary, fontWeight: 600 }}>{name}</div>}
        {state === "loading" ? null : state === "invalid" ? <p style={{ margin: 0, color: C.error }}>{t.unsubInvalid}</p>
          : state === "already" ? <p style={{ margin: 0 }}>{t.unsubAlready}</p>
          : state === "done" ? <div style={{ background: C.accentBg, border: `1px solid ${C.accentBorder}`, borderRadius: 8, padding: 12, color: "#2d6a24" }}>{t.stopped}</div>
          : (
            <div style={{ display: "grid", gap: 12 }}>
              <p style={{ margin: 0 }}>{t.unsubText}</p>
              <button style={btn("primary", busy)} disabled={busy} onClick={stop}>{busy ? t.stopping : t.stop}</button>
            </div>
          )}
        {err && <div role="alert" style={{ color: C.error, fontSize: 14 }}>{err}</div>}
      </div>
    </>
  );
}
