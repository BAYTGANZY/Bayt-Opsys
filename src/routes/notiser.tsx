import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { PublicBrand, useSetBrand } from "@/lib/public-brand";
import { normalizeTrappa } from "@/lib/apartment-tokens";
import { detectLang, LANGS, RTL, STRINGS, type Lang } from "@/lib/notiser-i18n";

/**
 * Publik notissida — ingen inloggning. Länkas från föreningens hemsida:
 *   /notiser?forening=<fastighetens id>   (&msg=<id> när man trycker på en notis)
 * Prenumerationer skrivs av edge-funktionen webpush (service role). Sidan läser bara public_properties.
 * Se CLAUDE.md, "Webbnotiser".
 */
export const Route = createFileRoute("/notiser")({
  ssr: false,
  head: () => ({ meta: [{ title: "Notiser" }] }), // titeln byts till föreningens namn när den är läst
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

type Msg = { id: string; title: string; body: string; url: string | null; created_at: string };

function urlBase64ToUint8Array(b64: string) {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

async function call<T = Record<string, unknown>>(body: Record<string, unknown>): Promise<T & { error?: string }> {
  const { data, error } = await supabase.functions.invoke("webpush", { body });
  if (error) {
    try {
      const ctx = (error as { context?: Response }).context;
      if (ctx) { const j = await ctx.json(); if (j?.error) return { error: String(j.error) } as T & { error?: string }; }
    } catch { /* fall through */ }
    return { error: "error" } as T & { error?: string };
  }
  return data as T & { error?: string };
}

function iosInfo() {
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const standalone = (navigator as unknown as { standalone?: boolean }).standalone === true || window.matchMedia("(display-mode: standalone)").matches;
  const m = ua.match(/OS (\d+)[_.](\d+)/);
  const old = ios && !!m && (Number(m[1]) < 16 || (Number(m[1]) === 16 && Number(m[2]) < 4));
  return { ios, standalone, old };
}

function NotiserPage() {
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const propertyId = useMemo(() => {
    const fromUrl = params.get("forening");
    try {
      if (fromUrl) { localStorage.setItem("notiser-forening", fromUrl); return fromUrl; }
      return localStorage.getItem("notiser-forening") ?? "";
    } catch { return fromUrl ?? ""; }
  }, [params]);
  const openMsg = params.get("msg");
  const [lang, setLang] = useState<Lang>(() => { try { const s = localStorage.getItem("notiser-lang") as Lang | null; if (s && s in STRINGS) return s; } catch { /* */ } return detectLang(); });
  const t = STRINGS[lang];
  const dir = RTL.has(lang) ? "rtl" : "ltr";
  useSetBrand({ id: propertyId });
  const [trappa, setTrappa] = useState(() => { try { return localStorage.getItem(`notiser-trappa-${propertyId}`) ?? ""; } catch { return ""; } });
  const [endpoint, setEndpoint] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const env = useMemo(() => iosInfo(), []);
  const supported = typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  const needsIosGuide = env.ios && !env.standalone;

  const { data: prop } = useQuery({
    queryKey: ["public-property-one", propertyId],
    enabled: !!propertyId,
    queryFn: async () => {
      const a = await supabase.from("public_properties").select("id, name, logo_data").eq("id", propertyId).maybeSingle();
      if (!a.error) return a.data as { id: string; name: string; logo_data?: string | null } | null;
      return (await supabase.from("public_properties").select("id, name").eq("id", propertyId).maybeSingle()).data as { id: string; name: string; logo_data?: string | null } | null; // kolumnen saknas
    },
  });

  useEffect(() => { document.documentElement.dir = dir; document.documentElement.lang = lang; try { localStorage.setItem("notiser-lang", lang); } catch { /* */ } return () => { document.documentElement.dir = "ltr"; }; }, [dir, lang]);

  // Sidan ska se ut som föreningens egen: titel, ikon och appnamn = föreningens, aldrig BAYT.
  useEffect(() => {
    if (!propertyId || !prop?.name) return;
    const origin = window.location.origin;
    const logo = prop.logo_data && prop.logo_data.startsWith("data:image/") ? prop.logo_data : null;
    document.title = prop.name;
    const setMeta = (name: string, content: string) => {
      let m = document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
      if (!m) { m = document.createElement("meta"); m.name = name; document.head.appendChild(m); }
      m.content = content;
    };
    setMeta("apple-mobile-web-app-title", prop.name);
    setMeta("application-name", prop.name);
    setMeta("apple-mobile-web-app-capable", "yes");
    const touch = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
    const prevTouch = touch?.getAttribute("href") ?? null;
    if (touch && logo) touch.setAttribute("href", logo);
    const icons = logo
      ? [{ src: logo, sizes: "192x192", type: logo.slice(5, logo.indexOf(";")) }, { src: logo, sizes: "512x512", type: logo.slice(5, logo.indexOf(";")) }]
      : [{ src: `${origin}/icons/notiser-192.png`, sizes: "192x192", type: "image/png" }, { src: `${origin}/icons/notiser-512.png`, sizes: "512x512", type: "image/png" }];
    const manifest = {
      name: prop.name, short_name: prop.name.slice(0, 12), start_url: `${origin}/notiser?forening=${propertyId}`, scope: `${origin}/`,
      display: "standalone", background_color: "#15332c", theme_color: "#15332c", icons,
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(manifest)], { type: "application/manifest+json" }));
    const link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    link?.setAttribute("href", url);
    return () => { if (touch && prevTouch) touch.setAttribute("href", prevTouch); URL.revokeObjectURL(url); };
  }, [propertyId, prop?.name, prop?.logo_data]);

  // Finns redan en prenumeration på den här enheten?
  useEffect(() => {
    if (!supported) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).then(() => navigator.serviceWorker.ready).then((reg) => reg.pushManager.getSubscription()).then((s) => setEndpoint(s?.endpoint ?? null)).catch(() => { /* */ });
  }, [supported]);

  const loadMessages = useCallback(async () => {
    if (!propertyId) return;
    const r = await call<{ messages?: Msg[] }>({ action: "list", property_id: propertyId, lang, trappa: normalizeTrappa(trappa) });
    if (r.messages) setMessages(r.messages);
  }, [propertyId, lang, trappa]);
  useEffect(() => { void loadMessages(); }, [loadMessages]);

  const enable = async () => {
    setErr(null); setInfo(null); setBusy(true);
    try {
      if (Notification.permission === "denied") throw new Error("denied");
      const perm = await Notification.requestPermission();
      if (perm !== "granted") throw new Error("denied");
      const cfg = await call<{ public_key?: string }>({ action: "config" });
      if (!cfg.public_key) throw new Error(cfg.error ?? "error");
      const reg = await navigator.serviceWorker.ready;
      const old = await reg.pushManager.getSubscription();
      const sub = old ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(cfg.public_key) }));
      const j = sub.toJSON();
      const r = await call({ action: "subscribe", property_id: propertyId, lang, trappa: normalizeTrappa(trappa), subscription: { endpoint: j.endpoint, keys: j.keys } });
      if (r.error) throw new Error(r.error);
      try { localStorage.setItem(`notiser-trappa-${propertyId}`, normalizeTrappa(trappa)); } catch { /* */ }
      setEndpoint(sub.endpoint);
    } catch (e) {
      setErr((e as Error).message === "denied" ? t.denied : t.error);
    } finally { setBusy(false); }
  };
  const disable = async () => {
    setErr(null); setInfo(null); setBusy(true);
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) { await call({ action: "unsubscribe", endpoint: sub.endpoint }); await sub.unsubscribe(); }
      setEndpoint(null);
    } catch { setErr(t.error); } finally { setBusy(false); }
  };
  const test = async () => {
    if (!endpoint) return;
    setErr(null); setInfo(null); setBusy(true);
    const r = await call({ action: "test", endpoint });
    setBusy(false);
    if (r.error) { setErr(t.error); if (/gått ut|hittades inte/.test(r.error)) setEndpoint(null); } else setInfo(t.testSent);
  };
  // Språk/trappa ändrade medan notiser är på → uppdatera prenumerationen.
  const resave = async () => {
    setBusy(true); setErr(null); setInfo(null);
    const reg = await navigator.serviceWorker.ready; const sub = await reg.pushManager.getSubscription();
    if (sub) { const j = sub.toJSON(); const r = await call({ action: "subscribe", property_id: propertyId, lang, trappa: normalizeTrappa(trappa), subscription: { endpoint: j.endpoint, keys: j.keys } }); if (r.error) setErr(t.error); else { setInfo(t.saved); void loadMessages(); } }
    setBusy(false);
  };

  const fmt = (s: string) => new Date(s).toLocaleString(lang === "sv" ? "sv-SE" : lang, { dateStyle: "medium", timeStyle: "short" });

  return (
    <div style={shellStyle} dir={dir}>
      <div style={{ width: "min(600px, 100%)", display: "flex", flexDirection: "column", alignItems: "center", padding: "24px 0", gap: 20, minWidth: 0 }}>
        <PublicBrand />
        <div style={cardStyle}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
            <h1 style={{ fontFamily: "Outfit, sans-serif", fontSize: 22, margin: 0, color: C.text }}>{t.title}</h1>
            <select aria-label={t.language} value={lang} onChange={(e) => setLang(e.target.value as Lang)} style={{ ...inputStyle, width: "auto", height: 36, fontSize: 14 }}>
              {LANGS.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
            </select>
          </div>
          <p style={{ margin: 0, color: C.secondary, lineHeight: 1.5 }}>{t.intro}</p>

          {!propertyId || (prop === null) ? <p style={{ color: C.error, margin: 0 }}>{t.error}</p> : endpoint ? (
            <div style={{ display: "grid", gap: 10 }}>
              <div style={{ background: C.accentBg, border: `1px solid ${C.accentBorder}`, borderRadius: 8, padding: 12, fontWeight: 600, color: "#2d6a24" }}>✓ {t.on}</div>
              <label style={{ fontSize: 13, color: C.secondary }}>{t.trappaLabel}
                <input inputMode="numeric" value={trappa} onChange={(e) => setTrappa(normalizeTrappa(e.target.value))} placeholder={t.trappaHint} style={{ ...inputStyle, marginTop: 4 }} />
              </label>
              <button style={btn("ghost", busy)} disabled={busy} onClick={resave}>{t.save}</button>
              <button style={btn("ghost", busy)} disabled={busy} onClick={test}>{t.test}</button>
              <button style={btn("ghost", busy)} disabled={busy} onClick={disable}>{t.disable}</button>
            </div>
          ) : env.old ? <p style={{ margin: 0, color: C.error }}>{t.iosOld}</p>
            : needsIosGuide ? (
              <div style={{ background: C.accentBg, border: `1px solid ${C.accentBorder}`, borderRadius: 8, padding: 14 }}>
                <strong>{t.iosTitle}</strong>
                <ol style={{ margin: "8px 0 0", paddingInlineStart: 22, lineHeight: 1.7 }}>{t.iosSteps.map((s, i) => <li key={i}>{s}</li>)}</ol>
              </div>
            ) : !supported ? <p style={{ margin: 0, color: C.error }}>{t.unsupported}</p> : (
              <div style={{ display: "grid", gap: 10 }}>
                <label style={{ fontSize: 13, color: C.secondary }}>{t.scope} — {t.trappaLabel}
                  <input inputMode="numeric" value={trappa} onChange={(e) => setTrappa(normalizeTrappa(e.target.value))} placeholder={t.trappaHint} style={{ ...inputStyle, marginTop: 4 }} />
                </label>
                <div style={{ fontSize: 12.5, color: C.secondary }}>{trappa ? "" : t.scopeAll}</div>
                <button style={btn("primary", busy)} disabled={busy} onClick={enable}>{busy ? t.enabling : t.enable}</button>
              </div>
            )}
          {err && <div role="alert" style={{ color: C.error, fontSize: 14 }}>{err}</div>}
          {info && <div style={{ color: "#2d6a24", fontSize: 14 }}>{info}</div>}
          <p style={{ margin: 0, fontSize: 12.5, color: C.secondary, lineHeight: 1.5 }}>{t.privacy}</p>
        </div>

        <div style={cardStyle}>
          <h2 style={{ fontFamily: "Outfit, sans-serif", fontSize: 18, margin: 0 }}>{t.recent}</h2>
          {messages.length === 0 ? <div style={{ color: C.secondary }}>{t.none}</div> : messages.map((m) => (
            <div key={m.id} style={{ borderTop: `1px solid ${C.border}`, paddingTop: 10, background: m.id === openMsg ? C.accentBg : undefined }}>
              <div style={{ fontWeight: 600 }}>{m.title}</div>
              <div style={{ whiteSpace: "pre-wrap", lineHeight: 1.5, margin: "4px 0" }}>{m.body}</div>
              {m.url && <a href={m.url} target="_blank" rel="noopener noreferrer" style={{ color: C.primary, wordBreak: "break-all" }}>{m.url}</a>}
              <div style={{ fontSize: 12, color: C.secondary }}>{fmt(m.created_at)}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
