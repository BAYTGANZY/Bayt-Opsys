import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/lib/auth";
import { Notice, P, btn, card, inp } from "@/components/personal/ui";
import { isMissingSmsTable, kr, stripOrgNr } from "@/lib/sms";

/**
 * SMS-underlag per förening och månad — bara admin. Antal SMS, delar, kostnad hos 46elks, vad föreningen debiteras
 * (pris per del × delar + månadsavgift) och marginal. Exporteras som CSV; fakturatexten kopieras till /fakturering.
 * Se CLAUDE.md, "SMS-utskick".
 */
export const Route = createFileRoute("/_authenticated/sms-underlag")({
  head: () => ({ meta: [{ title: "SMS-underlag — BAYT" }] }),
  component: SmsUnderlagPage,
});

type Usage = { property_id: string; kind: "utskick" | "verifiering"; sms_count: number; segments: number; cost_ore: number; price_ore: number; created_at: string };
type Setting = { property_id: string; enabled: boolean; price_per_segment_ore: number; monthly_fee_ore: number };
type Line = { property_id: string; name: string; sms: number; segments: number; cost: number; usage: number; fee: number; billed: number; margin: number; verif: number };

const monthKey = (iso: string) => iso.slice(0, 7);
const monthLabel = (k: string) => new Date(`${k}-01T12:00:00`).toLocaleDateString("sv-SE", { month: "long", year: "numeric" });

