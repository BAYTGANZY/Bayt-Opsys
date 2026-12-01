import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/lib/auth";
import { isStaff } from "@/lib/permissions";
import { confirmDialog } from "@/components/ConfirmDialog";
import { Chip, Notice, P, btn, card, inp } from "@/components/personal/ui";
import { type ArendeKind, type Contract, type ContractPrice, type WorkTime, KIND_COLUMN, QUICK_MINUTES, contractOn, fmtKr, fmtMinutes, hoursDecimal, isMissingTidTable, sumMinutes, tidError } from "@/lib/tidrapport";
import { longDate, ymd } from "@/lib/personal";

/**
 * Tidrapport under loggen på felanmälan, besiktning och projekt. Bara admin och medarbetare (styrelse och
 * entreprenör ser ingenting). Medarbetare ser bara sin egen tid och aldrig kronor — databasen gör samma sak.
 * Tabeller: supabase-functions/tidrapport-avtal.sql. Fakturerad tid är låst (databasen vägrar ändring).
 */
export function ArendeTimeBox({ kind, id, propertyId }: { kind: ArendeKind; id: string; propertyId: string | null | undefined }) {
  const { profile } = useAuth();
  const qc = useQueryClient();
  const role = profile?.role;
  const isAdmin = role === "admin";
  const allowed = isStaff(role);

  const [date, setDate] = useState(ymd(new Date()));
  const [minutes, setMinutes] = useState<number | null>(null);
  const [custom, setCustom] = useState("");
  const [billable, setBillable] = useState(true);
  const [comment, setComment] = useState("");
  const [editing, setEditing] = useState<string | null>(null);

  const rowsQ = useQuery({
    queryKey: ["work-time", kind, id],
    enabled: allowed,
    queryFn: async (): Promise<WorkTime[]> => {
      const { data, error } = await supabase.from("work_time_entries").select("*").eq(KIND_COLUMN[kind], id).order("performed_on", { ascending: false }).order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as WorkTime[];
    },
  });

  // Avtalet och priset för föreningen. Läsfel sväljs: saknas tabellen ska rutan fortfarande fungera.
  const contractsQ = useQuery({
    queryKey: ["property-contracts", propertyId ?? null],
    enabled: allowed && !!propertyId,
    queryFn: async (): Promise<Contract[]> => {
      const { data, error } = await supabase.from("property_contracts").select("*").eq("property_id", propertyId!);
      return error ? [] : ((data ?? []) as Contract[]);
    },
  });
  const contract = contractOn(contractsQ.data ?? [], ymd(new Date()));
  const priceQ = useQuery({
    queryKey: ["property-contract-prices", contract?.id ?? null],
    enabled: isAdmin && !!contract,
    queryFn: async (): Promise<ContractPrice | null> => {
      const { data, error } = await supabase.from("property_contract_prices").select("*").eq("contract_id", contract!.id).maybeSingle();
      return error ? null : ((data as ContractPrice | null) ?? null);
    },
  });
  const rate = priceQ.data?.hourly_rate ?? null;

  const reset = () => { setMinutes(null); setCustom(""); setComment(""); setEditing(null); setDate(ymd(new Date())); };
  const effMinutes = custom.trim() ? Math.round(Number(custom.replace(",", ".")) * 60) : minutes;

  const save = useMutation({
    mutationFn: async () => {
      if (!propertyId) throw new Error("Välj fastighet för ärendet först och spara.");
      if (!effMinutes || !Number.isFinite(effMinutes) || effMinutes <= 0) throw new Error("Välj hur lång tid du lagt, eller skriv egen tid i timmar.");
      if (effMinutes > 1440) throw new Error("Max 24 timmar per rad.");
      const payload = { performed_on: date, minutes: effMinutes, billable, invoice_comment: comment.trim() || null };
      if (editing) {
        const { data, error } = await supabase.from("work_time_entries").update(payload).eq("id", editing).select("id");
        if (error) throw error;
        if (!data || data.length === 0) throw new Error("Ändringen sparades inte — du har inte behörighet till den här raden.");
      } else {
        const { data, error } = await supabase.from("work_time_entries").insert({ ...payload, [KIND_COLUMN[kind]]: id, arende_kind: kind, property_id: propertyId }).select("id");
        if (error) throw error;
        if (!data || data.length === 0) throw new Error("Tiden sparades inte — du har inte behörighet.");
      }
    },
    onSuccess: () => { toast.success(editing ? "Tiden är ändrad." : "Tiden är sparad."); reset(); qc.invalidateQueries({ queryKey: ["work-time"] }); },
    onError: (e) => toast.error(tidError(e)),
  });

  const del = useMutation({
    mutationFn: async (rowId: string) => {
      const { data, error } = await supabase.from("work_time_entries").delete().eq("id", rowId).select("id");
      if (error) throw error;
      if (!data || data.length === 0) throw new Error("Raden raderades inte.");
    },
    onSuccess: () => { toast.success("Raden är raderad."); qc.invalidateQueries({ queryKey: ["work-time"] }); },
    onError: (e) => toast.error(tidError(e)),
  });

  if (!allowed) return null;
  if (rowsQ.error && isMissingTidTable(rowsQ.error)) {
    return isAdmin ? <div style={{ maxWidth: 720 }}><Notice>Tidrapporten är inte påslagen ännu. Kör <b>tidrapport-avtal.sql</b> i Supabase så dyker den upp här.</Notice></div> : null;
  }

  const rows = rowsQ.data ?? [];
  const total = sumMinutes(rows);
  const open = rows.filter((r) => r.billable && !r.invoice_id);
  const openMin = sumMinutes(open);
  const included = sumMinutes(rows.filter((r) => !r.billable));

  const startEdit = (r: WorkTime) => {
    setEditing(r.id); setDate(r.performed_on); setBillable(r.billable); setComment(r.invoice_comment ?? "");
    const quick = QUICK_MINUTES.some(([m]) => m === r.minutes);
    setMinutes(quick ? r.minutes : null); setCustom(quick ? "" : String(r.minutes / 60).replace(".", ","));
  };

  return (
    <div style={{ ...card, maxWidth: 720, display: "grid", gap: 14 }}>
      <div style={{ display: "flex", gap: 14, alignItems: "flex-end", flexWrap: "wrap" }}>
        <div style={{ flex: 1, minWidth: 180 }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: P.muted, textTransform: "uppercase", letterSpacing: "0.06em" }}>Tidrapport</div>
          <div style={{ fontFamily: "Outfit, sans-serif", fontSize: 32, fontWeight: 700, color: P.ink, lineHeight: 1.1, marginTop: 2 }}>{total > 0 ? fmtMinutes(total) : "0 min"}</div>
          <div style={{ fontSize: 13, color: P.muted, marginTop: 2 }}>
            {isAdmin ? "på det här ärendet" : "din tid på det här ärendet"}
            {total > 0 && <> · {fmtMinutes(openMin)} att debitera{included > 0 ? ` · ${fmtMinutes(included)} ingår` : ""}</>}
          </div>
        </div>
        {isAdmin && rate != null && openMin > 0 && (
          <div style={{ textAlign: "right" }}>
            <div style={{ fontFamily: "Outfit, sans-serif", fontSize: 24, fontWeight: 700, color: P.green }}>{fmtKr((openMin / 60) * rate)}</div>
            <div style={{ fontSize: 12.5, color: P.muted }}>att fakturera, exkl. moms</div>
          </div>
        )}
      </div>

      {contract ? (
        <div style={{ fontSize: 13, color: P.muted, background: P.soft, border: `1px solid ${P.line}`, borderRadius: 10, padding: "8px 12px", lineHeight: 1.5 }}>
          <b style={{ color: P.ink }}>{contract.title}</b>{contract.scope_text ? <> · Ingår: {contract.scope_text.length > 140 ? `${contract.scope_text.slice(0, 140)}…` : contract.scope_text}</> : null}
          {isAdmin && rate != null && <> · Extraarbete: <b style={{ color: P.ink }}>{fmtKr(rate)}/tim</b></>}
        </div>
      ) : propertyId ? (
        <div style={{ fontSize: 13, color: P.muted }}>Inget avtal är inlagt för föreningen — tiden är debiterbar som standard.</div>
      ) : null}

      <div style={{ display: "grid", gap: 10 }}>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {QUICK_MINUTES.map(([m, label]) => (
            <button key={m} type="button" onClick={() => { setMinutes(m); setCustom(""); }} style={{ ...btn(minutes === m && !custom ? "primary" : "ghost", true), height: 38, padding: "0 16px" }}>{label}</button>
          ))}
          <input style={{ ...inp, width: 150, height: 38 }} inputMode="decimal" placeholder="Egen tid (tim)" value={custom} onChange={(e) => { setCustom(e.target.value); setMinutes(null); }} />
        </div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
          <input style={{ ...inp, width: 160, height: 38 }} type="date" value={date} max={ymd(new Date())} onChange={(e) => setDate(e.target.value || ymd(new Date()))} />
          <div style={{ display: "flex", border: `1px solid ${P.line}`, borderRadius: 8, overflow: "hidden" }}>
            <button type="button" onClick={() => setBillable(true)} style={{ height: 38, padding: "0 14px", border: "none", cursor: "pointer", fontFamily: "inherit", fontWeight: 600, fontSize: 13.5, background: billable ? P.green : "#fff", color: billable ? "#fff" : P.ink }}>Debiterbar</button>
            <button type="button" onClick={() => setBillable(false)} style={{ height: 38, padding: "0 14px", border: "none", cursor: "pointer", fontFamily: "inherit", fontWeight: 600, fontSize: 13.5, background: !billable ? P.ink : "#fff", color: !billable ? "#fff" : P.ink }}>Ingår i avtalet</button>
          </div>
        </div>
        <textarea style={{ ...inp, height: 76, padding: 10, fontFamily: "inherit", resize: "vertical" }} placeholder="Fakturakommentar — vad du gjorde, så som kunden ska läsa det" value={comment} onChange={(e) => setComment(e.target.value)} />
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <button type="button" style={btn("primary")} disabled={save.isPending || !effMinutes} onClick={() => save.mutate()}>{save.isPending ? "Sparar …" : editing ? "Spara ändring" : effMinutes ? `Spara ${fmtMinutes(effMinutes)}` : "Spara tid"}</button>
          {editing && <button type="button" style={btn()} onClick={reset}>Avbryt</button>}
        </div>
      </div>

      {rows.length > 0 && (
        <div style={{ display: "grid", gap: 8, borderTop: `1px solid ${P.line}`, paddingTop: 12 }}>
          {rows.map((r) => (
            <div key={r.id} style={{ display: "flex", gap: 10, alignItems: "flex-start", flexWrap: "wrap" }}>
              <div style={{ flex: 1, minWidth: 200 }}>
                <div style={{ fontWeight: 600, color: P.ink, fontSize: 14 }}>{fmtMinutes(r.minutes)} <span style={{ fontWeight: 400, color: P.muted }}>· {hoursDecimal(r.minutes)} tim · {longDate(r.performed_on)}{isAdmin && r.performed_by_name ? ` · ${r.performed_by_name}` : ""}</span></div>
                {r.invoice_comment && <div style={{ fontSize: 13.5, color: P.muted, marginTop: 2, whiteSpace: "pre-wrap" }}>{r.invoice_comment}</div>}
              </div>
              <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                {r.invoice_id ? <Chip bg={P.soft} fg={P.ink}>🔒 Fakturerad</Chip> : r.billable ? <Chip bg={P.okBg} fg={P.ok}>Debiterbar</Chip> : <Chip>Ingår</Chip>}
                {!r.invoice_id && <button type="button" style={btn("ghost", true)} onClick={() => startEdit(r)}>Ändra</button>}
                {!r.invoice_id && isAdmin && <button type="button" style={btn("danger", true)} disabled={del.isPending} onClick={async () => { if (await confirmDialog({ title: "Radera tidraden?", message: `${fmtMinutes(r.minutes)} den ${longDate(r.performed_on)} raderas.`, confirmLabel: "Radera", danger: true })) del.mutate(r.id); }}>Radera</button>}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
