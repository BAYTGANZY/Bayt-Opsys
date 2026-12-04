import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/lib/auth";
import { useVisibleProperties } from "@/hooks/useVisibleProperties";
import { confirmDialog } from "@/components/ConfirmDialog";
import { isStaff } from "@/lib/permissions";
import { normalizeTrappa } from "@/lib/apartment-tokens";
import { LANGS, RTL, type Lang } from "@/lib/notiser-i18n";

/**
 * Webbnotiser till boende — styrelsen (och personal) skriver, edge-funktionen webpush skickar.
 * Sidan visar hur många mobiler som har notiser på (per förening, trappa och språk), förhandsvisning,
 * bekräftelse före utskick och historik. Se CLAUDE.md, "Webbnotiser".
 */
export const Route = createFileRoute("/_authenticated/notiser-admin")({
  head: () => ({ meta: [{ title: "Notiser — BAYT" }] }),
  component: NotiserAdminPage,
});

const INK = "#0D2B1E", GREEN = "#3D8A30", MUTED = "#6B7280", LINE = "#E3E7E2";
const MAX_TITLE = 50, MAX_BODY = 180;
const card: React.CSSProperties = { background: "#fff", border: `1px solid ${LINE}`, borderRadius: 12, padding: 18, display: "grid", gap: 12, minWidth: 0 };
const input: React.CSSProperties = { width: "100%", minWidth: 0, boxSizing: "border-box", height: 40, padding: "0 10px", border: `1px solid ${LINE}`, borderRadius: 8, fontSize: 15, fontFamily: "inherit" };
const label: React.CSSProperties = { fontSize: 12, fontWeight: 600, color: MUTED, textTransform: "uppercase", letterSpacing: "0.06em", display: "block", marginBottom: 4 };

type Sub = { trappa: string | null; lang: string };
type Hist = { id: string; trappa: string | null; title: string; body: string; sent_by_name: string | null; created_at: string; sent_count: number | null; failed_count: number | null };