function SmsUnderlagPage() {
  const { profile } = useAuth();
  const isAdmin = profile?.role === "admin";
  const [month, setMonth] = useState("");

  const q = useQuery({
    queryKey: ["sms-underlag"], enabled: isAdmin,
    queryFn: async () => {
      const [u, s, p] = await Promise.all([
        supabase.from("sms_usage").select("property_id, kind, sms_count, segments, cost_ore, price_ore, created_at").order("created_at", { ascending: false }).limit(20000),
        supabase.from("sms_settings").select("property_id, enabled, price_per_segment_ore, monthly_fee_ore"),
        supabase.from("properties").select("id, name"),
      ]);
      if (u.error) throw u.error;
      return { usage: (u.data ?? []) as Usage[], settings: (s.data ?? []) as Setting[], props: (p.data ?? []) as Array<{ id: string; name: string }> };
    },
  });

  const thisMonth = new Date().toISOString().slice(0, 7);
  const months = useMemo(() => {
    const set = new Set<string>([thisMonth]);
    (q.data?.usage ?? []).forEach((u) => set.add(monthKey(u.created_at)));
    return [...set].sort().reverse();
  }, [q.data, thisMonth]);
  const sel = month || months[0] || thisMonth;

  const lines = useMemo<Line[]>(() => {
    if (!q.data) return [];
    const byProp = new Map<string, Line>();
    const nameOf = (id: string) => stripOrgNr(q.data.props.find((p) => p.id === id)?.name ?? id);
    const get = (id: string): Line => {
      let l = byProp.get(id);
      if (!l) { l = { property_id: id, name: nameOf(id), sms: 0, segments: 0, cost: 0, usage: 0, fee: 0, billed: 0, margin: 0, verif: 0 }; byProp.set(id, l); }
      return l;
    };
    for (const u of q.data.usage) {
      if (monthKey(u.created_at) !== sel) continue;
      const l = get(u.property_id);
      l.sms += u.sms_count; l.segments += u.segments; l.cost += u.cost_ore; l.usage += u.price_ore;
      if (u.kind === "verifiering") l.verif += u.sms_count;
    }
    // Månadsavgiften tas för månader med förbrukning, och för innevarande månad för föreningar där SMS är påslaget.
    for (const s of q.data.settings) {
      const hasUsage = byProp.has(s.property_id);
      if (hasUsage || (s.enabled && sel === thisMonth)) get(s.property_id).fee = s.monthly_fee_ore;
    }
    const out = [...byProp.values()];
    out.forEach((l) => { l.billed = l.usage + l.fee; l.margin = l.billed - l.cost; });
    return out.sort((a, b) => a.name.localeCompare(b.name, "sv"));
  }, [q.data, sel, thisMonth]);

  if (!isAdmin) return <div style={{ padding: 24 }}><Notice>SMS-underlaget är bara för admin.</Notice></div>;
  if (q.error && isMissingSmsTable(q.error)) return <div style={{ padding: 24, maxWidth: 720 }}><Notice>SMS är inte påslaget ännu. Kör <b>sms.sql</b> i Supabase.</Notice></div>;

  const tot = lines.reduce((a, l) => ({ sms: a.sms + l.sms, segments: a.segments + l.segments, cost: a.cost + l.cost, billed: a.billed + l.billed, margin: a.margin + l.margin }), { sms: 0, segments: 0, cost: 0, billed: 0, margin: 0 });
  const num = (ore: number) => (ore / 100).toFixed(2).replace(".", ",");

  const exportCsv = () => {
    const head = ["Månad", "Förening", "SMS", "varav verifieringskoder", "SMS-delar", "Kostnad 46elks (kr)", "Förbrukning debiteras (kr)", "Månadsavgift (kr)", "Att fakturera (kr)", "Marginal (kr)"];
    const rows = lines.map((l) => [sel, l.name, l.sms, l.verif, l.segments, num(l.cost), num(l.usage), num(l.fee), num(l.billed), num(l.margin)]);
    const csv = [head, ...rows].map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(";")).join("\r\n");
    const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = `sms-underlag-${sel}.csv`; a.click(); URL.revokeObjectURL(url);
  };
  const copyText = async (l: Line) => {
    const t = `SMS-utskick ${monthLabel(sel)} — ${l.name}: ${l.sms} SMS, ${l.segments} delar${l.fee ? " + månadsavgift" : ""}. Belopp exkl. moms: ${kr(l.billed)}`;
    await navigator.clipboard.writeText(t);
    toast.success("Fakturatexten är kopierad. Klistra in den som en rad i en ny faktura.");
  };

  return (
    <div style={{ padding: "20px 16px", maxWidth: 1000, margin: "0 auto", display: "grid", gap: 16 }}>
      <div style={{ display: "flex", gap: 10, alignItems: "flex-end", flexWrap: "wrap" }}>
        <div style={{ flex: 1, minWidth: 220 }}>
          <h1 style={{ fontFamily: "Outfit, sans-serif", fontSize: 26, fontWeight: 700, color: P.ink, margin: 0 }}>SMS-underlag</h1>
          <div style={{ color: P.muted, fontSize: 14 }}>Vad varje förening ska faktureras för SMS, och vad det kostat hos 46elks.</div>
        </div>
        <select value={sel} onChange={(e) => setMonth(e.target.value)} style={{ ...inp, width: "auto" }}>{months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}</select>
        <button type="button" style={btn()} onClick={exportCsv} disabled={lines.length === 0}>Exportera (CSV)</button>
        <a href="/fakturering" style={{ ...btn("primary"), display: "inline-flex", alignItems: "center", textDecoration: "none" }}>Till fakturering</a>
      </div>

      <div style={{ ...card, display: "flex", gap: 28, flexWrap: "wrap" }}>
        <Big label="SMS" value={String(tot.sms)} /><Big label="SMS-delar" value={String(tot.segments)} />
        <Big label="Kostnad 46elks" value={kr(tot.cost)} /><Big label="Att fakturera (exkl. moms)" value={kr(tot.billed)} /><Big label="Marginal" value={kr(tot.margin)} />
      </div>

      {q.isLoading && <div style={{ color: P.muted }}>Laddar …</div>}
      {!q.isLoading && lines.length === 0 && <div style={{ ...card, color: P.muted }}>Ingen SMS-förbrukning {monthLabel(sel)}.</div>}
      <div style={{ display: "grid", gap: 8 }}>
        {lines.map((l) => (
          <div key={l.property_id} style={{ ...card, display: "grid", gap: 6 }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
              <strong style={{ color: P.ink }}>{l.name}</strong>
              <button type="button" style={btn("ghost", true)} onClick={() => copyText(l)}>Kopiera fakturatext</button>
            </div>
            <div style={{ display: "flex", gap: 22, flexWrap: "wrap", fontSize: 14, color: P.ink }}>
              <span>{l.sms} SMS ({l.verif} koder)</span><span>{l.segments} delar</span>
              <span>Förbrukning {kr(l.usage)}</span><span>Månadsavgift {kr(l.fee)}</span>
              <span style={{ fontWeight: 700 }}>Att fakturera {kr(l.billed)}</span>
              <span style={{ color: P.muted }}>Kostnad 46elks {kr(l.cost)} · marginal {kr(l.margin)}</span>
            </div>
          </div>
        ))}
      </div>
      <div style={{ fontSize: 12.5, color: P.muted }}>Belopp är exkl. moms. Månadsavgiften räknas för månader med förbrukning och, för innevarande månad, för föreningar där SMS är påslaget. 46elks-kostnaden hämtas ur 46elks svar vid varje utskick; stäm av mot deras faktura.</div>
    </div>
  );
}

function Big({ label, value }: { label: string; value: string }) {
  return <div><div style={{ fontSize: 12, color: P.muted, textTransform: "uppercase", letterSpacing: "0.06em" }}>{label}</div><div style={{ fontFamily: "Outfit, sans-serif", fontSize: 22, fontWeight: 700, color: P.ink }}>{value}</div></div>;
}
