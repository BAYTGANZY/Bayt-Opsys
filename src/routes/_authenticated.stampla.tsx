import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/lib/auth";
import { type Employee, type Shift, type TimeEntry, dateTime, dayLabel, fmtDur, hm, isMissingTable, minutesBetween, workedMinutes } from "@/lib/personal";

/**
 * /stampla — den anställdas egen sida: en stor knapp för att checka in och ut, dagens schema och månadens tider.
 * Stämplingen går via RPC:erna stampla_in()/stampla_ut() (servertid, aldrig klientens klocka). Den anställde ser bara
 * sina egna rader — RLS i personal-tid.sql. Mobil först: sidan ska gå att lägga som genväg på hemskärmen.
 * Se CLAUDE.md, "Personal & tid".
 */
export const Route = createFileRoute("/_authenticated/stampla")({
  head: () => ({ meta: [{ title: "Stämpla — BAYT" }] }),
  component: StamplaPage,
});

const C = { ink: "#0D2B1E", green: "#3D8A30", accent: "#5CB84A", muted: "#6B7280", line: "#E3E7E2", red: "#B42318", amber: "#92400E", amberBg: "#FEF3C7" };

function useNow(ms = 30_000) {
  const [n, setN] = useState(() => Date.now());
  useEffect(() => {
    const i = setInterval(() => setN(Date.now()), ms);
    return () => clearInterval(i);
  }, [ms]);
  return n;
}

function StamplaPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const now = useNow();
  const [overtime, setOvertime] = useState(false);
  const [h, setH] = useState("0");
  const [m, setM] = useState("30");
  const [note, setNote] = useState("");

  const empQ = useQuery({
    queryKey: ["stampla-employee", user?.id],
    enabled: !!user,
    queryFn: async () => {
      const id = await supabase.rpc("my_employee_id");
      if (id.error) throw id.error;
      if (!id.data) return null;
      const { data, error } = await supabase.from("employees").select("id, full_name, title, hours_per_week").eq("id", id.data as string).maybeSingle();
      if (error) throw error;
      return data as Pick<Employee, "id" | "full_name" | "title" | "hours_per_week"> | null;
    },
  });
  const eid = empQ.data?.id;

  const startOfMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString();
  const entriesQ = useQuery({
    queryKey: ["stampla-entries", eid],
    enabled: !!eid,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
    queryFn: async () => {
      const { data, error } = await supabase.from("time_entries").select("*").eq("employee_id", eid!).gte("clock_in", startOfMonth).order("clock_in", { ascending: false });
      if (error) throw error;
      return (data ?? []) as TimeEntry[];
    },
  });
  const openQ = useQuery({
    queryKey: ["stampla-open", eid],
    enabled: !!eid,
    refetchOnWindowFocus: true,
    queryFn: async () => {
      const { data, error } = await supabase.from("time_entries").select("*").eq("employee_id", eid!).is("clock_out", null).maybeSingle();
      if (error) throw error;
      return (data ?? null) as TimeEntry | null;
    },
  });
  const shiftsQ = useQuery({
    queryKey: ["stampla-shifts", eid],
    enabled: !!eid,
    refetchOnWindowFocus: true,
    queryFn: async () => {
      const from = new Date();
      from.setHours(0, 0, 0, 0);
      const to = new Date(from.getTime() + 14 * 86_400_000);
      const { data, error } = await supabase.from("shifts").select("*").eq("employee_id", eid!).gte("ends_at", from.toISOString()).lt("starts_at", to.toISOString()).order("starts_at");
      if (error) throw error;
      return (data ?? []) as Shift[];
    },
  });
  const propsQ = useQuery({
    queryKey: ["stampla-props"],
    enabled: !!eid,
    queryFn: async () => {
      const { data } = await supabase.from("properties").select("id, name");
      return Object.fromEntries((data ?? []).map((p) => [String(p.id), String(p.name)])) as Record<string, string>;
    },
  });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["stampla-open"] });
    qc.invalidateQueries({ queryKey: ["stampla-entries"] });
  };
  const errMsg = (e: unknown) => (e as { message?: string })?.message ?? "Något gick fel.";

  const checkIn = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc("stampla_in", { p_property: null });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Du är incheckad.");
      refresh();
    },
    onError: (e) => toast.error(errMsg(e)),
  });
  const checkOut = useMutation({
    mutationFn: async () => {
      const mins = overtime ? Number(h) * 60 + Number(m) : 0;
      const { error } = await supabase.rpc("stampla_ut", { p_overtime_minutes: mins, p_note: note });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Du är utcheckad. Tack!");
      setOvertime(false);
      setNote("");
      setH("0");
      setM("30");
      refresh();
    },
    onError: (e) => toast.error(errMsg(e)),
  });

  const missing = (empQ.error && isMissingTable(empQ.error)) || (entriesQ.error && isMissingTable(entriesQ.error));
  if (empQ.isLoading) return <Wrap><p style={{ color: C.muted }}>Laddar …</p></Wrap>;
  if (missing)
    return (
      <Wrap>
        <Notice>Tidregistreringen är inte aktiverad ännu. Be admin köra personal-tid.sql i databasen.</Notice>
      </Wrap>
    );
  if (empQ.error) return <Wrap><Notice>Kunde inte läsa dina uppgifter: {errMsg(empQ.error)}</Notice></Wrap>;
  if (!empQ.data)
    return (
      <Wrap>
        <Notice>Ditt konto är inte kopplat till någon anställd. Be admin lägga in dig under Personal (med samma e-postadress som du loggar in med).</Notice>
      </Wrap>
    );

  const open = openQ.data;
  const shifts = shiftsQ.data ?? [];
  const entries = entriesQ.data ?? [];
  const props = propsQ.data ?? {};
  const todayStr = new Date(now).toDateString();
  const todays = shifts.filter((s) => new Date(s.starts_at).toDateString() === todayStr);
  const nextShift = shifts.find((s) => new Date(s.ends_at).getTime() > now);
  const activeShift = open?.shift_id ? shifts.find((s) => s.id === open.shift_id) : undefined;
  const monthMin = entries.reduce((a, e) => a + workedMinutes(e, now), 0);
  const sinceMin = open ? minutesBetween(open.clock_in, new Date(now).toISOString()) : 0;
  const late = !open && nextShift && new Date(nextShift.starts_at).getTime() < now - 10 * 60_000 && new Date(nextShift.ends_at).getTime() > now;

  return (
    <Wrap>
      <div style={{ color: C.muted, fontSize: 14 }}>Hej {empQ.data.full_name.split(" ")[0]}</div>
      <div style={{ fontFamily: "Outfit, sans-serif", fontSize: 34, fontWeight: 700, color: C.ink, margin: "2px 0 14px" }}>{hm(new Date(now))}</div>

      {/* Stor knapp */}
      {!open ? (
        <button type="button" onClick={() => checkIn.mutate()} disabled={checkIn.isPending} style={bigBtn(C.green)}>
          {checkIn.isPending ? "Checkar in …" : "Checka in"}
        </button>
      ) : (
        <div style={{ ...card, borderColor: C.accent, borderWidth: 2 }}>
          <div style={{ fontSize: 13, color: C.muted }}>Du är incheckad sedan</div>
          <div style={{ fontFamily: "Outfit, sans-serif", fontSize: 28, fontWeight: 700, color: C.ink }}>{hm(open.clock_in)} <span style={{ fontSize: 15, color: C.muted, fontWeight: 500 }}>· {fmtDur(sinceMin)}</span></div>
          {activeShift && <div style={{ fontSize: 14, color: C.muted, marginTop: 4 }}>Schema till {hm(activeShift.ends_at)} — utcheckningen sätts till schemats sluttid.</div>}

          <label style={{ display: "flex", gap: 10, alignItems: "center", margin: "16px 0 8px", fontSize: 15, color: C.ink }}>
            <input type="checkbox" checked={overtime} onChange={(e) => setOvertime(e.target.checked)} style={{ width: 20, height: 20 }} />
            Jag har jobbat över
          </label>
          {overtime && (
            <div style={{ display: "grid", gap: 10, marginBottom: 10 }}>
              <div style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 15 }}>
                Övertid:
                <select value={h} onChange={(e) => setH(e.target.value)} style={sel}>{Array.from({ length: 11 }, (_, i) => <option key={i} value={i}>{i} h</option>)}</select>
                <select value={m} onChange={(e) => setM(e.target.value)} style={sel}>{[0, 15, 30, 45].map((i) => <option key={i} value={i}>{i} min</option>)}</select>
              </div>
              <textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Varför jobbade du över? T.ex. ”Väntade på hantverkare”" rows={3} style={{ ...sel, height: "auto", padding: 10, width: "100%", boxSizing: "border-box", fontFamily: "inherit" }} />
              <div style={{ fontSize: 12.5, color: C.muted }}>Övertiden räknas först när admin godkänt den.</div>
            </div>
          )}
          <button type="button" onClick={() => checkOut.mutate()} disabled={checkOut.isPending || (overtime && (!note.trim() || Number(h) * 60 + Number(m) === 0))} style={bigBtn(C.ink)}>
            {checkOut.isPending ? "Checkar ut …" : "Checka ut"}
          </button>
        </div>
      )}

      {late && nextShift && (
        <div style={{ ...card, background: C.amberBg, borderColor: "#F3D58B", color: C.amber, marginTop: 12, fontSize: 14 }}>
          Ditt pass började {hm(nextShift.starts_at)}. Checka in när du kommer — din verkliga starttid sparas.
        </div>
      )}

      {/* Schema */}
      <h2 style={h2}>Ditt schema</h2>
      {shifts.length === 0 ? (
        <div style={{ ...card, color: C.muted, fontSize: 14 }}>Inget schemalagt de närmaste två veckorna.</div>
      ) : (
        <div style={{ display: "grid", gap: 8 }}>
          {shifts.slice(0, 8).map((s) => {
            const isToday = todays.some((t) => t.id === s.id);
            return (
              <div key={s.id} style={{ ...card, display: "flex", justifyContent: "space-between", gap: 10, borderColor: isToday ? C.accent : C.line, background: isToday ? "#F3F9F1" : "#fff" }}>
                <div>
                  <div style={{ fontWeight: 700, color: C.ink }}>{isToday ? "Idag" : dayLabel(s.starts_at)} · {hm(s.starts_at)}–{hm(s.ends_at)}</div>
                  {(s.property_id || s.note) && <div style={{ fontSize: 13.5, color: C.muted, marginTop: 2 }}>{[s.property_id ? props[s.property_id] : null, s.note].filter(Boolean).join(" · ")}</div>}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Månad */}
      <h2 style={h2}>Den här månaden · {fmtDur(monthMin)}</h2>
      {entries.length === 0 ? (
        <div style={{ ...card, color: C.muted, fontSize: 14 }}>Inga tider registrerade ännu.</div>
      ) : (
        <div style={{ display: "grid", gap: 6 }}>
          {entries.map((e) => (
            <div key={e.id} style={{ ...card, padding: "10px 14px", display: "flex", justifyContent: "space-between", gap: 10, fontSize: 14 }}>
              <span>{dayLabel(e.clock_in)} · {hm(e.clock_in)}–{e.clock_out ? hm(e.clock_out) : "pågår"}</span>
              <span style={{ color: C.muted, textAlign: "right" }}>
                {fmtDur(workedMinutes(e, now))}
                {e.overtime_minutes > 0 && <span style={{ color: e.overtime_status === "godkand" ? C.green : e.overtime_status === "avslagen" ? C.red : C.amber }}> · övertid {e.overtime_status === "godkand" ? "godkänd" : e.overtime_status === "avslagen" ? "avslagen" : "väntar"}</span>}
              </span>
            </div>
          ))}
        </div>
      )}

      <p style={{ fontSize: 12.5, color: C.muted, marginTop: 22, lineHeight: 1.5 }}>
        Tips: öppna den här sidan i mobilen och välj ”Lägg till på hemskärmen” så kommer du hit med ett tryck. Senast uppdaterad {dateTime(new Date(now).toISOString())}.
      </p>
    </Wrap>
  );
}

const card: React.CSSProperties = { background: "#fff", border: `1px solid ${C.line}`, borderRadius: 14, padding: 16, boxSizing: "border-box" };
const h2: React.CSSProperties = { fontFamily: "Outfit, sans-serif", fontSize: 17, fontWeight: 600, color: C.ink, margin: "26px 0 10px" };
const sel: React.CSSProperties = { height: 40, border: `1px solid ${C.line}`, borderRadius: 8, padding: "0 10px", font: "inherit", fontSize: 15, background: "#fff" };
const bigBtn = (bg: string): React.CSSProperties => ({ width: "100%", height: 76, borderRadius: 16, border: "none", background: bg, color: "#fff", fontSize: 24, fontWeight: 700, cursor: "pointer", fontFamily: "Outfit, sans-serif" });

function Wrap({ children }: { children: React.ReactNode }) {
  return <div style={{ maxWidth: 520, margin: "0 auto", padding: "20px 16px 60px", minWidth: 0 }}>{children}</div>;
}
function Notice({ children }: { children: React.ReactNode }) {
  return <div style={{ ...card, background: C.amberBg, borderColor: "#F3D58B", color: C.amber, lineHeight: 1.55 }}>{children}</div>;
}
