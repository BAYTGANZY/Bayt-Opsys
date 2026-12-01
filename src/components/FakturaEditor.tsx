import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { useCompany, usePropertyNames } from "@/hooks/usePersonal";
import { confirmDialog } from "@/components/ConfirmDialog";
import { Chip, Field, Notice, P, btn, card, grid, inp } from "@/components/personal/ui";
import { type Invoice, type InvoiceLine, type InvoiceSettings, UNITS, VAT_RATES, addDaysIso, calcTotals, invoiceError, invoiceLabel, kr, lineNet, printInvoice } from "@/lib/fakturering";
import { type Contract, type ContractPrice, type WorkTime, arendeTitleOf, contractOn, fmtMinutes } from "@/lib/tidrapport";
import { ymd } from "@/lib/personal";

type EL = { description: string; qty: string; unit: string; price: string; vat: number; time_entry_ids: string[] };
const toNum = (s: string) => { const n = Number(String(s).replace(/\s/g, "").replace(",", ".")); return Number.isFinite(n) ? n : 0; };
const fromEL = (l: EL): InvoiceLine => ({ description: l.description, quantity: toNum(l.qty), unit: l.unit, unit_price: toNum(l.price), vat_rate: l.vat, time_entry_ids: l.time_entry_ids });
const blank = (): EL => ({ description: "", qty: "1", unit: "st", price: "", vat: 25, time_entry_ids: [] });

/** Fakturaeditor: fria rader (beskrivning, antal, enhet, à-pris, moms), automatisk summering och nästa fakturanummer vid utfärdande.
 *  Utkast kan ändras och raderas; en utfärdad faktura är låst i databasen (fakturering.sql). */
