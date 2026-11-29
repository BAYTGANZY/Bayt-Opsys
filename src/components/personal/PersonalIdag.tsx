import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { type Employee, type Shift, type TimeEntry, addDays, dayLabel, fmtDur, hm, minutesBetween, workedMinutes } from "@/lib/personal";
import { Chip, P, PersonAvatar, card, h2 } from "./ui";

type State = "pa_jobb" | "sen" | "ska_jobba" | "klar" | "ledig";
const STATE: Record<State, { label: string; bg: string; fg: string; order: number }> = {
  pa_jobb: { label: "På jobb", bg: P.okBg, fg: P.ok, order: 0 },
  sen: { label: "Sen", bg: P.redBg, fg: P.red, order: 1 },
  ska_jobba: { label: "Ska jobba", bg: "#DBEAFE", fg: "#1E40AF", order: 2 },
  klar: { label: "Klar för dagen", bg: "#F3F4F6", fg: "#374151", order: 3 },
  ledig: { label: "Ledig", bg: "#F3F4F6", fg: "#6B7280", order: 4 },
};
const LATE_AFTER_MIN = 10;

/** Dagens läge: vem som är på jobb, vem som ska komma, vem som är sen och vad som händer imorgon. Uppdateras var 30:e sekund. */
export function PersonalIdag({ employees }: { employees: Employee[] }) {
  const q = useQuery({
    queryKey: ["personal", "idag"],
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
    queryFn: async () => {
      const d0 = new Date();
      d0.setHours(0, 0, 0, 0);
      const [s, e, o, pr] = await Promise.all([
        supabase.from("shifts").select("*").gte("starts_at", d0.toISOString()).lt("starts_at", addDays(d0, 2).toISOString()).order("starts_at"),
        supabase.from("time_entries").select("*").gte("clock_in", d0.toISOString()),
        supabase.from("time_entries").select("*").is("clock_out", null),
        supabase.from("profiles").select("id, avatar_url").in("id", employees.map((x) => x.profile_id).filter((x): x is string => !!x)),
      ]);
      if (s.error) throw s.error;
      const entries = new Map<string, TimeEntry>();
      for (const r of [...((e.data ?? []) as TimeEntry[]), ...((o.data ?? []) as TimeEntry[])]) entries.set(r.id, r);
      return {
        shifts: (s.data ?? []) as Shift[],
        entries: [...entries.values()],
        avatars: Object.fromEntries(((pr.data ?? []) as Array<{ id: string; avatar_url: string | null }>).map((p) => [p.id, p.avatar_url])),
      };
    },
  });
  if (q.isLoading) return null;
  if (q.error) return null;
  const { shifts, entries, avatars } = q.data!;
  const now = Date.now();
  const today = new Date().toDateString();
  const tomorrow = addDays(new Date(), 1).toDateString();

  const rows = employees
    .filter((e) => e.active)
    .map((e) => {
      const myShifts = shifts.filter((s) => s.employee_id === e.id && new Date(s.starts_at).toDateString() === today);
      const open = entries.find((x) => x.employee_id === e.id && !x.clock_out);
      const doneToday = entries.filter((x) => x.employee_id === e.id && x.clock_out && new Date(x.clock_in).toDateString() === today);
      const upcoming = myShifts.find((s) => new Date(s.ends_at).getTime() > now && !(doneToday.some((d) => d.shift_id === s.id)));
      let state: State = "ledig";
      if (open) state = "pa_jobb";
      else if (upcoming && new Date(upcoming.starts_at).getTime() < now - LATE_AFTER_MIN * 60_000) state = "sen";
      else if (upcoming) state = "ska_jobba";
      else if (doneToday.length > 0 || myShifts.length > 0) state = "klar";
      const shift = open?.shift_id ? myShifts.find((s) => s.id === open.shift_id) : upcoming ?? myShifts[0];
      const minutesToday = [...doneToday, ...(open ? [open] : [])].reduce((a, x) => a + workedMinutes(x, now), 0);
      return { e, state, shift, open, minutesToday };
    })
    .sort((a, b) => STATE[a.state].order - STATE[b.state].order || a.e.full_name.localeCompare(b.e.full_name, "sv"));

  const count = (st: State) => rows.filter((r) => r.state === st).length;
  const tomorrowShifts = shifts.filter((s) => new Date(s.starts_at).toDateString() === tomorrow);
  const nameOf = (id: string) => employees.find((x) => x.id === id)?.full_name ?? "—";
  const totalToday = rows.reduce((a, r) => a + r.minutesToday, 0);

  const Tile = ({ n, label, bg, fg }: { n: number | string; label: string; bg: string; fg: string }) => (
    <div style={{ background: bg, borderRadius: 14, padding: "14px 16px", minWidth: 0 }}>
      <div style={{ fontFamily: "Outfit, sans-serif", fontSize: 30, fontWeight: 700, color: fg, lineHeight: 1 }}>{n}</div>
      <div style={{ fontSize: 13, color: fg, marginTop: 4 }}>{label}</div>
    </div>
  );

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: 12 }}>
        <Tile n={count("pa_jobb")} label="På jobb nu" bg={P.okBg} fg={P.ok} />
        <Tile n={count("ska_jobba")} label="Ska jobba idag" bg="#DBEAFE" fg="#1E40AF" />
        <Tile n={count("sen")} label="Sena" bg={count("sen") ? P.redBg : "#F3F4F6"} fg={count("sen") ? P.red : "#6B7280"} />
        <Tile n={count("klar")} label="Klara för dagen" bg="#F3F4F6" fg="#374151" />
        <Tile n={fmtDur(totalToday)} label="Arbetad tid idag" bg={P.soft} fg={P.ink} />
      </div>

      <div style={card}>
        <h3 style={h2}>Idag · {dayLabel(new Date())}</h3>
        {rows.length === 0 ? <div style={{ color: P.muted, fontSize: 14 }}>Inga aktiva anställda ännu.</div> : rows.map(({ e, state, shift, open, minutesToday }) => (
          <div key={e.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 0", borderTop: `1px solid ${P.line}`, flexWrap: "wrap" }}>
            <PersonAvatar url={e.profile_id ? avatars[e.profile_id] : null} name={e.full_name} size={38} />
            <div style={{ flex: "1 1 200px", minWidth: 0 }}>
              <div style={{ fontWeight: 600, color: P.ink }}>{e.full_name}</div>
              <div style={{ fontSize: 13.5, color: P.muted }}>
                {open ? `Incheckad ${hm(open.clock_in)}${shift ? ` · schema till ${hm(shift.ends_at)}` : ""} · ${fmtDur(minutesBetween(open.clock_in, new Date(now).toISOString()))}`
                  : shift ? `Schema ${hm(shift.starts_at)}–${hm(shift.ends_at)}${state === "sen" ? ` · skulle börjat för ${minutesBetween(shift.starts_at, new Date(now).toISOString())} min sedan` : ""}`
                  : state === "klar" && minutesToday > 0 ? `Arbetade ${fmtDur(minutesToday)}` : "Inget schemalagt"}
              </div>
            </div>
            <Chip bg={STATE[state].bg} fg={STATE[state].fg}>{STATE[state].label}</Chip>
          </div>
        ))}
      </div>

      <div style={card}>
        <h3 style={h2}>Imorgon</h3>
        {tomorrowShifts.length === 0 ? <div style={{ color: P.muted, fontSize: 14 }}>Inga pass inlagda för imorgon.</div> : tomorrowShifts.map((s) => (
          <div key={s.id} style={{ display: "flex", justifyContent: "space-between", gap: 10, padding: "8px 0", borderTop: `1px solid ${P.line}`, fontSize: 14 }}>
            <strong style={{ color: P.ink }}>{nameOf(s.employee_id)}</strong>
            <span style={{ color: P.muted }}>{hm(s.starts_at)}–{hm(s.ends_at)}{s.note ? ` · ${s.note}` : ""}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
