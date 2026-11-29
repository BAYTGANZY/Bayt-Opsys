import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { confirmDialog } from "@/components/ConfirmDialog";
import { type Employee, type Shift, addDays, dayLabel, hm, isMissingTable, isoToLocalParts, isoWeek, localToIso, mondayOf, shiftWarnings, ymd } from "@/lib/personal";
import { usePropertyNames } from "@/hooks/usePersonal";
import { Field, Notice, P, btn, card, grid, inp } from "./ui";

type Draft = { id?: string; employee_id: string; date: string; start: string; end: string; property_id: string; note: string; repeat: number };

/** Veckoschema: en rad per anställd, en kolumn per dag. Klick på en tom ruta lägger ett pass, klick på ett pass ändrar det. */
export function PersonalSchema({ employees }: { employees: Employee[] }) {
  const qc = useQueryClient();
  const props = usePropertyNames().data ?? [];
  const [monday, setMonday] = useState(() => mondayOf(new Date()));
  const [draft, setDraft] = useState<Draft | null>(null);
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(monday, i)), [monday]);
  const active = employees.filter((e) => e.active);

  const q = useQuery({
    queryKey: ["personal", "shifts", ymd(monday)],
    queryFn: async () => {
      const from = addDays(monday, -2).toISOString();
      const to = addDays(monday, 9).toISOString();
      const { data, error } = await supabase.from("shifts").select("*").gte("starts_at", from).lt("starts_at", to).order("starts_at");
      if (error) throw error;
      return (data ?? []) as Shift[];
    },
  });
  const shifts = q.data ?? [];
  const inWeek = (s: Shift) => {
    const d = new Date(s.starts_at);
    return d >= monday && d < addDays(monday, 7);
  };

  const done = () => {
    qc.invalidateQueries({ queryKey: ["personal"] });
    setDraft(null);
  };
  const save = useMutation({
    mutationFn: async (d: Draft) => {
      if (!d.date || !d.start || !d.end) throw new Error("Fyll i datum, start och slut.");
      const mk = (date: string) => {
        const s = localToIso(date, d.start);
        let e = localToIso(date, d.end);
        if (new Date(e) <= new Date(s)) e = localToIso(ymd(addDays(new Date(`${date}T00:00:00`), 1)), d.end); // pass över midnatt
        return { employee_id: d.employee_id, property_id: d.property_id || null, starts_at: s, ends_at: e, note: d.note.trim() || null };
      };
      if (d.id) {
        const { data, error } = await supabase.from("shifts").update(mk(d.date)).eq("id", d.id).select("id");
        if (error) throw error;
        if (!data || data.length === 0) throw new Error("Passet sparades inte (saknar behörighet).");
        return;
      }
      const rows = Array.from({ length: Math.max(0, d.repeat) + 1 }, (_, i) => mk(ymd(addDays(new Date(`${d.date}T00:00:00`), i * 7))));
      const { data, error } = await supabase.from("shifts").insert(rows).select("id");
      if (error) throw error;
      if (!data || data.length !== rows.length) throw new Error("Alla pass sparades inte.");
    },
    onSuccess: () => {
      toast.success("Passet sparades.");
      done();
    },
    onError: (e) => toast.error((e as Error).message),
  });
  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await supabase.from("shifts").delete().eq("id", id).select("id");
      if (error) throw error;
      if (!data || data.length === 0) throw new Error("Passet raderades inte.");
    },
    onSuccess: () => {
      toast.success("Passet raderades.");
      done();
    },
    onError: (e) => toast.error((e as Error).message),
  });
  const copyPrev = useMutation({
    mutationFn: async () => {
      const prev = addDays(monday, -7);
      const { data, error } = await supabase.from("shifts").select("*").gte("starts_at", prev.toISOString()).lt("starts_at", monday.toISOString());
      if (error) throw error;
      const rows = ((data ?? []) as Shift[]).map((s) => {
        const a = isoToLocalParts(s.starts_at);
        const b = isoToLocalParts(s.ends_at);
        const nd = ymd(addDays(new Date(`${a.date}T00:00:00`), 7));
        const ne = ymd(addDays(new Date(`${b.date}T00:00:00`), 7));
        return { employee_id: s.employee_id, property_id: s.property_id, starts_at: localToIso(nd, a.time), ends_at: localToIso(ne, b.time), note: s.note };
      });
      if (rows.length === 0) throw new Error("Förra veckan har inga pass att kopiera.");
      const ins = await supabase.from("shifts").insert(rows).select("id");
      if (ins.error) throw ins.error;
      return rows.length;
    },
    onSuccess: (n) => {
      toast.success(`${n} pass kopierades från förra veckan.`);
      done();
    },
    onError: (e) => toast.error((e as Error).message),
  });

  if (q.error && isMissingTable(q.error)) return <Notice>Schemat är inte aktiverat ännu — kör personal-tid.sql i databasen.</Notice>;
  if (active.length === 0) return <Notice>Lägg först in en anställd under fliken Anställda.</Notice>;

  const open = (employee_id: string, date: Date, s?: Shift) => {
    if (s) {
      const a = isoToLocalParts(s.starts_at);
      const b = isoToLocalParts(s.ends_at);
      setDraft({ id: s.id, employee_id, date: a.date, start: a.time, end: b.time, property_id: s.property_id ?? "", note: s.note ?? "", repeat: 0 });
    } else setDraft({ employee_id, date: ymd(date), start: "08:00", end: "16:00", property_id: "", note: "", repeat: 0 });
  };

  const warn = draft && draft.date && draft.start && draft.end
    ? shiftWarnings(
        { id: draft.id ?? "ny", employee_id: draft.employee_id, property_id: null, note: null, starts_at: localToIso(draft.date, draft.start), ends_at: new Date(localToIso(draft.date, draft.end)) > new Date(localToIso(draft.date, draft.start)) ? localToIso(draft.date, draft.end) : localToIso(ymd(addDays(new Date(`${draft.date}T00:00:00`), 1)), draft.end) },
        shifts,
      )
    : [];

  return (
    <div style={{ display: "grid", gap: 14 }}>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <button type="button" style={btn()} onClick={() => setMonday(addDays(monday, -7))}>← Förra</button>
        <strong style={{ fontFamily: "Outfit, sans-serif", fontSize: 18, color: P.ink, minWidth: 190, textAlign: "center" }}>Vecka {isoWeek(monday)} · {monday.getFullYear()}</strong>
        <button type="button" style={btn()} onClick={() => setMonday(addDays(monday, 7))}>Nästa →</button>
        <button type="button" style={btn()} onClick={() => setMonday(mondayOf(new Date()))}>Idag</button>
        <span style={{ flex: 1 }} />
        <button type="button" style={btn()} disabled={copyPrev.isPending} onClick={async () => { if (await confirmDialog({ title: "Kopiera förra veckans schema hit?", message: "Alla pass från förra veckan läggs till i den här veckan. Redan lagda pass ändras inte.", confirmLabel: "Kopiera" })) copyPrev.mutate(); }}>Kopiera förra veckan</button>
      </div>

      <div style={{ ...card, padding: 0, overflowX: "auto" }}>
        <table style={{ width: "100%", minWidth: 860, borderCollapse: "collapse", tableLayout: "fixed" }}>
          <thead>
            <tr>
              <th style={{ ...th, width: 150 }}>Anställd</th>
              {days.map((d) => <th key={d.toISOString()} style={th}>{dayLabel(d)}</th>)}
            </tr>
          </thead>
          <tbody>
            {active.map((e) => (
              <tr key={e.id}>
                <td style={{ ...td, fontWeight: 600, color: P.ink }}>{e.full_name}{e.hours_per_week != null && <div style={{ fontSize: 11.5, color: P.muted, fontWeight: 500 }}>{e.hours_per_week} h/vecka</div>}</td>
                {days.map((d) => {
                  const mine = shifts.filter((s) => s.employee_id === e.id && inWeek(s) && new Date(s.starts_at).toDateString() === d.toDateString());
                  return (
                    <td key={d.toISOString()} style={{ ...td, cursor: "pointer", background: mine.length ? "#fff" : "#FAFBFA" }} onClick={() => open(e.id, d)}>
                      {mine.map((s) => (
                        <div key={s.id} onClick={(ev) => { ev.stopPropagation(); open(e.id, d, s); }} style={{ background: P.soft, border: `1px solid #CFE7C6`, borderRadius: 8, padding: "4px 7px", fontSize: 12.5, marginBottom: 4 }}>
                          <strong>{hm(s.starts_at)}–{hm(s.ends_at)}</strong>
                          {s.property_id && <div style={{ color: P.muted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{props.find((p) => p.id === s.property_id)?.name}</div>}
                        </div>
                      ))}
                      {mine.length === 0 && <span style={{ color: "#C5CBC7", fontSize: 18 }}>+</span>}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {draft && (
        <div style={{ ...card, borderColor: P.accent, borderWidth: 2 }}>
          <h3 style={{ fontFamily: "Outfit, sans-serif", fontSize: 17, margin: "0 0 12px", color: P.ink }}>{draft.id ? "Ändra pass" : "Nytt pass"}</h3>
          <div style={grid(160)}>
            <Field label="Anställd"><select style={inp} value={draft.employee_id} onChange={(e) => setDraft({ ...draft, employee_id: e.target.value })}>{active.map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}</select></Field>
            <Field label="Datum"><input style={inp} type="date" value={draft.date} onChange={(e) => setDraft({ ...draft, date: e.target.value })} /></Field>
            <Field label="Start"><input style={inp} type="time" value={draft.start} onChange={(e) => setDraft({ ...draft, start: e.target.value })} /></Field>
            <Field label="Slut"><input style={inp} type="time" value={draft.end} onChange={(e) => setDraft({ ...draft, end: e.target.value })} /></Field>
            <Field label="Fastighet"><select style={inp} value={draft.property_id} onChange={(e) => setDraft({ ...draft, property_id: e.target.value })}><option value="">—</option>{props.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
            {!draft.id && <Field label="Upprepa" hint="Samma pass samma veckodag"><select style={inp} value={draft.repeat} onChange={(e) => setDraft({ ...draft, repeat: Number(e.target.value) })}>{[0, 1, 2, 3, 4, 7, 11].map((n) => <option key={n} value={n}>{n === 0 ? "Bara en gång" : `${n} veckor till`}</option>)}</select></Field>}
          </div>
          <div style={{ marginTop: 14 }}><Field label="Instruktion till den anställde" hint="Syns i hens mobil, t.ex. ”Städa trapphus 3 och tvättstugan”."><textarea style={{ ...inp, height: 74, padding: 10, fontFamily: "inherit" }} value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} /></Field></div>
          {warn.length > 0 && <div style={{ marginTop: 12 }}><Notice>{warn.map((w) => <div key={w}>⚠ {w}</div>)}</Notice></div>}
          <div style={{ display: "flex", gap: 8, marginTop: 14, flexWrap: "wrap" }}>
            <button type="button" style={btn("primary")} disabled={save.isPending} onClick={() => save.mutate(draft)}>{save.isPending ? "Sparar …" : "Spara pass"}</button>
            <button type="button" style={btn()} onClick={() => setDraft(null)}>Avbryt</button>
            {draft.id && <button type="button" style={btn("danger")} disabled={remove.isPending} onClick={async () => { if (await confirmDialog({ title: "Radera passet?", message: "Passet tas bort från schemat. Redan stämplade tider påverkas inte.", confirmLabel: "Radera", danger: true })) remove.mutate(draft.id!); }}>Radera pass</button>}
          </div>
        </div>
      )}
    </div>
  );
}

const th: React.CSSProperties = { padding: "10px 8px", fontSize: 12.5, textAlign: "left", color: P.muted, borderBottom: `1px solid ${P.line}`, fontWeight: 600, textTransform: "capitalize" };
const td: React.CSSProperties = { padding: 6, borderTop: `1px solid ${P.line}`, verticalAlign: "top", fontSize: 13.5, height: 62 };