export function FakturaEditor({ id, settings, onClose }: { id: string | null; settings: InvoiceSettings | null; onClose: () => void }) {
  const qc = useQueryClient();
  const company = useCompany().data ?? null;
  const props = usePropertyNames().data ?? [];
  const [invId, setInvId] = useState<string | null>(id);
  const [inv, setInv] = useState<Partial<Invoice>>({ kind: "faktura", status: "utkast", customer_name: "", invoice_date: ymd(new Date()), due_date: addDaysIso(ymd(new Date()), settings?.payment_days ?? 30) });
  const [lines, setLines] = useState<EL[]>([blank()]);
  const [busy, setBusy] = useState(false);
  const [picker, setPicker] = useState<WorkTime[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [creditedBy, setCreditedBy] = useState<number | null>(null);

  const locked = inv.status === "utfardad";
  const set = <K extends keyof Invoice>(k: K, v: Invoice[K] | null) => setInv((p) => ({ ...p, [k]: v }));

  const load = useQuery({
    queryKey: ["invoice", invId],
    enabled: !!invId,
    queryFn: async () => {
      const [a, b, c] = await Promise.all([
        supabase.from("invoices").select("*").eq("id", invId!).single(),
        supabase.from("invoice_lines").select("*").eq("invoice_id", invId!).order("position"),
        supabase.from("invoices").select("number").eq("credit_of", invId!).maybeSingle(),
      ]);
      if (a.error) throw a.error;
      if (b.error) throw b.error;
      return { inv: a.data as Invoice, lines: (b.data ?? []) as InvoiceLine[], credited: (c.data as { number: number } | null)?.number ?? null };
    },
  });
  useEffect(() => {
    if (!load.data) return;
    setInv(load.data.inv);
    setCreditedBy(load.data.credited);
    setLines(load.data.lines.length ? load.data.lines.map((l) => ({ description: l.description, qty: String(l.quantity).replace(".", ","), unit: l.unit, price: String(l.unit_price).replace(".", ","), vat: Number(l.vat_rate), time_entry_ids: l.time_entry_ids ?? [] })) : [blank()]);
  }, [load.data]);

  const calc = useMemo(() => calcTotals(lines.map(fromEL)), [lines]);
  const setLine = (i: number, p: Partial<EL>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...p } : l)));

  // Välj förening → fyll i kunduppgifter ur föreningens brevhuvud (annars fastighetens namn/adress).
  const pickProperty = async (pid: string) => {
    set("property_id", pid || null);
    if (!pid) return;
    const [lh, pr] = await Promise.all([
      supabase.from("property_letterhead").select("*").eq("property_id", pid).maybeSingle(),
      supabase.from("properties").select("name, address").eq("id", pid).maybeSingle(),
    ]);
    const l = (lh.data ?? {}) as { org_name?: string; org_number?: string; address?: string; email?: string };
    const p = (pr.data ?? {}) as { name?: string; address?: string };
    setInv((x) => ({ ...x, property_id: pid, customer_name: l.org_name || p.name || x.customer_name || "", customer_org: l.org_number ?? x.customer_org ?? null, customer_address: l.address || p.address || x.customer_address || null, customer_email: l.email ?? x.customer_email ?? null }));
  };

  const openTimePicker = async () => {
    if (!inv.property_id) return toast.error("Välj förening först.");
    const r = await supabase.from("work_time_entries").select("*").eq("property_id", inv.property_id).eq("billable", true).is("invoice_id", null).order("performed_on");
    if (r.error) return toast.error(invoiceError(r.error));
    const used = new Set(lines.flatMap((l) => l.time_entry_ids));
    const rows = ((r.data ?? []) as WorkTime[]).filter((t) => !used.has(t.id));
    if (rows.length === 0) return toast.info("Ingen ofakturerad debiterbar tid för föreningen.");
    setPicker(rows); setPicked(new Set(rows.map((t) => t.id)));
  };

  const addPickedTime = async () => {
    const rows = (picker ?? []).filter((t) => picked.has(t.id));
    if (!rows.length) return;
    const [cs, ps] = await Promise.all([
      supabase.from("property_contracts").select("*").eq("property_id", inv.property_id!),
      supabase.from("property_contract_prices").select("*"),
    ]);
    const contracts = (cs.data ?? []) as Contract[];
    const prices = new Map(((ps.data ?? []) as ContractPrice[]).map((x) => [x.contract_id, x]));
    const groups = new Map<string, WorkTime[]>();
    for (const t of rows) { const k = t.issue_id ?? t.inspection_id ?? t.project_id ?? `x-${t.id}`; groups.set(k, [...(groups.get(k) ?? []), t]); }
    const added: EL[] = Array.from(groups.values()).map((g) => {
      const c = g[0].contract_id ? contracts.find((x) => x.id === g[0].contract_id) : contractOn(contracts, g[0].performed_on);
      const rate = c ? prices.get(c.id)?.hourly_rate ?? 0 : 0;
      const min = g.reduce((a, t) => a + t.minutes, 0);
      const detail = g.map((t) => `${t.performed_on}${t.invoice_comment ? ": " + t.invoice_comment : ""}`).join("\n");
      return { description: `${arendeTitleOf(g[0])}\n${detail}`, qty: String(Math.round((min / 60) * 1000) / 1000).replace(".", ","), unit: "tim", price: rate ? String(rate).replace(".", ",") : "", vat: c ? Number(prices.get(c.id)?.vat_rate ?? 25) : 25, time_entry_ids: g.map((t) => t.id) };
    });
    setLines((ls) => [...ls.filter((l) => l.description || l.price), ...added]);
    setPicker(null);
    if (added.some((a) => !a.price)) toast.warning("Någon rad saknar timpris — fyll i à-priset.");
  };

  const addFixed = async () => {
    if (!inv.property_id) return toast.error("Välj förening först.");
    const cs = await supabase.from("property_contracts").select("*").eq("property_id", inv.property_id);
    const c = contractOn((cs.data ?? []) as Contract[], inv.invoice_date ?? ymd(new Date()));
    if (!c) return toast.info("Föreningen har inget gällande avtal.");
    const pr = await supabase.from("property_contract_prices").select("*").eq("contract_id", c.id).maybeSingle();
    const p = pr.data as ContractPrice | null;
    if (!p || p.fixed_fee_amount == null) return toast.info("Avtalet har inget fastpris.");
    const month = new Date((inv.invoice_date ?? ymd(new Date())) + "T12:00:00").toLocaleDateString("sv-SE", { month: "long", year: "numeric" });
    setLines((ls) => [...ls.filter((l) => l.description || l.price), { description: `${c.title} — ${p.fixed_fee_period === "ar" ? "årsavgift" : "månadsavgift"} ${month}`, qty: "1", unit: "fastpris", price: String(p.fixed_fee_amount).replace(".", ","), vat: Number(p.vat_rate), time_entry_ids: [] }]);
  };

  const saveDraft = async (): Promise<string | null> => {
    if (!inv.customer_name?.trim()) { toast.error("Skriv vem fakturan ska till."); return null; }
    const clean = lines.filter((l) => l.description.trim() || toNum(l.price) !== 0);
    const net = calc.net, vat = calc.vat, gross = calc.gross;
    const row = { property_id: inv.property_id ?? null, customer_name: inv.customer_name.trim(), customer_org: inv.customer_org || null, customer_address: inv.customer_address || null, customer_postal_city: inv.customer_postal_city || null, customer_email: inv.customer_email || null, customer_ref: inv.customer_ref || null, our_ref: inv.our_ref || null, invoice_date: inv.invoice_date, due_date: inv.due_date, intro_text: inv.intro_text || null, net, vat, gross };
    let iid = invId;
    if (iid) {
      const u = await supabase.from("invoices").update(row).eq("id", iid).select("id");
      if (u.error) throw u.error;
      if (!u.data?.length) throw new Error("Ändringen sparades inte.");
      const d = await supabase.from("invoice_lines").delete().eq("invoice_id", iid).select("id");
      if (d.error) throw d.error;
    } else {
      const c = await supabase.from("invoices").insert({ ...row, kind: "faktura", status: "utkast" }).select("id");
      if (c.error) throw c.error;
      if (!c.data?.length) throw new Error("Fakturan sparades inte.");
      iid = c.data[0].id as string; setInvId(iid);
    }
    if (clean.length) {
      const ins = await supabase.from("invoice_lines").insert(clean.map((l, i) => ({ invoice_id: iid, position: i, description: l.description, quantity: toNum(l.qty), unit: l.unit, unit_price: toNum(l.price), vat_rate: l.vat, time_entry_ids: l.time_entry_ids }))).select("id");
      if (ins.error) throw ins.error;
      if ((ins.data?.length ?? 0) !== clean.length) throw new Error("Alla rader sparades inte.");
    }
    qc.invalidateQueries({ queryKey: ["invoices"] }); qc.invalidateQueries({ queryKey: ["invoice", iid] });
    return iid;
  };

  const run = async (fn: () => Promise<void>) => { setBusy(true); try { await fn(); } catch (e) { toast.error(invoiceError(e)); } finally { setBusy(false); } };

  const onSave = () => run(async () => { if (await saveDraft()) toast.success("Utkastet är sparat."); });

  const onIssue = () => run(async () => {
    if (!lines.some((l) => toNum(l.price) !== 0 || l.description.trim())) throw new Error("Fakturan saknar rader.");
    const next = settings?.next_number;
    if (!(await confirmDialog({ title: "Skapa fakturan?", message: `Fakturan får nummer ${next ?? "nästa lediga"} och summan ${kr(calc.gross)} inkl. moms.\nDen kan inte ändras eller raderas efteråt — fel rättas med en kreditfaktura. Tiden på fakturan blir låst.`, confirmLabel: "Skapa faktura" }))) return;
    const iid = await saveDraft();
    if (!iid) return;
    const r = await supabase.rpc("issue_invoice", { p_id: iid });
    if (r.error) throw r.error;
    toast.success(`Faktura ${r.data} är skapad.`);
    qc.invalidateQueries({ queryKey: ["invoices"] }); qc.invalidateQueries({ queryKey: ["invoice-settings"] }); qc.invalidateQueries({ queryKey: ["work-time"] });
    await load.refetch();
  });

  const onCredit = () => run(async () => {
    if (!invId || !(await confirmDialog({ title: "Kreditera fakturan?", message: `En kreditfaktura på ${kr(calc.gross)} skapas och får eget nummer. Originalfakturan ligger kvar.`, confirmLabel: "Skapa kreditfaktura", danger: true }))) return;
    const r = await supabase.rpc("credit_invoice", { p_id: invId });
    if (r.error) throw r.error;
    toast.success("Kreditfakturan är skapad.");
    qc.invalidateQueries({ queryKey: ["invoices"] }); qc.invalidateQueries({ queryKey: ["invoice-settings"] });
    setInvId(r.data as string);
  });

  const onDelete = () => run(async () => {
    if (!invId || !(await confirmDialog({ title: "Radera utkastet?", message: "Utkastet raderas. Tiden på det blir fakturerbar igen.", confirmLabel: "Radera", danger: true }))) return;
    const d = await supabase.from("invoices").delete().eq("id", invId).select("id");
    if (d.error) throw d.error;
    if (!d.data?.length) throw new Error("Utkastet raderades inte.");
    qc.invalidateQueries({ queryKey: ["invoices"] });
    onClose();
  });

  const onPrint = () => {
    const ok = printInvoice({ ...(inv as Invoice), net: calc.net, vat: calc.vat, gross: calc.gross }, lines.map(fromEL), company, settings);
    if (!ok) toast.error("Webbläsaren blockerade fönstret. Tillåt popup-fönster och försök igen.");
  };

  const ro = locked;
  return (
    <div style={{ display: "grid", gap: 14, maxWidth: 980 }}>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <button type="button" style={btn()} onClick={onClose}>← Tillbaka</button>
        <div style={{ fontFamily: "Outfit, sans-serif", fontSize: 22, fontWeight: 700, color: P.ink }}>{inv.number ? invoiceLabel(inv as Invoice) : "Ny faktura"}</div>
        {locked ? <Chip bg={P.okBg} fg={P.ok}>🔒 Utfärdad</Chip> : <Chip>Utkast</Chip>}
        {creditedBy && <Chip bg={P.amberBg} fg={P.amber}>Krediterad (nr {creditedBy})</Chip>}
      </div>

      <fieldset disabled={ro || busy} style={{ border: 0, padding: 0, margin: 0, display: "grid", gap: 14, minWidth: 0 }}>
        <div style={{ ...card, display: "grid", gap: 12 }}>
          <div style={grid(240)}>
            <Field label="Förening"><select style={inp} value={inv.property_id ?? ""} onChange={(e) => pickProperty(e.target.value)}><option value="">— ingen / annan kund —</option>{props.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
            <Field label="Kund (namn)"><input style={inp} value={inv.customer_name ?? ""} onChange={(e) => set("customer_name", e.target.value)} /></Field>
            <Field label="Org.nr"><input style={inp} value={inv.customer_org ?? ""} onChange={(e) => set("customer_org", e.target.value)} /></Field>
            <Field label="Adress"><input style={inp} value={inv.customer_address ?? ""} onChange={(e) => set("customer_address", e.target.value)} /></Field>
            <Field label="Postnr och ort"><input style={inp} value={inv.customer_postal_city ?? ""} onChange={(e) => set("customer_postal_city", e.target.value)} /></Field>
            <Field label="Kundens e-post"><input style={inp} type="email" value={inv.customer_email ?? ""} onChange={(e) => set("customer_email", e.target.value)} /></Field>
          </div>
          <div style={grid(180)}>
            <Field label={inv.kind === "kredit" ? "Kreditdatum" : "Fakturadatum"}><input style={inp} type="date" value={inv.invoice_date ?? ""} onChange={(e) => { set("invoice_date", e.target.value); set("due_date", addDaysIso(e.target.value, settings?.payment_days ?? 30)); }} /></Field>
            <Field label="Förfallodag"><input style={inp} type="date" value={inv.due_date ?? ""} onChange={(e) => set("due_date", e.target.value)} /></Field>
            <Field label="Er referens"><input style={inp} value={inv.customer_ref ?? ""} onChange={(e) => set("customer_ref", e.target.value)} /></Field>
            <Field label="Vår referens"><input style={inp} value={inv.our_ref ?? ""} onChange={(e) => set("our_ref", e.target.value)} /></Field>
          </div>
          <Field label="Text överst på fakturan (valfritt)"><textarea style={{ ...inp, height: 64, padding: 10, fontFamily: "inherit", resize: "vertical" }} value={inv.intro_text ?? ""} onChange={(e) => set("intro_text", e.target.value)} /></Field>
        </div>

        <div style={{ ...card, display: "grid", gap: 10 }}>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <div style={{ fontFamily: "Outfit, sans-serif", fontSize: 17, fontWeight: 600, color: P.ink, flex: 1 }}>Rader</div>
            {!ro && <>
              <button type="button" style={btn("ghost", true)} onClick={openTimePicker}>+ Ofakturerad tid</button>
              <button type="button" style={btn("ghost", true)} onClick={addFixed}>+ Fastpris ur avtalet</button>
              <button type="button" style={btn("primary", true)} onClick={() => setLines((ls) => [...ls, blank()])}>+ Rad</button>
            </>}
          </div>
          {lines.map((l, i) => (
            <div key={i} style={{ display: "grid", gridTemplateColumns: "minmax(200px,3fr) 80px 110px 110px 80px 110px 36px", gap: 8, alignItems: "start", borderTop: i ? `1px solid ${P.line}` : "none", paddingTop: i ? 8 : 0, overflowX: "auto" }}>
              <textarea style={{ ...inp, height: 62, padding: 8, fontFamily: "inherit", resize: "vertical" }} placeholder="Beskrivning" value={l.description} onChange={(e) => setLine(i, { description: e.target.value })} />
              <input style={inp} inputMode="decimal" placeholder="Antal" value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} />
              <input style={inp} list="fakt-units" placeholder="Enhet" value={l.unit} onChange={(e) => setLine(i, { unit: e.target.value })} />
              <input style={inp} inputMode="decimal" placeholder="À-pris" value={l.price} onChange={(e) => setLine(i, { price: e.target.value })} />
              <select style={inp} value={l.vat} onChange={(e) => setLine(i, { vat: Number(e.target.value) })}>{VAT_RATES.map((v) => <option key={v} value={v}>{v} %</option>)}</select>
              <div style={{ height: 40, display: "flex", alignItems: "center", justifyContent: "flex-end", fontWeight: 600, color: P.ink, whiteSpace: "nowrap" }}>{kr(lineNet(fromEL(l)))}</div>
              {!ro && <button type="button" title="Ta bort rad" style={{ ...btn("danger", true), padding: 0, width: 32 }} onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((_, j) => j !== i) : [blank()]))}>×</button>}
            </div>
          ))}
          <datalist id="fakt-units">{UNITS.map((u) => <option key={u} value={u} />)}</datalist>

          <div style={{ marginLeft: "auto", width: 320, maxWidth: "100%", display: "grid", gap: 4, fontSize: 14, color: P.ink }}>
            <Row k="Summa exkl. moms" v={kr(calc.net)} />
            {calc.byRate.map(([r, b]) => <Row key={r} k={`Moms ${r} %`} v={kr(b.vat)} />)}
            <div style={{ display: "flex", justifyContent: "space-between", borderTop: `2px solid ${P.ink}`, paddingTop: 6, marginTop: 4, fontFamily: "Outfit, sans-serif", fontSize: 22, fontWeight: 700 }}><span>{inv.kind === "kredit" ? "Att få tillbaka" : "Att betala"}</span><span>{kr(calc.gross)}</span></div>
          </div>
        </div>
      </fieldset>

      {picker && (
        <div style={{ ...card, border: `1px solid ${P.accent}`, display: "grid", gap: 8 }}>
          <div style={{ fontWeight: 600, color: P.ink }}>Välj tid att fakturera</div>
          {picker.map((t) => (
            <label key={t.id} style={{ display: "flex", gap: 8, fontSize: 14, alignItems: "flex-start" }}>
              <input type="checkbox" checked={picked.has(t.id)} onChange={(e) => setPicked((s) => { const n = new Set(s); if (e.target.checked) n.add(t.id); else n.delete(t.id); return n; })} />
              <span><b>{arendeTitleOf(t)}</b> · {fmtMinutes(t.minutes)} · {t.performed_on}{t.performed_by_name ? ` · ${t.performed_by_name}` : ""}{t.invoice_comment ? <span style={{ color: P.muted }}> — {t.invoice_comment}</span> : null}</span>
            </label>
          ))}
          <div style={{ display: "flex", gap: 8 }}><button type="button" style={btn("primary")} onClick={addPickedTime}>Lägg till på fakturan</button><button type="button" style={btn()} onClick={() => setPicker(null)}>Avbryt</button></div>
        </div>
      )}

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {!locked && <button type="button" style={btn("ghost")} disabled={busy} onClick={onSave}>Spara utkast</button>}
        {!locked && <button type="button" style={btn("primary")} disabled={busy} onClick={onIssue}>Skapa faktura</button>}
        <button type="button" style={btn()} onClick={onPrint}>Skriv ut / PDF</button>
        {locked && inv.kind === "faktura" && !creditedBy && <button type="button" style={btn("danger")} disabled={busy} onClick={onCredit}>Kreditera</button>}
        {!locked && invId && <button type="button" style={btn("danger")} disabled={busy} onClick={onDelete}>Radera utkast</button>}
      </div>
      {!settings && <Notice>Fakturainställningarna saknas — kör fakturering.sql i Supabase.</Notice>}
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) { return <div style={{ display: "flex", justifyContent: "space-between" }}><span style={{ color: P.muted }}>{k}</span><span>{v}</span></div>; }
