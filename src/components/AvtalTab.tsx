import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/lib/auth";
import { isStaff } from "@/lib/permissions";
import { sanitizeStorageName } from "@/lib/storage";
import { confirmDialog } from "@/components/ConfirmDialog";
import { Chip, Field, Notice, P, btn, card, grid, inp } from "@/components/personal/ui";
import { type Contract, type ContractPrice, fmtKr, isMissingTidTable, tidError } from "@/lib/tidrapport";
import { longDate, ymd } from "@/lib/personal";

/**
 * Avtal per förening: vad som ingår, fastpris, timpris för extraarbete, giltighetstid och avtalsfil.
 * Admin redigerar. Medarbetare ser avtalet men aldrig priserna (egen tabell, bara admin — tidrapport-avtal.sql).
 * Se CLAUDE.md, "Tidrapport och avtal".
 */
export function AvtalTab({ propertyId }: { propertyId: string }) {
  const { profile } = useAuth();
  const isAdmin = profile?.role === "admin";
  const qc = useQueryClient();
  const [editing, setEditing] = useState<string | "new" | null>(null);

  const q = useQuery({
    queryKey: ["property-contracts-full", propertyId],
    enabled: isStaff(profile?.role),
    queryFn: async () => {
      const { data, error } = await supabase.from("property_contracts").select("*").eq("property_id", propertyId).order("valid_from", { ascending: false });
      if (error) throw error;
      const contracts = (data ?? []) as Contract[];
      let prices = new Map<string, ContractPrice>();
      if (isAdmin && contracts.length) {
        const pr = await supabase.from("property_contract_prices").select("*").in("contract_id", contracts.map((c) => c.id));
        if (!pr.error) prices = new Map(((pr.data ?? []) as ContractPrice[]).map((x) => [x.contract_id, x]));
      }
      return { contracts, prices };
    },
  });

  const refresh = () => { qc.invalidateQueries({ queryKey: ["property-contracts-full", propertyId] }); qc.invalidateQueries({ queryKey: ["property-contracts"] }); qc.invalidateQueries({ queryKey: ["property-contract-prices"] }); };

  const del = useMutation({
    mutationFn: async (c: Contract) => {
      const { data, error } = await supabase.from("property_contracts").delete().eq("id", c.id).select("id");
      if (error) throw error;
      if (!data || data.length === 0) throw new Error("Avtalet raderades inte.");
      if (c.file_path) await supabase.storage.from("property-contracts").remove([c.file_path]);
    },
    onSuccess: () => { toast.success("Avtalet är raderat."); refresh(); },
    onError: (e) => toast.error(tidError(e)),
  });

  const openFile = async (c: Contract) => {
    if (!c.file_path) return;
    const { data, error } = await supabase.storage.from("property-contracts").createSignedUrl(c.file_path, 120);
    if (error || !data) return toast.error("Kunde inte öppna filen.");
    window.open(data.signedUrl, "_blank", "noopener");
  };

  if (!isStaff(profile?.role)) return <Notice>Avtal är bara för personal.</Notice>;
  if (q.error && isMissingTidTable(q.error)) return <Notice>Avtalen är inte påslagna ännu. Kör <b>tidrapport-avtal.sql</b> i Supabase.</Notice>;

  const today = ymd(new Date());
  const contracts = q.data?.contracts ?? [];
  const overlap = contracts.some((a, i) => contracts.some((b, j) => j > i && a.valid_from <= (b.valid_to ?? "9999-12-31") && b.valid_from <= (a.valid_to ?? "9999-12-31")));

  return (
    <div style={{ display: "grid", gap: 14, maxWidth: 820 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <div style={{ fontFamily: "Outfit, sans-serif", fontSize: 20, fontWeight: 600, color: P.ink }}>Avtal</div>
        {isAdmin && editing === null && <button type="button" style={btn("primary")} onClick={() => setEditing("new")}>+ Nytt avtal</button>}
      </div>
      {overlap && <Notice>Två avtal gäller samma dag. Tiden kopplas till det som startade senast — justera datumen om det inte stämmer.</Notice>}
      {isAdmin && editing !== null && (
        <ContractForm propertyId={propertyId} existing={contracts.find((c) => c.id === editing) ?? null} price={editing !== "new" ? q.data?.prices.get(editing) ?? null : null}
          onDone={() => { setEditing(null); refresh(); }} onCancel={() => setEditing(null)} />
      )}
      {q.isLoading && <div style={{ color: P.muted }}>Laddar …</div>}
      {!q.isLoading && contracts.length === 0 && editing === null && <div style={{ ...card, color: P.muted }}>Inget avtal är inlagt. Tid som rapporteras blir debiterbar som standard.</div>}
      {contracts.map((c) => {
        const pr = q.data?.prices.get(c.id);
        const active = c.valid_from <= today && (!c.valid_to || c.valid_to >= today);
        return (
          <div key={c.id} style={{ ...card, display: "grid", gap: 8 }}>
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <div style={{ fontFamily: "Outfit, sans-serif", fontSize: 18, fontWeight: 600, color: P.ink }}>{c.title}</div>
              {active ? <Chip bg={P.okBg} fg={P.ok}>Gäller nu</Chip> : <Chip>{c.valid_from > today ? "Kommande" : "Avslutat"}</Chip>}
            </div>
            <div style={{ fontSize: 13.5, color: P.muted }}>{longDate(c.valid_from)} – {c.valid_to ? longDate(c.valid_to) : "tillsvidare"}</div>
            {c.scope_text && <div style={{ whiteSpace: "pre-wrap", fontSize: 14.5, color: P.ink }}><b>Ingår:</b> {c.scope_text}</div>}
            {isAdmin && pr && (
              <div style={{ display: "flex", gap: 18, flexWrap: "wrap", fontSize: 14, color: P.ink }}>
                {pr.fixed_fee_amount != null && <span>Fastpris: <b>{fmtKr(pr.fixed_fee_amount)}</b> / {pr.fixed_fee_period === "ar" ? "år" : "månad"}</span>}
                {pr.hourly_rate != null && <span>Timpris extra: <b>{fmtKr(pr.hourly_rate)}</b></span>}
                <span style={{ color: P.muted }}>exkl. {pr.vat_rate} % moms</span>
              </div>
            )}
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {c.file_path && <button type="button" style={btn("ghost", true)} onClick={() => openFile(c)}>📎 {c.file_name ?? "Avtalsfil"}</button>}
              {isAdmin && <button type="button" style={btn("ghost", true)} onClick={() => setEditing(c.id)}>Ändra</button>}
              {isAdmin && <button type="button" style={btn("danger", true)} onClick={async () => { if (await confirmDialog({ title: "Radera avtalet?", message: `"${c.title}" raderas. Tid som redan rapporterats behålls men förlorar kopplingen till avtalet.`, confirmLabel: "Radera", danger: true })) del.mutate(c); }}>Radera</button>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function ContractForm({ propertyId, existing, price, onDone, onCancel }: { propertyId: string; existing: Contract | null; price: ContractPrice | null; onDone: () => void; onCancel: () => void }) {
  const { profile } = useAuth();
  const [title, setTitle] = useState(existing?.title ?? "Huvudavtal");
  const [scope, setScope] = useState(existing?.scope_text ?? "");
  const [from, setFrom] = useState(existing?.valid_from ?? ymd(new Date()));
  const [to, setTo] = useState(existing?.valid_to ?? "");
  const [fee, setFee] = useState(price?.fixed_fee_amount != null ? String(price.fixed_fee_amount) : "");
  const [period, setPeriod] = useState<"manad" | "ar">(price?.fixed_fee_period ?? "manad");
  const [rate, setRate] = useState(price?.hourly_rate != null ? String(price.hourly_rate) : "");
  const [vat, setVat] = useState(String(price?.vat_rate ?? 25));
  const [file, setFile] = useState<File | null>(null);
  const num = (s: string) => (s.trim() === "" ? null : Number(s.replace(/\s/g, "").replace(",", ".")));

  const save = useMutation({
    mutationFn: async () => {
      if (!title.trim()) throw new Error("Ge avtalet ett namn.");
      if (to && to < from) throw new Error("Slutdatum ligger före startdatum.");
      const feeN = num(fee), rateN = num(rate), vatN = num(vat);
      if ([feeN, rateN, vatN].some((n) => n != null && !Number.isFinite(n))) throw new Error("Priser och moms ska vara siffror.");
      const row: Record<string, unknown> = { property_id: propertyId, title: title.trim(), scope_text: scope.trim() || null, valid_from: from, valid_to: to || null, updated_at: new Date().toISOString() };
      let id = existing?.id;
      if (id) {
        const { data, error } = await supabase.from("property_contracts").update(row).eq("id", id).select("id");
        if (error) throw error;
        if (!data || data.length === 0) throw new Error("Ändringen sparades inte.");
      } else {
        const { data, error } = await supabase.from("property_contracts").insert({ ...row, created_by: profile?.id }).select("id");
        if (error) throw error;
        if (!data || data.length === 0) throw new Error("Avtalet sparades inte.");
        id = data[0].id as string;
      }
      if (file) {
        const path = `${propertyId}/${id}/${Date.now()}-${sanitizeStorageName(file.name)}`;
        const up = await supabase.storage.from("property-contracts").upload(path, file, { upsert: false });
        if (up.error) throw up.error;
        if (existing?.file_path) await supabase.storage.from("property-contracts").remove([existing.file_path]);
        const { data, error } = await supabase.from("property_contracts").update({ file_path: path, file_name: file.name }).eq("id", id).select("id");
        if (error) throw error;
        if (!data || data.length === 0) throw new Error("Filen kopplades inte till avtalet.");
      }
      const pr = await supabase.from("property_contract_prices").upsert({ contract_id: id, fixed_fee_amount: feeN, fixed_fee_period: period, hourly_rate: rateN, vat_rate: vatN ?? 25, updated_at: new Date().toISOString() }, { onConflict: "contract_id" }).select("contract_id");
      if (pr.error) throw pr.error;
      if (!pr.data || pr.data.length === 0) throw new Error("Priserna sparades inte.");
    },
    onSuccess: () => { toast.success("Avtalet är sparat."); onDone(); },
    onError: (e) => toast.error(tidError(e)),
  });

  return (
    <div style={{ ...card, display: "grid", gap: 14, border: `1px solid ${P.accent}` }}>
      <div style={grid(220)}>
        <Field label="Namn"><input style={inp} value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
        <Field label="Gäller från"><input style={inp} type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="Gäller till" hint="Tomt = tillsvidare"><input style={inp} type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
      </div>
      <Field label="Vad ingår i avtalet"><textarea style={{ ...inp, height: 110, padding: 10, fontFamily: "inherit", resize: "vertical" }} value={scope} onChange={(e) => setScope(e.target.value)} placeholder="T.ex. Felanmälningshantering, ronderingar, kontakt med entreprenörer …" /></Field>
      <div style={grid(170)}>
        <Field label="Fastpris (kr, exkl. moms)"><input style={inp} inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value)} /></Field>
        <Field label="Per"><select style={inp} value={period} onChange={(e) => setPeriod(e.target.value as "manad" | "ar")}><option value="manad">Månad</option><option value="ar">År</option></select></Field>
        <Field label="Timpris extra (kr/tim)" hint="Ett timpris per avtal"><input style={inp} inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} /></Field>
        <Field label="Moms (%)"><input style={inp} inputMode="decimal" value={vat} onChange={(e) => setVat(e.target.value)} /></Field>
      </div>
      <Field label="Avtalsfil" hint={existing?.file_name ? `Nu: ${existing.file_name} — välj ny fil för att ersätta` : undefined}>
        <input type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </Field>
      <div style={{ display: "flex", gap: 8 }}>
        <button type="button" style={btn("primary")} disabled={save.isPending} onClick={() => save.mutate()}>{save.isPending ? "Sparar …" : "Spara avtal"}</button>
        <button type="button" style={btn()} onClick={onCancel}>Avbryt</button>
      </div>
    </div>
  );
}
