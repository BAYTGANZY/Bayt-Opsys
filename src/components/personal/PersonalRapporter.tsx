import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { usePropertyNames } from "@/hooks/usePersonal";
import { type Company, type Employee, type EntryLog, type TimeEntry, OT_LABEL, downloadCsv, fmtHours, hm, longDate, workedMinutes, ymd } from "@/lib/personal";
import { printAttendance, printChangeLog, printTimesheet } from "@/lib/personal-print";
import { Field, Notice, P, btn, card, grid, h2, inp } from "./ui";

/** Rapporter för lön, revisor och myndigheter (t.ex. Skatteverket): närvaroförteckning, tidrapport, ändringslogg och Excel-export. */
export function PersonalRapporter({ employees, company }: { employees: Employee[]; company: Company | null }) {
  const qc = useQueryClient();
  const props = usePropertyNames().data ?? [];
  const now = new Date();
  const [from, setFrom] = useState(ymd(new Date(now.getFullYear(), now.getMonth(), 1)));
  const [to, setTo] = useState(ymd(new Date(now.getFullYear(), now.getMonth() + 1, 0)));
  const [who, setWho] = useState("");
  const [pnr, setPnr] = useState(true);
  const [c, setC] = useState<Company>({});
  const [editingCompany, setEditingCompany] = useState(false);

  const q = useQuery({
    queryKey: ["personal", "rapport", from, to],
    queryFn: async () => {
      const f = new Date(`${from}T00:00:00`).toISOString();
      const t = new Date(new Date(`${to}T00:00:00`).getTime() + 86_400_000).toISOString();
      const [e, l] = await Promise.all([
        supabase.from("time_entries").select("*").gte("clock_in", f).lt("clock_in", t).order("clock_in"),
        supabase.from("time_entry_log").select("*").gte("created_at", f).order("created_at"),
      ]);
      if (e.error) throw e.error;
      return { entries: (e.data ?? []) as TimeEntry[], logs: (l.data ?? []) as EntryLog[] };
    },
  });
  const entries = (q.data?.entries ?? []).filter((e) => !who || e.employee_id === who);
  const logs = (q.data?.logs ?? []).filter((l) => !who || l.employee_id === who);
  const names = Object.fromEntries(props.map((p) => [p.id, p.name]));
  const opts = { company, from, to, propertyNames: names };
  const ready = !q.isLoading && !q.error;
  const popup = (ok: boolean) => ok || toast.error("Webbläsaren blockerade utskriftsfönstret. Tillåt popup-fönster för sidan.");

  const quick = (kind: "denna" | "forra" | "ar") => {
    const y = now.getFullYear(), m = now.getMonth();
    if (kind === "denna") { setFrom(ymd(new Date(y, m, 1))); setTo(ymd(new Date(y, m + 1, 0))); }
    if (kind === "forra") { setFrom(ymd(new Date(y, m - 1, 1))); setTo(ymd(new Date(y, m, 0))); }
    if (kind === "ar") { setFrom(`${y}-01-01`); setTo(`${y}-12-31`); }
  };

  const exportCsv = () => {
    const emp = new Map(employees.map((e) => [e.id, e]));
    const rows: Array<Array<unknown>> = [["Anställd", "Personnummer", "Datum", "In", "Ut", "Rast (min)", "Arbetad tid (timmar)", "Övertid (min)", "Övertidsstatus", "Notering", "Arbetsställe"]];
    for (const r of entries) {
      const e = emp.get(r.employee_id);
      rows.push([e?.full_name ?? "", pnr ? e?.personnummer ?? "" : "", ymd(new Date(r.clock_in)), hm(r.clock_in), r.clock_out ? hm(r.clock_out) : "", r.break_minutes, fmtHours(workedMinutes(r)), r.overtime_minutes, OT_LABEL[r.overtime_status], r.note ?? "", (r.property_id && names[r.property_id]) || company?.workplace || ""]);
    }
    downloadCsv(`tidrapport_${from}_${to}.csv`, rows);
  };

  const saveCompany = useMutation({
    mutationFn: async () => {
      const row = { id: 1, ...c, updated_at: new Date().toISOString() };
      const { data, error } = await supabase.from("staff_company").upsert(row).select("id");
      if (error) throw error;
      if (!data || data.length === 0) throw new Error("Sparades inte (saknar behörighet).");
    },
    onSuccess: () => {
      toast.success("Företagsuppgifterna sparades.");
      setEditingCompany(false);
      qc.invalidateQueries({ queryKey: ["personal", "company"] });
    },
    onError: (e) => toast.error((e as Error).message),
  });
  const logo = (file: File | undefined) => {
    if (!file) return;
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const s = Math.min(1, 400 / img.width);
      const cv = document.createElement("canvas");
      cv.width = Math.round(img.width * s);
      cv.height = Math.round(img.height * s);
      cv.getContext("2d")!.drawImage(img, 0, 0, cv.width, cv.height);
      setC((p) => ({ ...p, logo_data: cv.toDataURL("image/png") }));
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };
  const t = (k: keyof Company) => ({ style: inp, value: (c[k] as string | null | undefined) ?? "", onChange: (e: React.ChangeEvent<HTMLInputElement>) => setC((p) => ({ ...p, [k]: e.target.value || null })) });

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div style={card}>
        <h3 style={h2}>Välj period</h3>
        <div style={grid(170)}>
          <Field label="Från"><input style={inp} type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field label="Till"><input style={inp} type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
          <Field label="Anställd"><select style={inp} value={who} onChange={(e) => setWho(e.target.value)}><option value="">Alla</option>{employees.map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}</select></Field>
        </div>
        <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap", alignItems: "center" }}>
          <button type="button" style={btn("ghost", true)} onClick={() => quick("denna")}>Denna månad</button>
          <button type="button" style={btn("ghost", true)} onClick={() => quick("forra")}>Förra månaden</button>
          <button type="button" style={btn("ghost", true)} onClick={() => quick("ar")}>Hela året</button>
          <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13.5, color: P.muted, marginLeft: 8 }}><input type="checkbox" checked={pnr} onChange={(e) => setPnr(e.target.checked)} /> Ta med personnummer</label>
        </div>
        <div style={{ fontSize: 13.5, color: P.muted, marginTop: 10 }}>{q.isLoading ? "Läser …" : q.error ? <span style={{ color: P.red }}>Kunde inte läsa tiderna.</span> : `${entries.length} tidrader · ${longDate(from)} – ${longDate(to)}`}</div>
      </div>

      <div style={card}>
        <h3 style={h2}>Rapporter</h3>
        <div style={{ display: "grid", gap: 12 }}>
          <Report title="Närvaroförteckning (personalliggare)" text="Vem som var på arbetsstället, personnummer, in- och utstämpling. Det Skatteverket kan begära vid kontroll." btnLabel="Skriv ut" disabled={!ready} onClick={() => popup(printAttendance(entries, employees, opts, pnr))} />
          <Report title="Tidrapport per anställd" text={who ? "Dag för dag med rast, övertid och summa — för lön, revisor eller underskrift." : "Välj en anställd ovan."} btnLabel="Skriv ut" disabled={!ready || !who} onClick={() => { const e = employees.find((x) => x.id === who); if (e) popup(printTimesheet(e, entries, opts, pnr)); }} />
          <Report title="Ändringslogg" text="Alla tider som rättats i efterhand — vem, när och varför. Visar att uppgifterna inte ändrats i det tysta." btnLabel="Skriv ut" disabled={!ready} onClick={() => popup(printChangeLog(logs, employees, opts))} />
          <Report title="Exportera till Excel" text="Alla rader i perioden som CSV (semikolon). Underlag till lönesystemet." btnLabel="Ladda ner" disabled={!ready} onClick={exportCsv} />
        </div>
        <div style={{ marginTop: 14 }}><Notice>Plattformen sätter stämplingens tid på servern och sparar varje ändring med vem och varför. Om ni omfattas av kravet på personalliggare (t.ex. bygg, restaurang, tvätteri) — kontrollera med Skatteverket eller revisorn att rapporten uppfyller kraven för just er verksamhet.</Notice></div>
      </div>

      <div style={card}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <h3 style={{ ...h2, margin: 0 }}>Företagsuppgifter till utskrifterna</h3>
          {!editingCompany && <button type="button" style={btn()} onClick={() => { setC({ ...(company ?? {}) }); setEditingCompany(true); }}>{company?.name ? "Ändra" : "Lägg in"}</button>}
        </div>
        {!editingCompany ? (
          <div style={{ marginTop: 10, fontSize: 14, color: P.muted, lineHeight: 1.6 }}>
            {company?.name ? <>{company.name}{company.org_number ? ` · org.nr ${company.org_number}` : ""}<br />{[company.address, company.postal_city].filter(Boolean).join(", ")}{company.workplace ? <><br />Arbetsställe: {company.workplace}</> : null}</> : "Inga uppgifter inlagda ännu. De behövs i avtalets och rapporternas brevhuvud."}
          </div>
        ) : (
          <div style={{ marginTop: 14 }}>
            <div style={grid(220)}>
              <Field label="Företagsnamn"><input {...t("name")} /></Field>
              <Field label="Organisationsnummer"><input {...t("org_number")} /></Field>
              <Field label="Adress"><input {...t("address")} /></Field>
              <Field label="Postnummer och ort"><input {...t("postal_city")} /></Field>
              <Field label="Telefon"><input {...t("phone")} /></Field>
              <Field label="E-post"><input {...t("email")} /></Field>
              <Field label="Arbetsställe" hint="Anges i närvaroförteckningen när ingen fastighet är vald"><input {...t("workplace")} /></Field>
              <Field label="Logotyp"><input type="file" accept="image/*" onChange={(e) => logo(e.target.files?.[0])} /></Field>
            </div>
            <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
              <button type="button" style={btn("primary")} disabled={saveCompany.isPending} onClick={() => saveCompany.mutate()}>{saveCompany.isPending ? "Sparar …" : "Spara"}</button>
              <button type="button" style={btn()} onClick={() => setEditingCompany(false)}>Avbryt</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function Report({ title, text, btnLabel, onClick, disabled }: { title: string; text: string; btnLabel: string; onClick: () => void; disabled?: boolean }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center", flexWrap: "wrap", padding: "10px 0", borderTop: `1px solid ${P.line}` }}>
      <div style={{ minWidth: 0, flex: "1 1 280px" }}>
        <div style={{ fontWeight: 600, color: P.ink }}>{title}</div>
        <div style={{ fontSize: 13.5, color: P.muted }}>{text}</div>
      </div>
      <button type="button" style={btn("primary")} disabled={disabled} onClick={onClick}>{btnLabel}</button>
    </div>
  );
}
