import { Fragment, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { type Employee, type EntryLog, type TimeEntry, OT_LABEL, dayLabel, fmtDur, hm, isoToLocalParts, localToIso, workedMinutes, ymd } from "@/lib/personal";
import { Chip, Field, P, btn, card, grid, inp } from "./ui";

type Edit = { id?: string; employee_id: string; date: string; in: string; out: string; brk: string; ot: string; note: string; reason: string };

/** Tidlistan för en månad. Admin kan rätta eller lägga till en tid — anledning krävs och sparas i ändringsloggen. */
export function PersonalTider({ employees }: { employees: Employee[] }) {
  const qc = useQueryClient();
  const [month, setMonth] = useState(() => ymd(new Date()).slice(0, 7));
  const [who, setWho] = useState("");
  const [edit, setEdit] = useState<Edit | null>(null);
  const [openLog, setOpenLog] = useState<string | null>(null);

  const range = () => {
    const [y, m] = month.split("-").map(Number);
    return { from: new Date(y, m - 1, 1).toISOString(), to: new Date(y, m, 1).toISOString() };
  };
  const q = useQuery({
    queryKey: ["personal", "tider", month],
    queryFn: async () => {
      const { from, to } = range();
      const [e, l] = await Promise.all([
        supabase.from("time_entries").select("*").gte("clock_in", from).lt("clock_in", to).order("clock_in", { ascending: false }),
        supabase.from("time_entry_log").select("*").gte("created_at", from).order("created_at"),
      ]);
      if (e.error) throw e.error;
      return { entries: (e.data ?? []) as TimeEntry[], logs: (l.data ?? []) as EntryLog[] };
    },
  });
  const entries = (q.data?.entries ?? []).filter((e) => !who || e.employee_id === who);
  const logs = q.data?.logs ?? [];
  const name = (id: string) => employees.find((e) => e.id === id)?.full_name ?? "—";
  const total = entries.reduce((a, e) => a + workedMinutes(e), 0);

  const save = useMutation({
    mutationFn: async (d: Edit) => {
      if (!d.employee_id || !d.date || !d.in) throw new Error("Välj anställd, datum och starttid.");
      if (!d.reason.trim()) throw new Error("Skriv en anledning — den sparas i ändringsloggen.");
      const cin = localToIso(d.date, d.in);
      let cout: string | null = null;
      if (d.out) {
        cout = localToIso(d.date, d.out);
        if (new Date(cout) <= new Date(cin)) cout = new Date(new Date(cout).getTime() + 86_400_000).toISOString();
      }
      const ot = Math.max(0, Number(d.ot) || 0);
      const row = {
        employee_id: d.employee_id,
        clock_in: cin,
        clock_out: cout,
        break_minutes: Math.max(0, Number(d.brk) || 0),
        overtime_minutes: ot,
        note: d.note.trim() || null,
        last_edit_reason: d.reason.trim(),
        updated_at: new Date().toISOString(),
      };
      if (d.id) {
        const cur = entries.find((e) => e.id === d.id);
        const status = ot === 0 ? "ingen" : cur && cur.overtime_minutes === ot && cur.overtime_status !== "ingen" ? cur.overtime_status : "godkand";
        const { data, error } = await supabase.from("time_entries").update({ ...row, overtime_status: status }).eq("id", d.id).select("id");
        if (error) throw error;
        if (!data || data.length === 0) throw new Error("Ändringen sparades inte (saknar behörighet).");
      } else {
        const { data, error } = await supabase.from("time_entries").insert({ ...row, source: "admin", actual_out: cout, overtime_status: ot > 0 ? "godkand" : "ingen" }).select("id");
        if (error) throw error;
        if (!data || data.length === 0) throw new Error("Tiden sparades inte.");
      }
    },
    onSuccess: () => {
      toast.success("Sparat. Ändringen finns i loggen.");
      setEdit(null);
      qc.invalidateQueries({ queryKey: ["personal"] });
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const startEdit = (e?: TimeEntry) => {
    if (!e) return setEdit({ employee_id: who || employees.find((x) => x.active)?.id || "", date: ymd(new Date()), in: "08:00", out: "16:00", brk: "30", ot: "0", note: "", reason: "" });
    const a = isoToLocalParts(e.clock_in);
    setEdit({ id: e.id, employee_id: e.employee_id, date: a.date, in: a.time, out: e.clock_out ? hm(e.clock_out) : "", brk: String(e.break_minutes), ot: String(e.overtime_minutes), note: e.note ?? "", reason: "" });
  };

  return (
    <div style={{ display: "grid", gap: 14 }}>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "end" }}>
        <div style={{ width: 170 }}><Field label="Månad"><input style={inp} type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></Field></div>
        <div style={{ width: 220 }}><Field label="Anställd"><select style={inp} value={who} onChange={(e) => setWho(e.target.value)}><option value="">Alla</option>{employees.map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}</select></Field></div>
        <span style={{ flex: 1 }} />
        <button type="button" style={btn("primary")} onClick={() => startEdit()}>+ Lägg till tid</button>
      </div>

      {edit && (
        <div style={{ ...card, borderColor: P.accent, borderWidth: 2 }}>
          <h3 style={{ fontFamily: "Outfit, sans-serif", fontSize: 17, margin: "0 0 12px", color: P.ink }}>{edit.id ? "Rätta tid" : "Lägg till tid"}</h3>
          <div style={grid(150)}>
            <Field label="Anställd"><select style={inp} value={edit.employee_id} disabled={!!edit.id} onChange={(e) => setEdit({ ...edit, employee_id: e.target.value })}>{employees.map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}</select></Field>
            <Field label="Datum"><input style={inp} type="date" value={edit.date} onChange={(e) => setEdit({ ...edit, date: e.target.value })} /></Field>
            <Field label="In"><input style={inp} type="time" value={edit.in} onChange={(e) => setEdit({ ...edit, in: e.target.value })} /></Field>
            <Field label="Ut" hint="Tomt = pågår"><input style={inp} type="time" value={edit.out} onChange={(e) => setEdit({ ...edit, out: e.target.value })} /></Field>
            <Field label="Rast (min)"><input style={inp} inputMode="numeric" value={edit.brk} onChange={(e) => setEdit({ ...edit, brk: e.target.value.replace(/\D/g, "") })} /></Field>
            <Field label="Övertid (min)" hint="Räknas som godkänd"><input style={inp} inputMode="numeric" value={edit.ot} onChange={(e) => setEdit({ ...edit, ot: e.target.value.replace(/\D/g, "") })} /></Field>
          </div>
          <div style={{ ...grid(260), marginTop: 14 }}>
            <Field label="Notering"><input style={inp} value={edit.note} onChange={(e) => setEdit({ ...edit, note: e.target.value })} /></Field>
            <Field label="Anledning till ändringen *" hint="Obligatorisk. Sparas i ändringsloggen, t.ex. ”Glömde stämpla ut”."><input style={inp} value={edit.reason} onChange={(e) => setEdit({ ...edit, reason: e.target.value })} /></Field>
          </div>
          <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
            <button type="button" style={btn("primary")} disabled={save.isPending} onClick={() => save.mutate(edit)}>{save.isPending ? "Sparar …" : "Spara"}</button>
            <button type="button" style={btn()} onClick={() => setEdit(null)}>Avbryt</button>
          </div>
        </div>
      )}

      <div style={{ ...card, padding: 0, overflowX: "auto" }}>
        <table style={{ width: "100%", minWidth: 760, borderCollapse: "collapse", fontSize: 13.5 }}>
          <thead><tr>{["Datum", "Anställd", "In", "Ut", "Rast", "Arbetad", "Övertid", "Notering", ""].map((h) => <th key={h} style={{ textAlign: "left", padding: "10px 10px", fontSize: 12, color: P.muted, borderBottom: `1px solid ${P.line}` }}>{h}</th>)}</tr></thead>
          <tbody>
            {q.isLoading && <tr><td colSpan={9} style={{ padding: 16, color: P.muted }}>Laddar …</td></tr>}
            {!q.isLoading && entries.length === 0 && <tr><td colSpan={9} style={{ padding: 16, color: P.muted }}>Inga tider den här månaden.</td></tr>}
            {entries.map((e) => {
              const changes = logs.filter((l) => l.entry_id === e.id && l.action === "andrad");
              return (
                <Fragment key={e.id}>
                  <tr style={{ borderTop: `1px solid ${P.line}` }}>
                    <td style={cell}>{dayLabel(e.clock_in)}</td>
                    <td style={{ ...cell, fontWeight: 600 }}>{name(e.employee_id)}{e.source === "admin" && <> <Chip>Inlagd av admin</Chip></>}</td>
                    <td style={cell}>{hm(e.clock_in)}</td>
                    <td style={cell}>{e.clock_out ? hm(e.clock_out) : <Chip bg={P.okBg} fg={P.ok}>pågår</Chip>}</td>
                    <td style={cell}>{e.break_minutes} min</td>
                    <td style={cell}>{fmtDur(workedMinutes(e))}</td>
                    <td style={cell}>{e.overtime_minutes > 0 ? <Chip bg={e.overtime_status === "godkand" ? P.okBg : e.overtime_status === "avslagen" ? P.redBg : P.amberBg} fg={e.overtime_status === "godkand" ? P.ok : e.overtime_status === "avslagen" ? P.red : P.amber}>{e.overtime_minutes} min · {OT_LABEL[e.overtime_status]}</Chip> : "—"}</td>
                    <td style={{ ...cell, maxWidth: 220, color: P.muted }}>{e.note}</td>
                    <td style={{ ...cell, whiteSpace: "nowrap" }}>
                      <button type="button" style={btn("ghost", true)} onClick={() => startEdit(e)}>Rätta</button>
                      {changes.length > 0 && <button type="button" style={{ ...btn("ghost", true), marginLeft: 6 }} onClick={() => setOpenLog(openLog === e.id ? null : e.id)}>Ändrad ({changes.length})</button>}
                    </td>
                  </tr>
                  {openLog === e.id && (
                    <tr><td colSpan={9} style={{ background: "#FAFBFA", padding: "8px 14px", fontSize: 13 }}>
                      {changes.map((l) => (
                        <div key={l.id} style={{ padding: "3px 0" }}>
                          {new Date(l.created_at).toLocaleString("sv-SE")} · {l.actor_name ?? "—"}: {hm(l.old_value?.clock_in as string)}–{l.old_value?.clock_out ? hm(l.old_value.clock_out as string) : "pågår"} → {hm(l.new_value?.clock_in as string)}–{l.new_value?.clock_out ? hm(l.new_value.clock_out as string) : "pågår"}{l.reason ? ` · ”${l.reason}”` : ""}
                        </div>
                      ))}
                    </td></tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      <div style={{ fontSize: 14, color: P.muted }}>Summa i listan: <strong style={{ color: P.ink }}>{fmtDur(total)}</strong> (godkänd övertid ingår).</div>
    </div>
  );
}
const cell: React.CSSProperties = { padding: "9px 10px", verticalAlign: "top" };
