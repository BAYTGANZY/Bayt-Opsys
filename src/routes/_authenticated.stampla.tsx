import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/lib/auth";
import { sanitizeStorageName } from "@/lib/storage";
import { PersonAvatar } from "@/components/personal/ui";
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

type Theme = { name: string; ink: string; green: string; accent: string; muted: string; line: string; bg: string; card: string; red: string; amber: string; amberBg: string; soft: string };
const LIGHT = { red: "#B42318", amber: "#92400E", amberBg: "#FEF3C7", bg: "transparent", card: "#fff", line: "#E3E7E2", muted: "#6B7280" };
/** Teman för den anställdas egen sida. Sparas på enheten (localStorage); resten av plattformen berörs inte. */
const THEMES: Record<string, Theme> = {
  skog: { name: "Skog", ink: "#0D2B1E", green: "#3D8A30", accent: "#5CB84A", soft: "#F3F9F1", ...LIGHT },
  hav: { name: "Hav", ink: "#0B2540", green: "#1F6FB5", accent: "#4A9BE0", soft: "#EEF5FC", ...LIGHT, line: "#DCE6F0" },
  solnedgang: { name: "Solnedgång", ink: "#3A1D0B", green: "#D9692B", accent: "#F0924F", soft: "#FDF1E8", ...LIGHT, line: "#F0E1D5" },
  lavendel: { name: "Lavendel", ink: "#25173F", green: "#6C4AB6", accent: "#9B7FD9", soft: "#F4F0FB", ...LIGHT, line: "#E5DEF2" },
  natt: { name: "Natt", ink: "#EAF2EC", green: "#3D8A30", accent: "#5CB84A", soft: "#1B2B22", red: "#FF8A80", amber: "#F5C26B", amberBg: "#3A2F14", bg: "#0F1A15", card: "#16241D", line: "#2A3B31", muted: "#9DB0A4" },
};
let C: Theme = THEMES.skog;

function useNow(ms = 30_000) {
  const [n, setN] = useState(() => Date.now());
  useEffect(() => {
    const i = setInterval(() => setN(Date.now()), ms);
    return () => clearInterval(i);
  }, [ms]);
  return n;
}

