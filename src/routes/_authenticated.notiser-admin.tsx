import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/lib/auth";
import { useVisibleProperties } from "@/hooks/useVisibleProperties";
import { confirmDialog } from "@/components/ConfirmDialog";
import { isStaff } from "@/lib/permissions";
import { normalizeTrappa } from "@/lib/apartment-tokens";
import { LANGS, RTL, type Lang } from "@/lib/notiser-i18n";
import { MAX_SEGMENTS, SENDER_RE, isMissingSmsTable, kr, normalizePhone, smsCall, smsSegments, smsTextFor, stripOrgNr } from "@/lib/sms";

/**
 * SMS till boende — personal och styrelse skriver, edge-funktionen sms skickar via 46elks.
 * Sidan visar mottagare (maskerade nummer), segment- och prisberäkning före utskick, bekräftelse, historik
 * och manuell tillägg av nummer. Pris och på/av ställs av admin per förening. Se CLAUDE.md, "SMS-utskick".
 */
export const Route = createFileRoute("/_authenticated/notiser-admin")({
  head: () => ({ meta: [{ title: "SMS — BAYT" }] }),
  component: NotiserAdminPage,
});

const INK = "#0D2B1E", GREEN = "#3D8A30", MUTED = "#6B7280", LINE = "#E3E7E2", AMBER = "#92400E", AMBER_BG = "#FCEFD0";
const card: React.CSSProperties = { background: "#fff", border: `1px solid ${LINE}`, borderRadius: 12, padding: 18, display: "grid", gap: 12, minWidth: 0 };
const input: React.CSSProperties = { width: "100%", minWidth: 0, boxSizing: "border-box", height: 40, padding: "0 10px", border: `1px solid ${LINE}`, borderRadius: 8, fontSize: 15, fontFamily: "inherit" };
const label: React.CSSProperties = { fontSize: 12, fontWeight: 600, color: MUTED, textTransform: "uppercase", letterSpacing: "0.06em", display: "block", marginBottom: 4 };
const ghost: React.CSSProperties = { height: 38, padding: "0 14px", borderRadius: 8, border: `1px solid ${LINE}`, background: "#fff", cursor: "pointer", fontWeight: 600, fontFamily: "inherit" };
const primary: React.CSSProperties = { height: 46, borderRadius: 8, border: "none", background: GREEN, color: "#fff", fontWeight: 700, fontSize: 16, cursor: "pointer", fontFamily: "inherit" };

type Sub = { id: string; phone_masked: string; trappa: string | null; lang: string; status: string; source: string; created_at: string };
type Hist = { id: string; trappa: string | null; body: string; sent_by_name: string | null; created_at: string; recipients: number; sent_count: number; failed_count: number; queued: number; segments_total: number; price_ore: number; cost_ore: number | null };
type Settings = { enabled: boolean; price_per_segment_ore: number; monthly_fee_ore: number; sender_name: string | null };

const call = <T = Record<string, unknown>,>(body: Record<string, unknown>) => smsCall<T>((b) => supabase.functions.invoke("sms", { body: b }), body);

