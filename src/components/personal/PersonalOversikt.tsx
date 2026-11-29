import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { type Employee, type Shift, type TimeEntry, dateTime, dayLabel, fmtDur, hm, minutesBetween } from "@/lib/personal";
import { Chip, P, btn, card, h2 } from "./ui";

/** Vem är instämplad nu, vad väntar på godkännande och vad som behöver rättas. Allt hämtas för de senaste 14 dagarna. */
export function PersonalOversikt({ employees }: { employees: Employee[] }) {
  const qc = useQueryClient();
  const name = (id: string) => employees.find((e) => e.id === id)?.full_name ?? "—";

  const q = useQuery({
    queryKey: ["personal", "oversikt"],
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
    queryFn: async () => {
      const from = new Date(Date.now() - 14 * 86_400_000).toISOString();
      const [e, s] = await Promise.all([
        supabase.from("time_entries").select("*").gte("clock_in", from).order("clock_in", { ascending: false }),
        supabase.from("shifts").select("*").gte("starts_at", from).lte("starts_at", new Date(Date.now() + 86_400_000).toISOString()),
      ]);
      if (e.error) throw e.error;
      return { entries: (e.data ?? []) as TimeEntry[], shifts: (s.data ?? []) as Shift[] };
    },
  });

  const decide = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: "godkand" | "avslagen" }) => {
      const { data, error } = await supabase
        .from("time_entries")
        .update({ overtime_status: status, last_edit_reason: status === "godkand" ? "Övertid godkänd" : "Övertid avslagen", updated_at: new Date().toISOString() })
        .eq("id", id)
        .select("id");
      if (error) throw error;
      if (!data || data.length === 0) throw new Error("Ändringen sparades inte (saknar behörighet).");
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["personal"] });
      toast.success("Sparat.");
    },
    onError: (e) => toast.error((e as Error).message),
  });

  if (q.isLoading) return <p style={{ color: P.muted }}>Laddar …</p>;
  if (q.error) return <p style={{ color: P.red }}>Kunde inte läsa tiderna: {(q.error as Error).message}</p>;
  const { entries, shifts } = q.data!;
  const now = Date.now();

  const inNow = entries.filter((e) => !e.clock_out);
  const pending = entries.filter((e) => e.overtime_status === "vantar");
  const forgotten = inNow.filter((e) => now - new Date(e.clock_in).getTime() > 14 * 3_600_000);
  // Pass som redan slutat utan att någon stämplat in.
  const missed = shifts.filter((s) => new Date(s.ends_at).getTime() < now && !entries.some((e) => e.shift_id === s.id || (e.employee_id === s.employee_id && Math.abs(new Date(e.clock_in).getTime() - new Date(s.starts_at).getTime()) < 4 * 3_600_000)));
  const late = entries.filter((e) => {
    const s = shifts.find((x) => x.id === e.shift_id);
    return s && minutesBetween(s.starts_at, e.clock_in) > 10 && new Date(e.clock_in) > new Date(s.starts_at);
  });

  const Row = ({ children }: { children: React.ReactNode }) => <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center", padding: "9px 0", borderTop: `1px solid ${P.line}`, flexWrap: "wrap" }}>{children}</div>;

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div style={card}>
        <h3 style={h2}>Instämplade just nu ({inNow.length})</h3>
        {inNow.length === 0 ? <div style={{ color: P.muted, fontSize: 14 }}>Ingen är instämplad.</div> : inNow.map((e) => (
          <Row key={e.id}>
            <span><strong>{name(e.employee_id)}</strong> <span style={{ color: P.muted }}>sedan {hm(e.clock_in)} · {fmtDur(minutesBetween(e.clock_in, new Date(now).toISOString()))}</span></span>
            {forgotten.includes(e) && <Chip bg={P.redBg} fg={P.red}>Över 14 h — glömd utcheckning?</Chip>}
          </Row>
        ))}
      </div>

      <div style={card}>
        <h3 style={h2}>Övertid att ta ställning till ({pending.length})</h3>
        {pending.length === 0 ? <div style={{ color: P.muted, fontSize: 14 }}>Inget väntar.</div> : pending.map((e) => (
          <Row key={e.id}>
            <span style={{ minWidth: 0 }}>
              <strong>{name(e.employee_id)}</strong> · {dayLabel(e.clock_in)} · <strong>{fmtDur(e.overtime_minutes)}</strong>
              {e.note && <div style={{ color: P.muted, fontSize: 13.5 }}>”{e.note}”</div>}
            </span>
            <span style={{ display: "flex", gap: 8 }}>
              <button type="button" style={btn("primary", true)} disabled={decide.isPending} onClick={() => decide.mutate({ id: e.id, status: "godkand" })}>Godkänn</button>
              <button type="button" style={btn("danger", true)} disabled={decide.isPending} onClick={() => decide.mutate({ id: e.id, status: "avslagen" })}>Avslå</button>
            </span>
          </Row>
        ))}
      </div>

      <div style={card}>
        <h3 style={h2}>Behöver kollas</h3>
        {missed.length === 0 && late.length === 0 && forgotten.length === 0 ? <div style={{ color: P.muted, fontSize: 14 }}>Inget avviker de senaste 14 dagarna.</div> : (
          <>
            {missed.map((s) => <Row key={s.id}><span><strong>{name(s.employee_id)}</strong> · {dayLabel(s.starts_at)} {hm(s.starts_at)}–{hm(s.ends_at)}</span><Chip bg={P.redBg} fg={P.red}>Ingen incheckning</Chip></Row>)}
            {late.map((e) => <Row key={e.id}><span><strong>{name(e.employee_id)}</strong> · {dateTime(e.clock_in)}</span><Chip bg={P.amberBg} fg={P.amber}>Incheckad efter passets start</Chip></Row>)}
          </>
        )}
        <div style={{ fontSize: 12.5, color: P.muted, marginTop: 10 }}>Rätta eller lägg till en tid under fliken Tider — ändringen sparas med anledning i loggen.</div>
      </div>
    </div>
  );
}