function StamplaPage() {
  const { user, profile, refreshProfile } = useAuth();
  const qc = useQueryClient();
  const now = useNow();
  const [themeKey, setThemeKey] = useState<string>(() => {
    try { const v = localStorage.getItem("bayt-stampla-tema"); return v && THEMES[v] ? v : "skog"; } catch { return "skog"; }
  });
  const [showLook, setShowLook] = useState(false);
  const [uploading, setUploading] = useState(false);
  C = THEMES[themeKey] ?? THEMES.skog;
  const pickTheme = (k: string) => {
    setThemeKey(k);
    try { localStorage.setItem("bayt-stampla-tema", k); } catch { /* sparas bara som bekvämlighet */ }
  };
  const uploadPhoto = async (file: File | undefined) => {
    if (!file || !user) return;
    setUploading(true);
    try {
      const ext = sanitizeStorageName(file.name.split(".").pop() ?? "png");
      const path = `${user.id}-${Date.now()}.${ext}`;
      const up = await supabase.storage.from("avatars").upload(path, file, { upsert: true });
      if (up.error) throw up.error;
      const url = supabase.storage.from("avatars").getPublicUrl(path).data?.publicUrl;
      if (!url) throw new Error("Kunde inte hämta bildens adress.");
      const { data, error } = await supabase.from("profiles").update({ avatar_url: url }).eq("id", user.id).select("id");
      if (error) throw error;
      if (!data || data.length === 0) throw new Error("Bilden sparades inte.");
      await refreshProfile();
      toast.success("Profilbilden är uppdaterad.");
    } catch (e) {
      toast.error((e as Error).message || "Något gick fel vid uppladdning.");
    } finally {
      setUploading(false);
    }
  };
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
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 6 }}>
        <PersonAvatar url={profile?.avatar_url} name={empQ.data.full_name} size={52} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ color: C.muted, fontSize: 14 }}>Hej {empQ.data.full_name.split(" ")[0]}</div>
          <div style={{ fontFamily: "Outfit, sans-serif", fontSize: 34, fontWeight: 700, color: C.ink, lineHeight: 1.1 }}>{hm(new Date(now))}</div>
        </div>
        <button type="button" onClick={() => setShowLook((v) => !v)} style={{ height: 38, padding: "0 14px", borderRadius: 999, border: `1px solid ${C.line}`, background: C.card, color: C.ink, fontSize: 13.5, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>Utseende</button>
        {profile?.role === "anstalld" && <button type="button" onClick={() => { void supabase.auth.signOut().then(() => { window.location.href = "/login"; }); }} style={{ height: 38, padding: "0 14px", borderRadius: 999, border: `1px solid ${C.line}`, background: C.card, color: C.ink, fontSize: 13.5, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>Logga ut</button>}
      </div>
      {showLook && (
        <div style={{ ...cardS(), marginBottom: 14 }}>
          <div style={{ fontWeight: 600, marginBottom: 8 }}>Tema</div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 14 }}>
            {Object.entries(THEMES).map(([k, t]) => (
              <button key={k} type="button" onClick={() => pickTheme(k)} style={{ display: "flex", alignItems: "center", gap: 8, height: 38, padding: "0 12px", borderRadius: 999, border: `2px solid ${themeKey === k ? t.green : C.line}`, background: C.card, color: C.ink, cursor: "pointer", fontFamily: "inherit", fontSize: 13.5, fontWeight: 600 }}>
                <span style={{ width: 16, height: 16, borderRadius: "50%", background: t.green, display: "inline-block" }} />{t.name}
              </button>
            ))}
          </div>
          <div style={{ fontWeight: 600, marginBottom: 8 }}>Profilbild</div>
          <label style={{ display: "inline-flex", alignItems: "center", gap: 10, height: 40, padding: "0 14px", borderRadius: 8, border: `1px solid ${C.line}`, cursor: uploading ? "wait" : "pointer", fontSize: 14, fontWeight: 600 }}>
            {uploading ? "Laddar upp …" : "Välj bild"}
            <input type="file" accept="image/*" style={{ display: "none" }} disabled={uploading} onChange={(e) => { void uploadPhoto(e.target.files?.[0]); e.target.value = ""; }} />
          </label>
          <div style={{ fontSize: 12.5, color: C.muted, marginTop: 8 }}>Temat gäller bara den här sidan och sparas på den här enheten. Bilden syns för kollegorna i plattformen.</div>
        </div>
      )}

      {/* Stor knapp */}
      {!open ? (
        <button type="button" onClick={() => checkIn.mutate()} disabled={checkIn.isPending} style={bigBtn(C.green)}>
          {checkIn.isPending ? "Checkar in …" : "Checka in"}
        </button>
      ) : (
        <div style={{ ...cardS(), borderColor: C.accent, borderWidth: 2 }}>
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
                <select value={h} onChange={(e) => setH(e.target.value)} style={selS()}>{Array.from({ length: 11 }, (_, i) => <option key={i} value={i}>{i} h</option>)}</select>
                <select value={m} onChange={(e) => setM(e.target.value)} style={selS()}>{[0, 15, 30, 45].map((i) => <option key={i} value={i}>{i} min</option>)}</select>
              </div>
              <textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Varför jobbade du över? T.ex. ”Väntade på hantverkare”" rows={3} style={{ ...selS(), height: "auto", padding: 10, width: "100%", boxSizing: "border-box", fontFamily: "inherit" }} />
              <div style={{ fontSize: 12.5, color: C.muted }}>Övertiden räknas först när admin godkänt den.</div>
            </div>
          )}
          <button type="button" onClick={() => checkOut.mutate()} disabled={checkOut.isPending || (overtime && (!note.trim() || Number(h) * 60 + Number(m) === 0))} style={bigBtn(C.name === "Natt" ? "#2A3B31" : C.ink)}>
            {checkOut.isPending ? "Checkar ut …" : "Checka ut"}
          </button>
        </div>
      )}

      {late && nextShift && (
        <div style={{ ...cardS(), background: C.amberBg, borderColor: "#F3D58B", color: C.amber, marginTop: 12, fontSize: 14 }}>
          Ditt pass började {hm(nextShift.starts_at)}. Checka in när du kommer — din verkliga starttid sparas.
        </div>
      )}

      {/* Schema */}
      <h2 style={h2S()}>Ditt schema</h2>
      {shifts.length === 0 ? (
        <div style={{ ...cardS(), color: C.muted, fontSize: 14 }}>Inget schemalagt de närmaste två veckorna.</div>
      ) : (
        <div style={{ display: "grid", gap: 8 }}>
          {shifts.slice(0, 8).map((s) => {
            const isToday = todays.some((t) => t.id === s.id);
            return (
              <div key={s.id} style={{ ...cardS(), display: "flex", justifyContent: "space-between", gap: 10, borderColor: isToday ? C.accent : C.line, background: isToday ? C.soft : C.card }}>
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
      <h2 style={h2S()}>Den här månaden · {fmtDur(monthMin)}</h2>
      {entries.length === 0 ? (
        <div style={{ ...cardS(), color: C.muted, fontSize: 14 }}>Inga tider registrerade ännu.</div>
      ) : (
        <div style={{ display: "grid", gap: 6 }}>
          {entries.map((e) => (
            <div key={e.id} style={{ ...cardS(), padding: "10px 14px", display: "flex", justifyContent: "space-between", gap: 10, fontSize: 14 }}>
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

const cardS = (): React.CSSProperties => ({ background: C.card, border: `1px solid ${C.line}`, borderRadius: 14, padding: 16, boxSizing: "border-box", color: C.ink });
const h2S = (): React.CSSProperties => ({ fontFamily: "Outfit, sans-serif", fontSize: 17, fontWeight: 600, color: C.ink, margin: "26px 0 10px" });
const selS = (): React.CSSProperties => ({ height: 40, border: `1px solid ${C.line}`, borderRadius: 8, padding: "0 10px", font: "inherit", fontSize: 15, background: C.card, color: C.ink });
const bigBtn = (bg: string): React.CSSProperties => ({ width: "100%", height: 76, borderRadius: 16, border: "none", background: bg, color: "#fff", fontSize: 24, fontWeight: 700, cursor: "pointer", fontFamily: "Outfit, sans-serif" });

function Wrap({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ background: C.bg, minHeight: "calc(100vh - 70px)", color: C.ink }}>
      <div style={{ maxWidth: 520, margin: "0 auto", padding: "20px 16px 60px", minWidth: 0 }}>{children}</div>
    </div>
  );
}
function Notice({ children }: { children: React.ReactNode }) {
  return <div style={{ ...cardS(), background: C.amberBg, borderColor: "#F3D58B", color: C.amber, lineHeight: 1.55 }}>{children}</div>;
}