function NotiserAdminPage() {
  const { profile } = useAuth();
  const { allowedIds } = useVisibleProperties();
  const qc = useQueryClient();
  const role = profile?.role;
  const isAdmin = role === "admin";
  const canUse = isStaff(role) || role === "styrelse";
  const [propertyId, setPropertyId] = useState("");
  const [trappa, setTrappa] = useState("");
  const [text, setText] = useState("");
  const [tr, setTr] = useState<Record<string, string>>({});
  const [open, setOpen] = useState(false);

  const propsQ = useQuery({
    queryKey: ["sms-properties", role], enabled: canUse,
    queryFn: async () => {
      const { data, error } = await supabase.from("properties").select("id, name").order("name");
      if (error) throw error;
      return (data ?? []) as Array<{ id: string; name: string }>;
    },
  });
  const properties = (propsQ.data ?? []).filter((p) => !allowedIds || allowedIds.has(p.id));
  const active = propertyId && properties.some((p) => p.id === propertyId) ? propertyId : properties[0]?.id ?? "";
  const name = stripOrgNr(properties.find((p) => p.id === active)?.name ?? "");
  const cleanTrappa = normalizeTrappa(trappa);

  const settingsQ = useQuery({
    queryKey: ["sms-settings", active], enabled: canUse && !!active,
    queryFn: async () => {
      const { data, error } = await supabase.from("sms_settings").select("enabled, price_per_segment_ore, monthly_fee_ore, sender_name").eq("property_id", active).maybeSingle();
      if (error) return { row: null as Settings | null, missing: isMissingSmsTable(error) };
      return { row: (data ?? null) as Settings | null, missing: false };
    },
  });
  const subsQ = useQuery({
    queryKey: ["sms-subs", active], enabled: canUse && !!active, refetchInterval: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("sms_subscribers_masked", { p_property: active });
      if (error) return { rows: [] as Sub[], missing: isMissingSmsTable(error) };
      return { rows: (data ?? []) as Sub[], missing: false };
    },
  });
  const histQ = useQuery({
    queryKey: ["sms-hist", active], enabled: canUse && !!active, refetchInterval: (q) => ((q.state.data as Hist[] | undefined) ?? []).some((h) => h.queued > 0) ? 20_000 : false,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("sms_history", { p_property: active, p_limit: 50 });
      if (error) return [] as Hist[];
      return (data ?? []) as Hist[];
    },
  });

  const settings = settingsQ.data?.row ?? null;
  const missing = settingsQ.data?.missing || subsQ.data?.missing;
  const enabled = !!settings?.enabled && SENDER_RE.test(settings?.sender_name ?? "");
  const price = settings?.price_per_segment_ore ?? 0;
  const activeSubs = (subsQ.data?.rows ?? []).filter((s) => s.status === "active");
  const target = cleanTrappa ? activeSubs.filter((r) => r.trappa === cleanTrappa) : activeSubs;
  const perLang = useMemo(() => { const m: Record<string, number> = {}; target.forEach((r) => { m[r.lang] = (m[r.lang] ?? 0) + 1; }); return m; }, [target]);
  const perTrappa = useMemo(() => { const m: Record<string, number> = {}; activeSubs.forEach((r) => { const k = r.trappa ?? ""; m[k] = (m[k] ?? 0) + 1; }); return m; }, [activeSubs]);

  // Samma beräkning som funktionen gör vid utskick: varje mottagare får sitt språk (annars svenska) + avsluta-länk.
  const calc = useMemo(() => {
    let segs = 0, over = false;
    const unicodeLangs: string[] = [];
    const seen = new Set<string>();
    const perMsg: Record<string, number> = {};
    for (const r of target) {
      const l = (tr[r.lang]?.trim() ? r.lang : "sv") as Lang;
      const body = l === "sv" ? text : tr[l];
      const { segments, unicode } = smsSegments(smsTextFor(body, l));
      segs += segments; perMsg[l] = segments;
      if (segments > MAX_SEGMENTS) over = true;
      if (unicode && !seen.has(l)) { seen.add(l); unicodeLangs.push(LANGS.find((x) => x.code === l)?.name ?? l); }
    }
    return { segs, over, unicodeLangs, perMsg };
  }, [target, text, tr]);
  const svSeg = smsSegments(smsTextFor(text, "sv"));
  const allSame = new Set(Object.values(calc.perMsg)).size <= 1;
  const costOre = calc.segs * price;
  const priceLine = target.length === 0 ? "" : allSame
    ? `${target.length} mottagare × ${Object.values(calc.perMsg)[0] ?? svSeg.segments} del × ${kr(price)} = ${kr(costOre)}`
    : `${target.length} mottagare, ${calc.segs} delar totalt × ${kr(price)} = ${kr(costOre)}`;

  const [pollId, setPollId] = useState<string | null>(null);
  useEffect(() => {
    if (!pollId) return;
    const h = setInterval(async () => {
      const r = await call<{ queued?: number }>({ action: "drain", message_id: pollId });
      qc.invalidateQueries({ queryKey: ["sms-hist", active] });
      if (r.error || !r.queued) { clearInterval(h); setPollId(null); }
    }, 25_000);
    return () => clearInterval(h);
  }, [pollId, active, qc]);

  const send = useMutation({
    mutationFn: async () => {
      const translations: Record<string, string> = {};
      Object.entries(tr).forEach(([l, v]) => { if (v.trim()) translations[l] = v; });
      const r = await call<{ id: string; recipients: number; queued: number }>({ action: "send", property_id: active, trappa: cleanTrappa, body: text, translations });
      if (r.error) throw new Error(r.error === "error" ? "Utskicket misslyckades." : r.error);
      return r;
    },
    onSuccess: (r) => {
      toast.success(r.queued > 0 ? `Skickar till ${r.recipients} mottagare. ${r.queued} köas (högst 80 SMS per minut).` : `Skickat till ${r.recipients} mottagare.`);
      setText(""); setTr({});
      if (r.queued > 0) setPollId(r.id);
      qc.invalidateQueries({ queryKey: ["sms-hist", active] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const [mPhone, setMPhone] = useState(""), [mTrappa, setMTrappa] = useState(""), [mLang, setMLang] = useState<Lang>("sv"), [mNote, setMNote] = useState("");
  const addManual = useMutation({
    mutationFn: async () => {
      const r = await call({ action: "add_manual", property_id: active, phone: mPhone, trappa: normalizeTrappa(mTrappa), lang: mLang, consent_note: mNote });
      if (r.error) throw new Error(r.error === "error" ? "Det gick inte att lägga till numret." : r.error);
    },
    onSuccess: () => { toast.success("Numret är tillagt."); setMPhone(""); setMTrappa(""); setMNote(""); qc.invalidateQueries({ queryKey: ["sms-subs", active] }); },
    onError: (e: Error) => toast.error(e.message),
  });
  const stopSub = useMutation({
    mutationFn: async (id: string) => { const r = await call({ action: "stop_subscriber", id }); if (r.error) throw new Error(r.error === "error" ? "Det gick inte att ta bort numret." : r.error); },
    onSuccess: () => { toast.success("Numret är avslutat."); qc.invalidateQueries({ queryKey: ["sms-subs", active] }); },
    onError: (e: Error) => toast.error(e.message),
  });

  if (!canUse) return <div style={{ padding: 24 }}>Du har inte behörighet till den här sidan.</div>;

  const onSend = async () => {
    if (text.trim().length < 2) return toast.error("Skriv ett meddelande.");
    if (!enabled) return toast.error("SMS är inte aktiverat för den här föreningen.");
    if (target.length === 0) return toast.error("Inga mottagare har SMS påslaget här än.");
    if (calc.over) return toast.error(`Meddelandet blir för långt (högst ${MAX_SEGMENTS} delar per mottagare). Korta ner texten.`);
    const ok = await confirmDialog({
      title: `Skicka SMS till ${target.length} mottagare?`,
      message: `Skickas till ${cleanTrappa ? `trappa ${cleanTrappa} i ` : ""}${name}. ${priceLine}. Det går inte att ta tillbaka.`,
      confirmLabel: "Skicka SMS",
    });
    if (ok) send.mutate();
  };
  const copyLink = async () => { await navigator.clipboard.writeText(`${window.location.origin}/notiser?forening=${active}`); toast.success("Länken är kopierad."); };

  return (
    <div style={{ maxWidth: 820, margin: "0 auto", padding: "16px 4px 60px", display: "grid", gap: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
        <h1 style={{ fontFamily: "Outfit, sans-serif", fontSize: 24, color: INK, margin: 0 }}>SMS till boende</h1>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {isAdmin && <a href="/sms-underlag" style={{ ...ghost, display: "inline-flex", alignItems: "center", textDecoration: "none", color: INK }}>SMS-underlag (fakturering)</a>}
          <button type="button" onClick={copyLink} disabled={!active} style={ghost}>Kopiera länk till anmälan</button>
        </div>
      </div>

      {missing && <div style={{ ...card, background: AMBER_BG, borderColor: "#E0A93B" }}>Tabellerna för SMS finns inte än. Kör SQL-filen sms.sql i Supabase.</div>}

      <div style={card}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12 }}>
          <div><span style={label}>Förening</span>
            <select value={active} onChange={(e) => setPropertyId(e.target.value)} style={input}>{properties.map((p) => <option key={p.id} value={p.id}>{stripOrgNr(p.name)}</option>)}</select></div>
          <div><span style={label}>Trappa (valfritt)</span>
            <input inputMode="numeric" value={trappa} onChange={(e) => setTrappa(normalizeTrappa(e.target.value))} placeholder="Tom = hela föreningen" style={input} /></div>
        </div>
        <div style={{ color: INK, fontWeight: 600 }}>
          {activeSubs.length} nummer har SMS påslaget i {name || "föreningen"}
          {cleanTrappa ? ` · ${perTrappa[cleanTrappa] ?? 0} i trappa ${cleanTrappa}` : ""}
        </div>
        {Object.keys(perTrappa).length > 1 && <div style={{ fontSize: 13, color: MUTED }}>Per trappa: {Object.entries(perTrappa).sort().map(([k, n]) => `${k || "alla"}: ${n}`).join(" · ")}</div>}
        {settingsQ.data && !enabled && !missing && (
          <div style={{ background: AMBER_BG, border: "1px solid #E0A93B", color: AMBER, borderRadius: 8, padding: 10, fontSize: 14 }}>
            SMS är inte aktiverat för den här föreningen än{isAdmin ? " — slå på det under Inställningar nedan." : ". Kontakta BAYT för att aktivera det."}
          </div>
        )}
      </div>

      <div style={card}>
        <div><span style={label}>Meddelande ({text.length} tecken)</span>
          <textarea value={text} maxLength={600} rows={4} onChange={(e) => setText(e.target.value)} style={{ ...input, height: "auto", padding: 10, resize: "vertical" }} /></div>
        <div style={{ fontSize: 13, color: MUTED }}>
          Varje SMS får en avslutalänk sist. På svenska blir det <b>{svSeg.segments} del{svSeg.segments === 1 ? "" : "ar"}</b> per mottagare{svSeg.unicode ? " (innehåller tecken som gör SMS:et dyrare, t.ex. emoji)" : ""}. En SMS-del rymmer 160 tecken (längre texter delas i 153), eller 70 (67) med arabiska tecken.
        </div>

        <button type="button" onClick={() => setOpen(!open)} style={{ textAlign: "left", background: "none", border: "none", color: GREEN, fontWeight: 600, cursor: "pointer", padding: 0 }}>
          {open ? "▾" : "▸"} Översättningar (valfritt — annars får alla svenska)
        </button>
        {open && LANGS.filter((l) => l.code !== "sv").map((l) => {
          const v = tr[l.code] ?? "";
          const seg = v ? smsSegments(smsTextFor(v, l.code)) : null;
          return (
            <div key={l.code} style={{ borderTop: `1px solid ${LINE}`, paddingTop: 10, display: "grid", gap: 6 }}>
              <strong>{l.name} <span style={{ color: MUTED, fontWeight: 400 }}>· {perLang[l.code] ?? 0} mottagare{seg ? ` · ${seg.segments} del${seg.segments === 1 ? "" : "ar"}` : ""}</span></strong>
              <textarea dir={RTL.has(l.code) ? "rtl" : "ltr"} value={v} maxLength={600} rows={2} onChange={(e) => setTr({ ...tr, [l.code]: e.target.value })} style={{ ...input, height: "auto", padding: 10 }} />
              {seg?.unicode && <div style={{ fontSize: 12.5, color: AMBER }}>Det här språket använder tecken som ger fler SMS-delar (högst 70 tecken per del).</div>}
            </div>
          );
        })}
        {Object.keys(perLang).length > 0 && <div style={{ fontSize: 13, color: MUTED }}>Språk bland mottagarna: {Object.entries(perLang).map(([k, n]) => `${LANGS.find((l) => l.code === k)?.name ?? k}: ${n}${tr[k]?.trim() || k === "sv" ? "" : " (får svenska — ingen översättning)"}`).join(" · ")}</div>}
        {calc.unicodeLangs.length > 0 && <div style={{ fontSize: 13, color: AMBER, background: AMBER_BG, borderRadius: 8, padding: 8 }}>Obs: {calc.unicodeLangs.join(", ")} skickas med arabiska/andra tecken och blir fler SMS-delar — det syns i priset nedan.</div>}
        {calc.over && <div style={{ fontSize: 13, color: "#B42318" }}>Ett eller flera språk blir längre än {MAX_SEGMENTS} SMS-delar. Korta ner texten.</div>}

        <div style={{ background: "#F3F9F1", border: "1px solid #CFE7C6", borderRadius: 10, padding: 12, fontWeight: 600, color: INK }}>
          {target.length === 0 ? "Ingen mottagare ännu." : priceLine}
          {price === 0 && target.length > 0 && <div style={{ fontWeight: 400, fontSize: 12.5, color: MUTED }}>Pris per SMS-del är inte inlagt för föreningen.</div>}
        </div>
        <button type="button" disabled={send.isPending || !enabled} onClick={onSend} style={{ ...primary, opacity: send.isPending || !enabled ? 0.6 : 1 }}>
          {send.isPending ? "Skickar…" : `Skicka SMS till ${target.length} mottagare`}
        </button>
      </div>

      <div style={card}>
        <h2 style={{ fontFamily: "Outfit, sans-serif", fontSize: 18, margin: 0, color: INK }}>Lägg till nummer manuellt</h2>
        <div style={{ fontSize: 13, color: MUTED }}>För boende som inte har smartphone eller inte kan anmäla sig själva. Numret blir aktivt direkt och skickas ingen kod till — så du måste ha fått samtycke, muntligt eller skriftligt, och skriva det nedan.</div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 10 }}>
          <div><span style={label}>Mobilnummer</span><input type="tel" value={mPhone} onChange={(e) => setMPhone(e.target.value)} placeholder="070 123 45 67" style={input} /></div>
          <div><span style={label}>Trappa (valfritt)</span><input inputMode="numeric" value={mTrappa} onChange={(e) => setMTrappa(normalizeTrappa(e.target.value))} style={input} /></div>
          <div><span style={label}>Språk</span><select value={mLang} onChange={(e) => setMLang(e.target.value as Lang)} style={input}>{LANGS.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}</select></div>
        </div>
        <div><span style={label}>Hur lämnades samtycket? (krävs)</span><input value={mNote} onChange={(e) => setMNote(e.target.value)} placeholder="T.ex. muntligt vid årsstämman 3 dec, eller skriftligt på lista" style={input} /></div>
        <button type="button" disabled={addManual.isPending || !normalizePhone(mPhone) || mNote.trim().length < 3} onClick={() => addManual.mutate()} style={{ ...ghost, opacity: addManual.isPending || !normalizePhone(mPhone) || mNote.trim().length < 3 ? 0.5 : 1, justifySelf: "start" }}>
          {addManual.isPending ? "Lägger till…" : "Lägg till nummer"}
        </button>
        {(subsQ.data?.rows ?? []).filter((s) => s.status === "active").length > 0 && (
          <details>
            <summary style={{ cursor: "pointer", color: GREEN, fontWeight: 600 }}>Registrerade nummer ({activeSubs.length}, maskerade)</summary>
            <div style={{ display: "grid", gap: 4, marginTop: 8, fontSize: 14 }}>
              {activeSubs.map((s) => (
                <div key={s.id} style={{ display: "flex", justifyContent: "space-between", gap: 10, borderTop: `1px solid ${LINE}`, paddingTop: 4 }}>
                  <span dir="ltr">{s.phone_masked}{s.trappa ? ` · trappa ${s.trappa}` : ""} · {LANGS.find((l) => l.code === s.lang)?.name ?? s.lang} · {s.source === "styrelsen" ? "inlagt av styrelsen" : "egen anmälan"}</span>
                  {s.source === "styrelsen" && <button type="button" onClick={async () => { if (await confirmDialog({ title: "Ta bort numret?", message: "Numret får inga fler SMS.", confirmLabel: "Ta bort" })) stopSub.mutate(s.id); }} style={{ background: "none", border: "none", color: "#B42318", cursor: "pointer" }}>Ta bort</button>}
                </div>
              ))}
            </div>
          </details>
        )}
      </div>

      <div style={card}>
        <h2 style={{ fontFamily: "Outfit, sans-serif", fontSize: 18, margin: 0, color: INK }}>Skickade SMS</h2>
        {(histQ.data ?? []).length === 0 ? <div style={{ color: MUTED }}>Inget har skickats än.</div> : (histQ.data ?? []).map((h) => (
          <div key={h.id} style={{ borderTop: `1px solid ${LINE}`, paddingTop: 10 }}>
            <div style={{ fontSize: 14, whiteSpace: "pre-wrap" }}>{h.body}{h.trappa ? ` (trappa ${h.trappa})` : ""}</div>
            <div style={{ fontSize: 12, color: MUTED }}>
              {new Date(h.created_at).toLocaleString("sv-SE")} · {h.sent_by_name ?? "okänd"} · {h.sent_count} av {h.recipients} skickade
              {h.failed_count ? `, ${h.failed_count} misslyckades` : ""}{h.queued ? `, ${h.queued} köade` : ""} · {h.segments_total} delar · kostnad {kr(h.price_ore)}
              {isAdmin && h.cost_ore != null ? ` (inköp ${kr(h.cost_ore)})` : ""}
            </div>
          </div>
        ))}
      </div>

      {isAdmin && active && <SettingsCard key={active} propertyId={active} settings={settings} name={name} onSaved={() => qc.invalidateQueries({ queryKey: ["sms-settings", active] })} />}
    </div>
  );
}

function SettingsCard({ propertyId, settings, name, onSaved }: { propertyId: string; settings: Settings | null; name: string; onSaved: () => void }) {
  const [enabled, setEnabled] = useState(settings?.enabled ?? false);
  const [price, setPrice] = useState(settings ? String(settings.price_per_segment_ore / 100).replace(".", ",") : "0,00");
  const [fee, setFee] = useState(settings ? String(settings.monthly_fee_ore / 100).replace(".", ",") : "0,00");
  const [sender, setSender] = useState(settings?.sender_name ?? "");
  useEffect(() => {
    setEnabled(settings?.enabled ?? false);
    setPrice(settings ? String(settings.price_per_segment_ore / 100).replace(".", ",") : "0,00");
    setFee(settings ? String(settings.monthly_fee_ore / 100).replace(".", ",") : "0,00");
    setSender(settings?.sender_name ?? "");
  }, [settings]);
  const toOre = (s: string) => Math.max(0, Math.round(parseFloat(s.replace(",", ".").replace(/\s/g, "")) * 100) || 0);
  const save = useMutation({
    mutationFn: async () => {
      if (sender && !SENDER_RE.test(sender)) throw new Error("Avsändarnamn: 3–11 tecken, bara bokstäver A–Z och siffror (inga å, ä, ö eller mellanslag).");
      if (enabled && !SENDER_RE.test(sender)) throw new Error("Ange ett avsändarnamn innan SMS slås på.");
      const { data, error } = await supabase.from("sms_settings").upsert({ property_id: propertyId, enabled, price_per_segment_ore: toOre(price), monthly_fee_ore: toOre(fee), sender_name: sender || null, updated_at: new Date().toISOString() }, { onConflict: "property_id" }).select("property_id");
      if (error) throw error;
      if (!data?.length) throw new Error("Det gick inte att spara (inga rader ändrades).");
    },
    onSuccess: () => { toast.success("Inställningarna är sparade."); onSaved(); },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <div style={card}>
      <h2 style={{ fontFamily: "Outfit, sans-serif", fontSize: 18, margin: 0, color: INK }}>Inställningar för SMS — {name} <span style={{ fontSize: 12, color: MUTED, fontWeight: 400 }}>(bara admin)</span></h2>
      <label style={{ display: "flex", gap: 10, alignItems: "center", fontWeight: 600 }}>
        <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} style={{ width: 20, height: 20 }} /> SMS är påslaget för föreningen (betaltjänst)
      </label>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 10 }}>
        <div><span style={label}>Pris per SMS-del (kr)</span><input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" style={input} /></div>
        <div><span style={label}>Månadsavgift (kr)</span><input value={fee} onChange={(e) => setFee(e.target.value)} inputMode="decimal" style={input} /></div>
        <div><span style={label}>Avsändarnamn (max 11)</span><input value={sender} maxLength={11} onChange={(e) => setSender(e.target.value.replace(/[^A-Za-z0-9]/g, ""))} placeholder="BrfRTB" style={input} /></div>
      </div>
      <div style={{ fontSize: 12.5, color: MUTED }}>Priset debiteras för varje SMS-del, inklusive verifieringskoder. Avsändarnamnet visas som avsändare i mottagarens mobil.</div>
      <button type="button" disabled={save.isPending} onClick={() => save.mutate()} style={{ ...ghost, justifySelf: "start" }}>{save.isPending ? "Sparar…" : "Spara inställningar"}</button>
    </div>
  );
}
