import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { confirmDialog } from "@/components/ConfirmDialog";
import { type Company, type Employee, EMPLOYMENT_TYPES, dateTime, employmentLabel, longDate, missingForContract, ymd } from "@/lib/personal";
import { printContract } from "@/lib/personal-print";
import { AnstalldMeddelande } from "./AnstalldMeddelande";
import { Chip, Field, Notice, P, btn, card, grid, inp } from "./ui";

const blank = (): Partial<Employee> => ({ full_name: "", employment_type: "tillsvidare", pay_type: "manadslon", vacation_days: "25", active: true, notice_period: "Enligt lag (LAS) och eventuellt kollektivavtal", pay_day: "25:e varje månad" });

/** Personalregistret: allt som ett anställningsavtal innehåller, och utskrift av avtalet för underskrift. Bara admin ser den här fliken. */
export function PersonalAnstallda({ employees, company }: { employees: Employee[]; company: Company | null }) {
  const qc = useQueryClient();
  const [sel, setSel] = useState<string | "ny" | null>(null);
  const [f, setF] = useState<Partial<Employee>>({});
  const [showInactive, setShowInactive] = useState(false);
  const [inviting, setInviting] = useState(false);

  // Skickar en inbjudan till appen (medarbetare) till den anställdas e-post. Samma funktion som Inställningar → Användare.
  const invite = async () => {
    const email = (f.email ?? "").trim();
    if (!email) { toast.error("Fyll i e-postadress först och spara."); return; }
    if (!(await confirmDialog({ title: "Bjud in till appen?", message: `Ett mejl med länk för att skapa konto skickas till ${email}.`, confirmLabel: "Skicka inbjudan" }))) return;
    setInviting(true);
    try {
      const { error } = await supabase.functions.invoke("invite-user", { body: { email, role: "anstalld", full_name: f.full_name || undefined } });
      if (error) {
        let msg = "Något gick fel";
        try { msg = (await (error as unknown as { context: Response }).context.json())?.error ?? msg; } catch { msg = error.message || msg; }
        throw new Error(msg);
      }
      toast.success(`Inbjudan skickad till ${email}.`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setInviting(false);
    }
  };

  const profilesQ = useQuery({
    queryKey: ["personal", "profiles"],
    queryFn: async () => {
      const { data } = await supabase.from("profiles").select("id, full_name, email, role").in("role", ["admin", "medarbetare"]).order("full_name");
      return (data ?? []) as Array<{ id: string; full_name: string | null; email: string | null; role: string }>;
    },
  });
  const profiles = profilesQ.data ?? [];

  // Kontostatus: hittar inloggningen via kopplingen eller e-postadressen (jämförs i JS, aldrig med ilike).
  const accountsQ = useQuery({
    queryKey: ["personal", "accounts"],
    queryFn: async () => {
      const { data } = await supabase.from("profiles").select("id, email, role, password_set");
      return (data ?? []) as Array<{ id: string; email: string | null; role: string | null; password_set: boolean | null }>;
    },
  });
  const norm = (v: string | null | undefined) => (v ?? "").trim().toLowerCase();
  const account = sel && sel !== "ny"
    ? (accountsQ.data ?? []).find((p) => (f.profile_id && p.id === f.profile_id) || (norm(f.email) && norm(p.email) === norm(f.email)))
    : undefined;
  const [resetting, setResetting] = useState(false);
  // Lösenord kan aldrig läsas ut (de lagras som hash). Det admin kan göra är att skicka ett mejl där personen väljer ett nytt.
  const sendReset = async () => {
    const email = (f.email ?? "").trim();
    if (!email) return;
    setResetting(true);
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}${import.meta.env.BASE_URL}aterstall-losenord` });
    setResetting(false);
    if (error) toast.error("Kunde inte skicka mejlet just nu. Försök igen om en stund.");
    else toast.success(`Mejl för nytt lösenord skickat till ${email}.`);
  };

  const choose = (id: string | "ny") => {
    setSel(id);
    setF(id === "ny" ? blank() : { ...employees.find((e) => e.id === id)! });
  };
  const set = <K extends keyof Employee>(k: K, v: Employee[K] | null) => setF((p) => ({ ...p, [k]: v }));
  const txt = (k: keyof Employee) => ({ style: inp, value: (f[k] as string | null | undefined) ?? "", onChange: (e: React.ChangeEvent<HTMLInputElement>) => set(k, (e.target.value || null) as never) });
  const num = (k: keyof Employee) => ({ style: inp, inputMode: "decimal" as const, value: f[k] == null ? "" : String(f[k]), onChange: (e: React.ChangeEvent<HTMLInputElement>) => set(k, (e.target.value === "" ? null : Number(e.target.value.replace(",", "."))) as never) });

  const sendContract = useMutation({
    mutationFn: async () => {
      const id = (f as Employee).id;
      if (!id) throw new Error("Spara först.");
      const { data, error } = await supabase.from("employees").update({ contract_sent_at: new Date().toISOString() }).eq("id", id).select("id");
      if (error) throw error;
      if (!data || data.length === 0) throw new Error("Sparades inte (saknar behörighet).");
    },
    onSuccess: () => { toast.success("Avtalet är skickat till den anställdes app."); qc.invalidateQueries({ queryKey: ["personal"] }); },
    onError: (e) => toast.error(/contract_sent_at|schema cache|column/i.test((e as Error).message) ? "Kör SQL-filen avtal-digital-godkannande.sql först." : (e as Error).message),
  });
  const save = useMutation({
    mutationFn: async () => {
      if (!f.full_name?.trim()) throw new Error("Ange namn.");
      const { id, ...rest } = f as Employee;
      const row = { ...rest, full_name: f.full_name!.trim(), updated_at: new Date().toISOString() } as Record<string, unknown>;
      delete row.created_at;
      // Sätts bara av "Skicka till appen" och den anställdes eget godkännande — aldrig av en vanlig sparning.
      delete row.contract_sent_at; delete row.contract_accepted_at; delete row.contract_accepted_prev_at;
      if (sel === "ny" || !id) {
        const { data, error } = await supabase.from("employees").insert(row).select("id");
        if (error) throw error;
        if (!data || data.length === 0) throw new Error("Sparades inte.");
        return String(data[0].id);
      }
      const { data, error } = await supabase.from("employees").update(row).eq("id", id).select("id");
      if (error) throw error;
      if (!data || data.length === 0) throw new Error("Sparades inte (saknar behörighet).");
      return id;
    },
    onSuccess: (id) => {
      toast.success("Sparat.");
      qc.invalidateQueries({ queryKey: ["personal"] });
      setSel(id);
    },
    onError: (e) => toast.error((e as Error).message),
  });
  const del = useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await supabase.from("employees").delete().eq("id", id).select("id");
      if (error) {
        if (error.code === "23503") throw new Error("Den anställde har registrerade tider som aldrig raderas. Avsluta anställningen i stället (ta bort kryssen Aktiv).");
        throw error;
      }
      if (!data || data.length === 0) throw new Error("Raderades inte.");
    },
    onSuccess: () => {
      toast.success("Raderad.");
      setSel(null);
      qc.invalidateQueries({ queryKey: ["personal"] });
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const shown = employees.filter((e) => showInactive || e.active);
  const missing = sel && sel !== "ny" && f.full_name ? missingForContract(f as Employee) : [];

  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(240px, 300px) minmax(0, 1fr)", gap: 16, alignItems: "start" }} className="pers-split">
      <style>{`@media (max-width: 860px) { .pers-split { grid-template-columns: minmax(0, 1fr) !important; } }`}</style>
      <div style={{ gridColumn: "1 / -1" }}><AnstalldMeddelande /></div>
      <div style={{ ...card, padding: 12 }}>
        <button type="button" style={{ ...btn("primary"), width: "100%", marginBottom: 10 }} onClick={() => choose("ny")}>+ Ny anställd</button>
        {shown.map((e) => (
          <button key={e.id} type="button" onClick={() => choose(e.id)} style={{ display: "block", width: "100%", textAlign: "left", padding: "10px 10px", border: "none", borderRadius: 10, background: sel === e.id ? P.soft : "transparent", cursor: "pointer", fontFamily: "inherit" }}>
            <div style={{ fontWeight: 600, color: P.ink }}>{e.full_name} {!e.active && <Chip>Avslutad</Chip>}</div>
            <div style={{ fontSize: 12.5, color: P.muted }}>{e.title || employmentLabel(e.employment_type)}</div>
            <div style={{ marginTop: 3 }}>{e.profile_id ? <Chip bg={P.okBg} fg={P.ok}>Inloggning kopplad</Chip> : <Chip bg={P.amberBg} fg={P.amber}>Kopplas via e-post</Chip>}{e.contract_signed_at ? <> <Chip bg={P.okBg} fg={P.ok}>Avtal signerat</Chip></> : null}{e.contract_accepted_at ? <> <Chip bg={P.okBg} fg={P.ok}>Godkänt i appen</Chip></> : e.contract_sent_at ? <> <Chip bg={P.amberBg} fg={P.amber}>Väntar på godkännande</Chip></> : null}</div>
          </button>
        ))}
        {shown.length === 0 && <div style={{ color: P.muted, fontSize: 14, padding: 8 }}>Inga anställda ännu.</div>}
        <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13, color: P.muted, marginTop: 10, padding: "0 4px" }}><input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /> Visa avslutade</label>
      </div>

      {!sel ? (
        <div style={{ ...card, color: P.muted }}>Välj en anställd till vänster, eller lägg till en ny. Uppgifterna är bara synliga för admin och för den anställde själv.</div>
      ) : (
        <div style={{ display: "grid", gap: 16 }}>
          <div style={card}>
            <h3 style={sect}>Person</h3>
            <div style={grid(220)}>
              <Field label="Namn *"><input {...txt("full_name")} /></Field>
              <Field label="Personnummer" hint="ÅÅMMDD-NNNN. Syns bara för admin."><input {...txt("personnummer")} /></Field>
              <Field label="E-post" hint="Samma adress som hen loggar in med — så kopplas kontot automatiskt."><input {...txt("email")} type="email" /></Field>
              <Field label="Telefon"><input {...txt("phone")} /></Field>
              <Field label="Adress"><input {...txt("address")} /></Field>
              <Field label="Postnummer"><input {...txt("postal_code")} /></Field>
              <Field label="Ort"><input {...txt("city")} /></Field>
              <Field label="Närmaste anhörig"><input {...txt("emergency_contact")} /></Field>
            </div>
            {sel !== "ny" && (
              <div style={{ marginTop: 14, padding: 12, background: P.soft, border: `1px solid ${P.line}`, borderRadius: 10, display: "grid", gap: 8 }}>
                <div style={{ fontSize: 12, fontWeight: 500, color: P.muted, textTransform: "uppercase", letterSpacing: "0.06em" }}>Konto</div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {!account ? <Chip bg={P.amberBg} fg={P.amber}>Inget konto ännu</Chip> : (<>
                    <Chip bg={P.okBg} fg={P.ok}>Konto finns</Chip>
                    <Chip bg={account.role === "anstalld" || account.role === "medarbetare" || account.role === "admin" ? P.okBg : P.amberBg} fg={account.role === "anstalld" || account.role === "medarbetare" || account.role === "admin" ? P.ok : P.amber}>Roll: {account.role ?? "saknas"}</Chip>
                    {account.password_set === false ? <Chip bg={P.amberBg} fg={P.amber}>Har inte valt lösenord</Chip> : <Chip bg={P.okBg} fg={P.ok}>Lösenord valt</Chip>}
                  </>)}
                </div>
                <div style={{ fontSize: 12.5, color: P.muted, lineHeight: 1.5 }}>Lösenord går inte att läsa ut — de sparas krypterade, och det är det som skyddar kontot. Glömt det? Skicka ett mejl där personen väljer ett nytt.</div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  {account && <button type="button" style={btn("ghost", true)} disabled={resetting || !f.email} onClick={sendReset}>{resetting ? "Skickar …" : "Skicka mejl för nytt lösenord"}</button>}
                  {!account && f.email && <button type="button" style={btn("ghost", true)} disabled={inviting} onClick={invite}>{inviting ? "Skickar …" : "Skicka inbjudan"}</button>}
                </div>
              </div>
            )}
            <div style={{ marginTop: 14, maxWidth: 420 }}>
              <Field label="Koppla till inloggning" hint="Valfritt. Lämnas tomt kopplas kontot via e-postadressen ovan.">
                <select style={inp} value={f.profile_id ?? ""} onChange={(e) => set("profile_id", e.target.value || null)}>
                  <option value="">Koppla via e-post</option>
                  {profiles.map((p) => <option key={p.id} value={p.id}>{p.full_name ?? p.email} ({p.role})</option>)}
                </select>
              </Field>
            </div>
          </div>

          <div style={card}>
            <h3 style={sect}>Anställningen</h3>
            <div style={grid(220)}>
              <Field label="Anställningsform"><select style={inp} value={f.employment_type ?? "tillsvidare"} onChange={(e) => set("employment_type", e.target.value)}>{EMPLOYMENT_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</select></Field>
              <Field label="Startdatum"><input style={inp} type="date" value={f.start_date ?? ""} onChange={(e) => set("start_date", e.target.value || null)} /></Field>
              <Field label="Slutdatum" hint="Vid visstid och vikariat"><input style={inp} type="date" value={f.end_date ?? ""} onChange={(e) => set("end_date", e.target.value || null)} /></Field>
              <Field label="Provanställning (månader)"><input {...num("probation_months")} /></Field>
              <Field label="Befattning"><input {...txt("title")} /></Field>
              <Field label="Arbetsställe"><input {...txt("workplace")} /></Field>
            </div>
            <div style={{ marginTop: 14 }}><Field label="Arbetsuppgifter"><textarea style={{ ...inp, height: 90, padding: 10, fontFamily: "inherit" }} value={f.duties ?? ""} onChange={(e) => set("duties", e.target.value || null)} /></Field></div>
          </div>

          <div style={card}>
            <h3 style={sect}>Arbetstid, lön och villkor</h3>
            <div style={grid(220)}>
              <Field label="Arbetstid (timmar/vecka)"><input {...num("hours_per_week")} /></Field>
              <Field label="Löneform"><select style={inp} value={f.pay_type ?? "manadslon"} onChange={(e) => set("pay_type", e.target.value)}><option value="manadslon">Månadslön</option><option value="timlon">Timlön</option></select></Field>
              <Field label="Lön (kr)"><input {...num("pay_amount")} /></Field>
              <Field label="Löneutbetalning"><input {...txt("pay_day")} /></Field>
              <Field label="Semester" hint="Skriv antal dagar eller text, t.ex. 25 eller Enligt kollektivavtal."><input {...txt("vacation_days")} /></Field>
              <Field label="Uppsägningstid"><input {...txt("notice_period")} /></Field>
              <Field label="Kollektivavtal"><input {...txt("collective_agreement")} /></Field>
              <Field label="Försäkringar / pension"><input {...txt("insurance")} /></Field>
              <Field label="Bankkonto för lön"><input {...txt("bank_account")} /></Field>
            </div>
            <div style={{ marginTop: 14 }}><Field label="Anteckningar till avtalet" hint="Skrivs ut i avtalet och syns för den anställde i stämpelappen."><textarea style={{ ...inp, height: 90, padding: 10, fontFamily: "inherit" }} value={f.contract_notes ?? ""} onChange={(e) => set("contract_notes", e.target.value || null)} /></Field></div>
            <div style={{ marginTop: 14 }}><Field label="Interna anteckningar" hint="Bara för er. Skrivs inte ut och syns inte för den anställde."><textarea style={{ ...inp, height: 70, padding: 10, fontFamily: "inherit" }} value={f.notes ?? ""} onChange={(e) => set("notes", e.target.value || null)} /></Field></div>
            <label style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 14, fontSize: 14 }}><input type="checkbox" checked={f.active ?? true} onChange={(e) => set("active", e.target.checked)} /> Aktiv anställd (avmarkera när anställningen avslutats — tidigare tider ligger kvar)</label>
          </div>

          {missing.length > 0 && <Notice>Innan avtalet skrivs ut saknas: {missing.join(", ")}.</Notice>}
          {!company?.name && <Notice>Lägg in företagsuppgifter under Rapporter så får avtalet och utskrifterna rätt brevhuvud.</Notice>}

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <button type="button" style={btn("primary")} disabled={save.isPending} onClick={() => save.mutate()}>{save.isPending ? "Sparar …" : "Spara"}</button>
            {sel !== "ny" && !f.profile_id && !account && <button type="button" style={btn()} disabled={inviting} onClick={invite}>{inviting ? "Skickar …" : "Bjud in till appen"}</button>}
            {sel !== "ny" && <button type="button" style={btn()} onClick={() => { if (!printContract(f as Employee, company)) toast.error("Webbläsaren blockerade utskriftsfönstret. Tillåt popup-fönster för sidan."); }}>Skriv ut anställningsavtal</button>}
            {sel !== "ny" && f.profile_id && <button type="button" style={btn()} disabled={sendContract.isPending} onClick={() => sendContract.mutate()}>{f.contract_sent_at ? "Skicka avtalet igen" : "Skicka avtalet till appen"}</button>}
            {sel !== "ny" && (
              <span style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13.5, color: P.muted }}>
                Signerat:
                <input style={{ ...inp, width: 160, height: 36 }} type="date" value={f.contract_signed_at ?? ""} onChange={(e) => set("contract_signed_at", e.target.value || null)} />
                <button type="button" style={btn("ghost", true)} onClick={() => set("contract_signed_at", ymd(new Date()))}>Idag</button>
              </span>
            )}
            <span style={{ flex: 1 }} />
            {sel !== "ny" && <button type="button" style={btn("danger")} disabled={del.isPending} onClick={async () => { if (await confirmDialog({ title: `Radera ${f.full_name}?`, message: "Personuppgifterna och schemat raderas. Har personen registrerade tider går det inte — avsluta då anställningen i stället.", confirmLabel: "Radera", danger: true })) del.mutate(sel!); }}>Radera</button>}
          </div>
          {sel !== "ny" && (
            <div style={{ fontSize: 13, color: P.muted }}>
              {f.contract_accepted_at
                ? <>Godkänt digitalt av den anställde {dateTime(f.contract_accepted_at)}.</>
                : f.contract_sent_at
                  ? <>Skickat till appen {dateTime(f.contract_sent_at)}. Väntar på godkännande{f.contract_accepted_prev_at ? " (villkoren ändrades efter förra godkännandet, så den anställde behöver godkänna igen)" : ""}.</>
                  : f.profile_id ? "Inte skickat till appen än." : "Bjud in den anställde till appen för att kunna skicka avtalet digitalt."}
            </div>
          )}
          {f.contract_signed_at && <div style={{ fontSize: 13, color: P.muted }}>Avtalet markerat som signerat {longDate(f.contract_signed_at)}. Spara för att behålla markeringen.</div>}
        </div>
      )}
    </div>
  );
}
const sect: React.CSSProperties = { fontFamily: "Outfit, sans-serif", fontSize: 17, fontWeight: 600, color: P.ink, margin: "0 0 12px" };
