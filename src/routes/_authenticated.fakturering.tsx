import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/lib/auth";
import { FakturaEditor } from "@/components/FakturaEditor";
import { Chip, Field, Notice, P, btn, card, grid, inp } from "@/components/personal/ui";
import { type Invoice, type InvoiceSettings, invoiceError, invoiceLabel, isMissingInvoiceTable, kr } from "@/lib/fakturering";

/** /fakturering — egna fakturor (ersätter Billflip). Bara admin. Se CLAUDE.md, "Fakturering". */
export const Route = createFileRoute("/_authenticated/fakturering")({
  head: () => ({ meta: [{ title: "Fakturering — BAYT" }] }),
  component: FaktureringPage,
});

function FaktureringPage() {
  const { profile } = useAuth();
  const isAdmin = profile?.role === "admin";
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [showSettings, setShowSettings] = useState(false);

  const settingsQ = useQuery({
    queryKey: ["invoice-settings"], enabled: isAdmin,
    queryFn: async () => { const { data, error } = await supabase.from("invoice_settings").select("*").eq("id", 1).maybeSingle(); if (error) throw error; return (data ?? null) as InvoiceSettings | null; },
  });
  const listQ = useQuery({
    queryKey: ["invoices"], enabled: isAdmin,
    queryFn: async () => { const { data, error } = await supabase.from("invoices").select("*").order("created_at", { ascending: false }).limit(500); if (error) throw error; return (data ?? []) as Invoice[]; },
  });

  if (!isAdmin) return <div style={{ padding: 24 }}><Notice>Fakturering är bara för admin.</Notice></div>;
  if (listQ.error && isMissingInvoiceTable(listQ.error)) return <div style={{ padding: 24, maxWidth: 720 }}><Notice>Faktureringen är inte påslagen ännu. Kör <b>fakturering.sql</b> i Supabase (efter tidrapport-avtal.sql).</Notice></div>;

  const list = listQ.data ?? [];
  const issued = list.filter((i) => i.status === "utfardad");
  const unpaidSum = issued.filter((i) => i.kind === "faktura").reduce((a, i) => a + Number(i.gross), 0) - issued.filter((i) => i.kind === "kredit").reduce((a, i) => a + Math.abs(Number(i.gross)), 0);

  return (
    <div style={{ padding: "20px 16px", maxWidth: 1000, margin: "0 auto", display: "grid", gap: 16 }}>
      {editing ? (
        <FakturaEditor key={editing} id={editing === "new" ? null : editing} settings={settingsQ.data ?? null} onClose={() => setEditing(null)} />
      ) : (
        <>
          <div style={{ display: "flex", gap: 10, alignItems: "flex-end", flexWrap: "wrap" }}>
            <div style={{ flex: 1, minWidth: 220 }}>
              <h1 style={{ fontFamily: "Outfit, sans-serif", fontSize: 26, fontWeight: 700, color: P.ink, margin: 0 }}>Fakturering</h1>
              <div style={{ color: P.muted, fontSize: 14 }}>Skriv raderna, så räknar BAYT ut summa, moms och nästa fakturanummer.</div>
            </div>
            <a href="/sms-underlag" style={{ ...btn(), display: "inline-flex", alignItems: "center", textDecoration: "none" }}>SMS-underlag</a>
            <button type="button" style={btn()} onClick={() => setShowSettings((s) => !s)}>Fakturainställningar</button>
            <button type="button" style={btn("primary")} onClick={() => setEditing("new")}>+ Ny faktura</button>
          </div>

          {showSettings && <SettingsPanel settings={settingsQ.data ?? null} hasIssued={issued.length > 0} />}

          <div style={{ ...card, display: "flex", gap: 28, flexWrap: "wrap" }}>
            <Big label="Utfärdat (netto efter kredit)" value={kr(unpaidSum)} />
            <Big label="Nästa fakturanummer" value={String(settingsQ.data?.next_number ?? "—")} />
            <Big label="Utkast" value={String(list.filter((i) => i.status === "utkast").length)} />
          </div>

          {listQ.isLoading && <div style={{ color: P.muted }}>Laddar …</div>}
          {!listQ.isLoading && list.length === 0 && <div style={{ ...card, color: P.muted }}>Inga fakturor ännu. Tryck på <b>+ Ny faktura</b>.</div>}
          <div style={{ display: "grid", gap: 8 }}>
            {list.map((i) => (
              <button key={i.id} type="button" onClick={() => setEditing(i.id)} style={{ ...card, display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", cursor: "pointer", textAlign: "left", font: "inherit" }}>
                <div style={{ minWidth: 150, fontWeight: 700, color: P.ink }}>{invoiceLabel(i)}</div>
                <div style={{ flex: 1, minWidth: 160, color: P.ink }}>{i.customer_name || "—"}<div style={{ fontSize: 12.5, color: P.muted }}>{i.invoice_date} · förfaller {i.due_date}</div></div>
                <div style={{ fontWeight: 700, color: i.kind === "kredit" ? P.red : P.ink }}>{kr(Number(i.gross))}</div>
                {i.status === "utkast" ? <Chip>Utkast</Chip> : i.kind === "kredit" ? <Chip bg={P.amberBg} fg={P.amber}>Kredit</Chip> : <Chip bg={P.okBg} fg={P.ok}>Utfärdad</Chip>}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function Big({ label, value }: { label: string; value: string }) {
  return <div><div style={{ fontSize: 12, fontWeight: 600, color: P.muted, textTransform: "uppercase", letterSpacing: "0.06em" }}>{label}</div><div style={{ fontFamily: "Outfit, sans-serif", fontSize: 26, fontWeight: 700, color: P.ink }}>{value}</div></div>;
}

function SettingsPanel({ settings, hasIssued }: { settings: InvoiceSettings | null; hasIssued: boolean }) {
  const qc = useQueryClient();
  const [s, setS] = useState<InvoiceSettings>(settings ?? { next_number: 20224934, payment_days: 30, f_tax: true, vat_reg_no: "", bankgiro: "", plusgiro: "", payment_note: "", footer_text: "" });
  const save = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.from("invoice_settings").upsert({ id: 1, ...s, next_number: Math.round(Number(s.next_number)), payment_days: Math.round(Number(s.payment_days)), updated_at: new Date().toISOString() }).select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("Inställningarna sparades inte.");
    },
    onSuccess: () => { toast.success("Inställningarna är sparade."); qc.invalidateQueries({ queryKey: ["invoice-settings"] }); },
    onError: (e) => toast.error(invoiceError(e)),
  });
  const t = (k: keyof InvoiceSettings) => ({ style: inp, value: (s[k] as string | null) ?? "", onChange: (e: React.ChangeEvent<HTMLInputElement>) => setS((p) => ({ ...p, [k]: e.target.value })) });
  return (
    <div style={{ ...card, display: "grid", gap: 12 }}>
      <div style={{ fontFamily: "Outfit, sans-serif", fontSize: 17, fontWeight: 600, color: P.ink }}>Fakturainställningar</div>
      <Notice tone="green">Företagets namn, org.nr, adress och logga hämtas från Personal → Rapporter → Företagsuppgifter.</Notice>
      <div style={grid(220)}>
        <Field label="Momsregistreringsnummer" hint="SE + org.nr + 01"><input {...t("vat_reg_no")} /></Field>
        <Field label="Bankgiro"><input {...t("bankgiro")} /></Field>
        <Field label="Plusgiro"><input {...t("plusgiro")} /></Field>
        <Field label="Betalningsvillkor (dagar)"><input style={inp} inputMode="numeric" value={s.payment_days} onChange={(e) => setS((p) => ({ ...p, payment_days: Number(e.target.value) }))} /></Field>
        <Field label="Nästa fakturanummer" hint={hasIssued ? "Delas ut automatiskt. Låst efter första fakturan." : "Fortsätter från Billflip (senast 20224933)."}><input style={inp} inputMode="numeric" disabled={hasIssued} value={s.next_number} onChange={(e) => setS((p) => ({ ...p, next_number: Number(e.target.value) }))} /></Field>
      </div>
      <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 14 }}><input type="checkbox" checked={s.f_tax} onChange={(e) => setS((p) => ({ ...p, f_tax: e.target.checked }))} /> Godkänd för F-skatt (visas på fakturan)</label>
      <Field label="Betalningsinformation (t.ex. dröjsmålsränta)"><input {...t("payment_note")} /></Field>
      <Field label="Text längst ned"><input {...t("footer_text")} /></Field>
      <div><button type="button" style={btn("primary")} disabled={save.isPending} onClick={() => save.mutate()}>{save.isPending ? "Sparar …" : "Spara inställningar"}</button></div>
    </div>
  );
}