function NotiserAdminPage() {
  const { profile } = useAuth();
  const { allowedIds } = useVisibleProperties();
  const qc = useQueryClient();
  const canUse = isStaff(profile?.role) || profile?.role === "styrelse";
  const [propertyId, setPropertyId] = useState("");
  const [trappa, setTrappa] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [url, setUrl] = useState("");
  const [tr, setTr] = useState<Record<string, { title: string; body: string }>>({});
  const [open, setOpen] = useState(false);

  const propsQ = useQuery({
    queryKey: ["notiser-properties", profile?.role],
    enabled: canUse,
    queryFn: async () => {
      const { data, error } = await supabase.from("properties").select("id, name").order("name");
      if (error) throw error;
      return (data ?? []) as Array<{ id: string; name: string }>;
    },
  });
  const properties = (propsQ.data ?? []).filter((p) => !allowedIds || allowedIds.has(p.id));
  const active = propertyId && properties.some((p) => p.id === propertyId) ? propertyId : properties[0]?.id ?? "";
  const name = properties.find((p) => p.id === active)?.name ?? "";
  const cleanTrappa = normalizeTrappa(trappa);

  const subsQ = useQuery({
    queryKey: ["notiser-subs", active],
    enabled: canUse && !!active,
    queryFn: async () => {
      const { data, error } = await supabase.from("push_subscriptions").select("trappa, lang").eq("property_id", active);
      if (error) return { rows: [] as Sub[], missing: true };
      return { rows: (data ?? []) as Sub[], missing: false };
    },
  });
  const histQ = useQuery({
    queryKey: ["notiser-hist", active],
    enabled: canUse && !!active,
    queryFn: async () => {
      const { data } = await supabase.from("push_messages").select("id, trappa, title, body, sent_by_name, created_at, sent_count, failed_count").eq("property_id", active).order("created_at", { ascending: false }).limit(30);
      return (data ?? []) as Hist[];
    },
  });

  const rows = subsQ.data?.rows ?? [];
  const target = cleanTrappa ? rows.filter((r) => r.trappa === cleanTrappa) : rows;
  const perLang = useMemo(() => { const m: Record<string, number> = {}; target.forEach((r) => { m[r.lang] = (m[r.lang] ?? 0) + 1; }); return m; }, [target]);
  const perTrappa = useMemo(() => { const m: Record<string, number> = {}; rows.forEach((r) => { const k = r.trappa ?? ""; m[k] = (m[k] ?? 0) + 1; }); return m; }, [rows]);

  const send = useMutation({
    mutationFn: async () => {
      const translations: Record<string, { title: string; body: string }> = {};
      Object.entries(tr).forEach(([l, v]) => { if (v.title.trim() && v.body.trim()) translations[l] = v; });
      const { data, error } = await supabase.functions.invoke("webpush", { body: { action: "send", property_id: active, trappa: cleanTrappa, title, body, url, translations } });
      if (error) {
        let msg = "Utskicket misslyckades.";
        try { const j = await (error as { context?: Response }).context?.json(); if (j?.error) msg = String(j.error); } catch { /* */ }
        throw new Error(msg);
      }
      return data as { sent: number; failed: number };
    },
    onSuccess: (r) => {
      toast.success(`Skickat till ${r.sent} mobiler${r.failed ? `, ${r.failed} nådde inte fram` : ""}.`);
      setTitle(""); setBody(""); setUrl(""); setTr({});
      qc.invalidateQueries({ queryKey: ["notiser-hist", active] });
      qc.invalidateQueries({ queryKey: ["notiser-subs", active] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (!canUse) return <div style={{ padding: 24 }}>Du har inte behörighet till den här sidan.</div>;

  const onSend = async () => {
    if (title.trim().length < 2 || body.trim().length < 2) return toast.error("Skriv både rubrik och text.");
    if (url.trim() && !/^https:\/\//i.test(url.trim())) return toast.error("Länken måste börja med https://");
    if (target.length === 0) return toast.error("Inga mobiler har slagit på notiser här än.");
    const ok = await confirmDialog({ title: `Skicka till ${target.length} mobiler?`, message: `”${title}” skickas till ${cleanTrappa ? `trappa ${cleanTrappa} i ` : ""}${name}. Det går inte att ta tillbaka.`, confirmLabel: "Skicka" });
    if (ok) send.mutate();
  };
  const copyLink = async () => {
    await navigator.clipboard.writeText(`${window.location.origin}/notiser?forening=${active}`);
    toast.success("Länken är kopierad.");
  };

  return (
    <div style={{ maxWidth: 820, margin: "0 auto", padding: "16px 4px 60px", display: "grid", gap: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
        <h1 style={{ fontFamily: "Outfit, sans-serif", fontSize: 24, color: INK, margin: 0 }}>Notiser till boende</h1>
        <button type="button" onClick={copyLink} disabled={!active} style={{ height: 38, padding: "0 14px", borderRadius: 8, border: `1px solid ${LINE}`, background: "#fff", cursor: "pointer", fontWeight: 600 }}>Kopiera länk till notissidan</button>
      </div>

      {subsQ.data?.missing && <div style={{ ...card, background: "#FCEFD0", borderColor: "#E0A93B" }}>Tabellerna för notiser finns inte än. Kör SQL-filen webpush.sql i Supabase.</div>}

      <div style={card}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12 }}>
          <div><span style={label}>Förening</span>
            <select value={active} onChange={(e) => setPropertyId(e.target.value)} style={input}>{properties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
          <div><span style={label}>Trappa (valfritt)</span>
            <input inputMode="numeric" value={trappa} onChange={(e) => setTrappa(normalizeTrappa(e.target.value))} placeholder="Tom = hela föreningen" style={input} /></div>
        </div>
        <div style={{ color: INK, fontWeight: 600 }}>
          {rows.length} mobiler har notiser påslagna i {name || "föreningen"}
          {cleanTrappa ? ` · ${perTrappa[cleanTrappa] ?? 0} i trappa ${cleanTrappa}` : ""}
        </div>
        {Object.keys(perTrappa).length > 1 && (
          <div style={{ fontSize: 13, color: MUTED }}>Per trappa: {Object.entries(perTrappa).sort().map(([k, n]) => `${k || "alla"}: ${n}`).join(" · ")}</div>
        )}
      </div>

      <div style={card}>
        <div><span style={label}>Rubrik ({title.length}/{MAX_TITLE})</span>
          <input value={title} maxLength={MAX_TITLE} onChange={(e) => setTitle(e.target.value)} style={input} /></div>
        <div><span style={label}>Text ({body.length}/{MAX_BODY})</span>
          <textarea value={body} maxLength={MAX_BODY} rows={4} onChange={(e) => setBody(e.target.value)} style={{ ...input, height: "auto", padding: 10, resize: "vertical" }} /></div>
        <div><span style={label}>Länk (valfritt, https://)</span>
          <input value={url} onChange={(e) => setUrl(e.target.value)} style={input} /></div>

        <button type="button" onClick={() => setOpen(!open)} style={{ textAlign: "left", background: "none", border: "none", color: GREEN, fontWeight: 600, cursor: "pointer", padding: 0 }}>
          {open ? "▾" : "▸"} Översättningar (valfritt — annars får alla svenska)
        </button>
        {open && LANGS.filter((l) => l.code !== "sv").map((l) => {
          const v = tr[l.code] ?? { title: "", body: "" };
          const set = (p: Partial<typeof v>) => setTr({ ...tr, [l.code]: { ...v, ...p } });
          return (
            <div key={l.code} style={{ borderTop: `1px solid ${LINE}`, paddingTop: 10, display: "grid", gap: 6 }}>
              <strong>{l.name} <span style={{ color: MUTED, fontWeight: 400 }}>· {perLang[l.code] ?? 0} mobiler</span></strong>
              <input dir={RTL.has(l.code as Lang) ? "rtl" : "ltr"} value={v.title} maxLength={MAX_TITLE} placeholder="Rubrik" onChange={(e) => set({ title: e.target.value })} style={input} />
              <textarea dir={RTL.has(l.code as Lang) ? "rtl" : "ltr"} value={v.body} maxLength={MAX_BODY} rows={2} placeholder="Text" onChange={(e) => set({ body: e.target.value })} style={{ ...input, height: "auto", padding: 10 }} />
            </div>
          );
        })}
        {Object.keys(perLang).length > 0 && <div style={{ fontSize: 13, color: MUTED }}>Språk bland mottagarna: {Object.entries(perLang).map(([k, n]) => `${LANGS.find((l) => l.code === k)?.name ?? k}: ${n}`).join(" · ")}</div>}

        <div style={{ background: "#F3F4F6", borderRadius: 14, padding: 14, maxWidth: 360 }}>
          <div style={{ fontSize: 11, color: MUTED, marginBottom: 6 }}>Så ser den ut på mobilen</div>
          <div style={{ background: "#fff", borderRadius: 12, padding: 12, boxShadow: "0 1px 4px rgba(0,0,0,.12)" }}>
            <div style={{ fontSize: 11, color: MUTED }}>{name || "Förening"} · nu</div>
            <div style={{ fontWeight: 700 }}>{title || "Rubrik"}</div>
            <div style={{ fontSize: 14 }}>{body || "Texten visas här."}</div>
          </div>
        </div>
        <button type="button" disabled={send.isPending} onClick={onSend} style={{ height: 46, borderRadius: 8, border: "none", background: GREEN, color: "#fff", fontWeight: 700, fontSize: 16, cursor: "pointer", opacity: send.isPending ? 0.6 : 1 }}>
          {send.isPending ? "Skickar…" : `Skicka till ${target.length} mobiler`}
        </button>
      </div>

      <div style={card}>
        <h2 style={{ fontFamily: "Outfit, sans-serif", fontSize: 18, margin: 0, color: INK }}>Skickade notiser</h2>
        {(histQ.data ?? []).length === 0 ? <div style={{ color: MUTED }}>Inget har skickats än.</div> : (histQ.data ?? []).map((h) => (
          <div key={h.id} style={{ borderTop: `1px solid ${LINE}`, paddingTop: 10 }}>
            <div style={{ fontWeight: 600 }}>{h.title}{h.trappa ? ` · trappa ${h.trappa}` : ""}</div>
            <div style={{ fontSize: 14 }}>{h.body}</div>
            <div style={{ fontSize: 12, color: MUTED }}>{new Date(h.created_at).toLocaleString("sv-SE")} · {h.sent_by_name ?? "okänd"} · nådde {h.sent_count ?? 0}{h.failed_count ? `, ${h.failed_count} misslyckades` : ""}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
