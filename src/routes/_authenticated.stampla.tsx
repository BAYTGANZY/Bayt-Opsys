import { Link, createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/lib/auth";
import { sanitizeStorageName } from "@/lib/storage";
import { PersonAvatar } from "@/components/personal/ui";
import { PersonalIdag } from "@/components/personal/PersonalIdag";
import { type Employee, type Shift, type TimeEntry, addDays, dateTime, dayLabel, employmentLabel, longDate, fmtDur, hm, isMissingTable, isoWeek, mondayOf, minutesBetween, workedMinutes } from "@/lib/personal";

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

type Theme = { name: string; hero1: string; hero2: string; ink: string; green: string; accent: string; muted: string; line: string; bg: string; card: string; red: string; amber: string; amberBg: string; soft: string };
const LIGHT = { red: "#B42318", amber: "#92400E", amberBg: "#FEF3C7", bg: "transparent", card: "#fff", line: "#E3E7E2", muted: "#6B7280" };
/** Teman för den anställdas egen sida. Sparas på enheten (localStorage); resten av plattformen berörs inte. */
const THEMES: Record<string, Theme> = {
  skog: { hero1: "#3D8A30", hero2: "#15402A", name: "Skog", ink: "#0D2B1E", green: "#3D8A30", accent: "#5CB84A", soft: "#F3F9F1", ...LIGHT },
  hav: { hero1: "#2A7DC9", hero2: "#0F3A66", name: "Hav", ink: "#0B2540", green: "#1F6FB5", accent: "#4A9BE0", soft: "#EEF5FC", ...LIGHT, line: "#DCE6F0" },
  solnedgang: { hero1: "#E8803D", hero2: "#8A3A12", name: "Solnedgång", ink: "#3A1D0B", green: "#D9692B", accent: "#F0924F", soft: "#FDF1E8", ...LIGHT, line: "#F0E1D5" },
  lavendel: { hero1: "#7E5CC7", hero2: "#3A2368", name: "Lavendel", ink: "#25173F", green: "#6C4AB6", accent: "#9B7FD9", soft: "#F4F0FB", ...LIGHT, line: "#E5DEF2" },
  natt: { hero1: "#1E4D2B", hero2: "#0F2A1B", name: "Natt", ink: "#EAF2EC", green: "#3D8A30", accent: "#5CB84A", soft: "#1B2B22", red: "#FF8A80", amber: "#F5C26B", amberBg: "#3A2F14", bg: "#0F1A15", card: "#16241D", line: "#2A3B31", muted: "#9DB0A4" },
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
  const [tab, setTab] = useState<"hem" | "schema" | "tider" | "mer">("hem");
  const [overtime, setOvertime] = useState(false);
  const [h, setH] = useState("0");
  const [m, setM] = useState("30");
  const [note, setNote] = useState("");
  const [summary, setSummary] = useState<{ inAt: string; outAt: string; worked: number; week: number; place: string | null } | null>(null);

  const empQ = useQuery({
    queryKey: ["stampla-employee", user?.id],
    enabled: !!user,
    queryFn: async () => {
      const id = await supabase.rpc("my_employee_id");
      if (id.error) throw id.error;
      if (!id.data) return null;
      const { data, error } = await supabase.from("employees").select("*").eq("id", id.data as string).maybeSingle();
      if (error) throw error;
      return data as Employee | null;
    },
  });
  const eid = empQ.data?.id;
  const isAdmin = profile?.role === "admin";
  const allEmpQ = useQuery({
    queryKey: ["stampla-all-employees"],
    enabled: !!user && isAdmin && empQ.isSuccess && !empQ.data,
    queryFn: async () => {
      const { data, error } = await supabase.from("employees").select("*").eq("active", true).order("full_name");
      if (error) throw error;
      return (data ?? []) as Employee[];
    },
  });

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

  const acceptContract = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc("stampla_godkann_avtal");
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Tack! Avtalet är godkänt."); qc.invalidateQueries({ queryKey: ["stampla-employee"] }); },
    onError: (e) => toast.error((e as Error).message || "Det gick inte att godkänna avtalet."),
  });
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
    onSuccess: async () => {
      toast.success("Du är utcheckad. Tack!");
      // Sammanfattning av passet som just avslutades. Läsfel får aldrig störa utstämplingen.
      try {
        const wk = mondayOf(new Date()).toISOString();
        const { data } = await supabase.from("time_entries").select("*").eq("employee_id", eid!).gte("clock_in", wk).order("clock_in", { ascending: false });
        const rows = (data ?? []) as TimeEntry[];
        const last = rows.find((r) => r.clock_out);
        if (last && last.clock_out) {
          setSummary({ inAt: last.clock_in, outAt: last.clock_out, worked: workedMinutes(last), week: rows.reduce((a, r) => a + workedMinutes(r), 0), place: last.property_id ? (propsQ.data ?? {})[last.property_id] ?? null : null });
        }
      } catch { /* sammanfattningen är en bonus */ }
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
        {profile?.role === "admin" ? (
          <>
            <div style={{ fontFamily: "Outfit, sans-serif", fontSize: 24, fontWeight: 700, color: C.ink, marginBottom: 4 }}>Stämpelklockan</div>
            <div style={{ color: C.muted, fontSize: 14, marginBottom: 14 }}>Så här ser det ut just nu. De anställda stämplar på den här sidan i sina mobiler.</div>
            {allEmpQ.data && allEmpQ.data.length > 0 ? <PersonalIdag employees={allEmpQ.data} /> : allEmpQ.isLoading ? <p style={{ color: C.muted }}>Laddar …</p> : null}
            <div style={{ marginTop: 14 }}>
              <Notice>
                Du är inte inlagd som anställd, så du har ingen egen stämpling. Personalregistret, schemat och meddelandet till nya anställda finns under{" "}
                <Link to="/personal" style={{ color: "inherit", fontWeight: 700, textDecoration: "underline" }}>Personal &amp; tid</Link>.
              </Notice>
            </div>
          </>
        ) : (
          <Notice>Ditt konto är inte kopplat till någon anställd. Be admin lägga in dig under Personal (med samma e-postadress som du loggar in med).</Notice>
        )}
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
  const weekStart = mondayOf(new Date(now)).getTime();
  const weekMin = entries.filter((e) => new Date(e.clock_in).getTime() >= weekStart).reduce((a, e) => a + workedMinutes(e, now), 0);
  const sinceMin = open ? minutesBetween(open.clock_in, new Date(now).toISOString()) : 0;
  const late = !open && nextShift && new Date(nextShift.starts_at).getTime() < now - 10 * 60_000 && new Date(nextShift.ends_at).getTime() > now;

  const shiftLen = activeShift ? minutesBetween(activeShift.starts_at, activeShift.ends_at) : nextShift ? minutesBetween(nextShift.starts_at, nextShift.ends_at) : 8 * 60;
  const monthTarget = empQ.data.hours_per_week ? Math.round((empQ.data.hours_per_week * 52 * 60) / 12) : 0;
  const ringPct = open ? Math.min(1, sinceMin / Math.max(60, shiftLen)) : monthTarget > 0 ? Math.min(1, monthMin / monthTarget) : 0;
  const upcoming = shifts.filter((s) => new Date(s.ends_at).getTime() > now);
  const dayShift = todays.find((s) => new Date(s.ends_at).getTime() > now) ?? null;
  const first = empQ.data.full_name.split(" ")[0];
  const greet = new Date(now).getHours() < 10 ? "God morgon" : new Date(now).getHours() < 17 ? "Hej" : "God kväll";
  const R = 96, CIRC = 2 * Math.PI * R;
  const busy = checkIn.isPending || checkOut.isPending;
  const canOut = !overtime || (!!note.trim() && Number(h) * 60 + Number(m) > 0);
  const press = () => { if (busy) return; if (!open) checkIn.mutate(); else if (canOut) checkOut.mutate(); };

  const logout = () => { void supabase.auth.signOut().then(() => { window.location.href = "/login"; }); };
  const TABS: Array<{ k: typeof tab; label: string; icon: string }> = [
    { k: "hem", label: "Hem", icon: "M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" },
    { k: "schema", label: "Schema", icon: "M7 2v3M17 2v3M3 8h18M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z" },
    { k: "tider", label: "Tider", icon: "M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z" },
    { k: "mer", label: "Mer", icon: "M5 12h.01M12 12h.01M19 12h.01" },
  ];

  return (
    <Wrap>
      {summary && (
        <div role="dialog" aria-label="Ditt pass" onClick={() => setSummary(null)} style={{ position: "fixed", inset: 0, background: "rgba(13,43,30,.55)", zIndex: 50, display: "flex", alignItems: "flex-end", justifyContent: "center", padding: 12 }}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: C.card, color: C.ink, width: "100%", maxWidth: 480, borderRadius: 24, padding: "24px 20px 20px", textAlign: "center" }}>
            <div style={{ width: 56, height: 56, borderRadius: "50%", background: C.accent, color: "#fff", fontSize: 30, lineHeight: "56px", margin: "0 auto 10px" }}>✓</div>
            <div style={{ fontFamily: "Outfit, sans-serif", fontSize: 24, fontWeight: 700 }}>Bra jobbat, {first}!</div>
            <div style={{ color: C.muted, fontSize: 14, margin: "2px 0 16px" }}>{dayLabel(summary.inAt)}{summary.place ? ` · ${summary.place}` : ""}</div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8 }}>
              <div style={{ background: C.soft, borderRadius: 14, padding: "10px 4px" }}><div style={{ fontFamily: "Outfit, sans-serif", fontSize: 17, fontWeight: 700 }}>{hm(summary.inAt)}–{hm(summary.outAt)}</div><div style={{ fontSize: 12, color: C.muted }}>pass</div></div>
              <div style={{ background: C.soft, borderRadius: 14, padding: "10px 4px" }}><div style={{ fontFamily: "Outfit, sans-serif", fontSize: 17, fontWeight: 700 }}>{fmtDur(summary.worked)}</div><div style={{ fontSize: 12, color: C.muted }}>arbetat</div></div>
              <div style={{ background: C.soft, borderRadius: 14, padding: "10px 4px" }}><div style={{ fontFamily: "Outfit, sans-serif", fontSize: 17, fontWeight: 700 }}>{fmtDur(summary.week)}</div><div style={{ fontSize: 12, color: C.muted }}>denna vecka</div></div>
            </div>
            <button type="button" onClick={() => setSummary(null)} style={{ marginTop: 16, width: "100%", height: 48, borderRadius: 999, border: "none", background: C.hero2, color: "#fff", font: "inherit", fontSize: 16, fontWeight: 700 }}>Stäng</button>
          </div>
        </div>
      )}
      {/* Topp */}
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 16 }}>
        <PersonAvatar url={profile?.avatar_url} name={empQ.data.full_name} size={48} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontFamily: "Outfit, sans-serif", fontSize: 21, fontWeight: 700, color: C.ink, lineHeight: 1.15 }}>{greet} {first}!</div>
          <div style={{ color: C.muted, fontSize: 13.5, textTransform: "capitalize" }}>{new Date(now).toLocaleDateString("sv-SE", { weekday: "long", day: "numeric", month: "long" })}</div>
        </div>
        <div style={{ fontFamily: "Outfit, sans-serif", fontSize: 22, fontWeight: 700, color: C.ink }}>{hm(new Date(now))}</div>
      </div>

      {tab === "hem" && (
        <>
          {/* Hjälte: stor cirkel */}
          <div style={{ borderRadius: 24, padding: "22px 18px 20px", color: "#fff", textAlign: "center", background: `linear-gradient(160deg, ${C.hero1} 0%, ${C.hero2} 100%)`, boxShadow: "0 10px 28px rgba(13,43,30,.22)" }}>
            <div style={{ fontSize: 13, letterSpacing: 1.2, textTransform: "uppercase", opacity: 0.85, fontWeight: 600 }}>
              {open ? `På jobb sedan ${hm(open.clock_in)}` : dayShift ? `Dagens pass ${hm(dayShift.starts_at)}–${hm(dayShift.ends_at)}` : "Redo när du är"}
            </div>
            <button type="button" onClick={press} disabled={busy || (!!open && !canOut)} aria-label={open ? "Checka ut" : "Checka in"} style={{ position: "relative", width: 232, height: 232, margin: "14px auto 6px", display: "block", background: "none", border: "none", padding: 0, cursor: busy ? "wait" : "pointer", opacity: open && !canOut ? 0.55 : 1 }}>
              <svg width="232" height="232" viewBox="0 0 232 232" style={{ position: "absolute", inset: 0 }}>
                <circle cx="116" cy="116" r={R} fill="rgba(255,255,255,.10)" stroke="rgba(255,255,255,.22)" strokeWidth="14" />
                <circle cx="116" cy="116" r={R} fill="none" stroke="#B8F29A" strokeWidth="14" strokeLinecap="round" strokeDasharray={`${CIRC * ringPct} ${CIRC}`} transform="rotate(-90 116 116)" style={{ transition: "stroke-dasharray .6s ease" }} />
              </svg>
              <div style={{ position: "absolute", inset: 26, borderRadius: "50%", background: open ? "rgba(255,255,255,.14)" : "#fff", color: open ? "#fff" : C.hero2, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", boxShadow: open ? "none" : "0 6px 18px rgba(0,0,0,.25)" }}>
                {open ? (
                  <>
                    <div style={{ fontFamily: "Outfit, sans-serif", fontSize: 38, fontWeight: 700, lineHeight: 1 }}>{Math.floor(sinceMin / 60)}:{String(sinceMin % 60).padStart(2, "0")}</div>
                    <div style={{ fontSize: 13, opacity: 0.85, margin: "4px 0 8px" }}>arbetad tid</div>
                    <div style={{ fontFamily: "Outfit, sans-serif", fontSize: 19, fontWeight: 700, background: "#fff", color: C.hero2, padding: "6px 18px", borderRadius: 999 }}>{checkOut.isPending ? "Checkar ut …" : "Checka ut"}</div>
                  </>
                ) : (
                  <>
                    <svg width="38" height="38" viewBox="0 0 24 24" fill="none" stroke={C.hero1} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z" /></svg>
                    <div style={{ fontFamily: "Outfit, sans-serif", fontSize: 25, fontWeight: 700, marginTop: 4 }}>{checkIn.isPending ? "Checkar in …" : "Checka in"}</div>
                    {monthTarget > 0 && <div style={{ fontSize: 12.5, color: C.muted, marginTop: 2 }}>{Math.round(ringPct * 100)} % av månaden</div>}
                  </>
                )}
              </div>
            </button>
            {open && activeShift && <div style={{ fontSize: 13.5, opacity: 0.9 }}>Schema till {hm(activeShift.ends_at)} — utcheckningen sätts till schemats sluttid.</div>}
            {!open && <div style={{ fontSize: 13.5, opacity: 0.9 }}>Tryck på cirkeln när du börjar.</div>}
          </div>

          {/* Övertid vid utcheckning */}
          {open && (
            <div style={{ ...cardS(), marginTop: 12 }}>
              <label style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 15, color: C.ink }}>
                <input type="checkbox" checked={overtime} onChange={(e) => setOvertime(e.target.checked)} style={{ width: 20, height: 20 }} />
                Jag har jobbat över
              </label>
              {overtime && (
                <div style={{ display: "grid", gap: 10, marginTop: 12 }}>
                  <div style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 15 }}>
                    Övertid:
                    <select value={h} onChange={(e) => setH(e.target.value)} style={selS()}>{Array.from({ length: 11 }, (_, i) => <option key={i} value={i}>{i} h</option>)}</select>
                    <select value={m} onChange={(e) => setM(e.target.value)} style={selS()}>{[0, 15, 30, 45].map((i) => <option key={i} value={i}>{i} min</option>)}</select>
                  </div>
                  <textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Varför jobbade du över? T.ex. ”Väntade på hantverkare”" rows={3} style={{ ...selS(), height: "auto", padding: 10, width: "100%", boxSizing: "border-box", fontFamily: "inherit" }} />
                  <div style={{ fontSize: 12.5, color: C.muted }}>Övertiden räknas först när admin godkänt den. Skriv en förklaring, sedan trycker du på cirkeln för att checka ut.</div>
                </div>
              )}
            </div>
          )}

          {late && nextShift && (
            <div style={{ ...cardS(), background: C.amberBg, borderColor: "#F3D58B", color: C.amber, marginTop: 12, fontSize: 14 }}>
              Ditt pass började {hm(nextShift.starts_at)}. Checka in när du kommer — din verkliga starttid sparas.
            </div>
          )}

          {/* Siffror */}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginTop: 14 }}>
            <Tile label="Arbetat i månaden" value={fmtDur(monthMin)} sub={monthTarget ? `av ${fmtDur(monthTarget)}` : "denna månad"} />
            <Tile label="Denna vecka" value={fmtDur(weekMin)} sub={`vecka ${isoWeek(new Date(now))}`} />
          </div>

          {/* Dagens pass / nästa pass */}
          {(dayShift || upcoming[0]) && (() => {
            const s = dayShift ?? upcoming[0]!;
            const isToday = !!dayShift;
            return (
              <div style={{ ...cardS(), marginTop: 12, borderColor: C.accent, background: C.soft }}>
                <div style={{ fontSize: 12.5, fontWeight: 700, letterSpacing: 1, textTransform: "uppercase", color: C.green }}>{isToday ? "Dagens pass" : "Nästa pass"}</div>
                <div style={{ fontFamily: "Outfit, sans-serif", fontSize: 22, fontWeight: 700, color: C.ink, margin: "4px 0 2px" }}>{isToday ? "" : `${dayLabel(s.starts_at)} · `}{hm(s.starts_at)}–{hm(s.ends_at)}</div>
                {s.property_id && props[s.property_id] && <div style={{ fontSize: 14.5, color: C.ink }}>📍 {props[s.property_id]}</div>}
                {s.note && <div style={{ fontSize: 14, color: C.muted, marginTop: 6, lineHeight: 1.5 }}>{s.note}</div>}
              </div>
            );
          })()}
        </>
      )}

      {tab === "schema" && (
        <>
          <h2 style={h2S()}>Ditt schema</h2>
          {shifts.length === 0 ? (
            <div style={{ ...cardS(), color: C.muted, fontSize: 14 }}>Inget schemalagt de närmaste två veckorna.</div>
          ) : (
            <div style={{ display: "grid", gap: 8 }}>
              {shifts.map((s, i) => {
                const isToday = todays.some((t) => t.id === s.id);
                const d = new Date(s.starts_at);
                const wk = isoWeek(d);
                const newWeek = i === 0 || isoWeek(new Date(shifts[i - 1].starts_at)) !== wk;
                const mon = addDays(d, -((d.getDay() + 6) % 7));
                const span = `${mon.toLocaleDateString("sv-SE", { day: "numeric", month: "short" })} – ${addDays(mon, 6).toLocaleDateString("sv-SE", { day: "numeric", month: "short" })}`;
                const wkDay = d.toLocaleDateString("sv-SE", { weekday: "short" }).replace(".", "");
                return (
                  <div key={s.id} style={{ display: "grid", gap: 8 }}>
                    {newWeek && (
                      <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: i === 0 ? 0 : 14 }}>
                        <span style={{ background: C.accent, color: "#0D2B1E", fontWeight: 800, fontSize: 13, borderRadius: 999, padding: "4px 12px", whiteSpace: "nowrap" }}>Vecka {wk}</span>
                        <span style={{ fontSize: 12.5, color: C.muted, whiteSpace: "nowrap" }}>{span}</span>
                        <span style={{ flex: 1, height: 1, background: C.line }} />
                      </div>
                    )}
                    <div style={{ ...cardS(), display: "flex", gap: 12, alignItems: "center", borderColor: isToday ? C.accent : C.line, background: isToday ? C.soft : C.card }}>
                      <div style={{ width: 6, alignSelf: "stretch", borderRadius: 3, background: isToday ? C.green : C.line }} />
                      <div style={{ width: 46, textAlign: "center", flexShrink: 0 }}>
                        <div style={{ fontSize: 11.5, fontWeight: 700, color: C.muted, textTransform: "uppercase", letterSpacing: "0.05em" }}>{wkDay}</div>
                        <div style={{ fontSize: 22, fontWeight: 800, color: C.ink, lineHeight: 1.1 }}>{d.getDate()}</div>
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 700, color: C.ink }}>{isToday ? "Idag · " : ""}{hm(s.starts_at)}–{hm(s.ends_at)}</div>
                        {(s.property_id || s.note) && <div style={{ fontSize: 13.5, color: C.muted, marginTop: 2 }}>{[s.property_id ? props[s.property_id] : null, s.note].filter(Boolean).join(" · ")}</div>}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {tab === "tider" && (
        <>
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
        </>
      )}

      {tab === "mer" && (
        <div style={{ ...cardS(), marginTop: 4 }}>
          {empQ.data?.contract_sent_at && (() => {
            const e = empQ.data!;
            const v = e.vacation_days == null ? "" : String(e.vacation_days).trim();
            const rows: [string, string | null][] = [
              ["Anställningsform", employmentLabel(e.employment_type)],
              ["Tillträdesdag", e.start_date ? longDate(e.start_date) : null],
              ["Befattning", e.title],
              ["Arbetsuppgifter", e.duties],
              ["Arbetsställe", e.workplace],
              ["Arbetstid", e.hours_per_week == null ? null : `${e.hours_per_week} timmar per vecka, enligt schema`],
              ["Lön", e.pay_amount == null ? null : `${e.pay_amount} kr ${e.pay_type === "timlon" ? "per timme" : "per månad"}`],
              ["Löneutbetalning", e.pay_day],
              ["Semester", !v ? null : /^\d+([.,]\d+)?$/.test(v) ? `${v} dagar per semesterår` : v],
              ["Uppsägningstid", e.notice_period],
              ["Kollektivavtal", e.collective_agreement],
              ["Försäkringar / pension", e.insurance],
              ["Övrigt", e.contract_notes ?? null],
            ];
            return (
              <div style={{ border: `1px solid ${C.line}`, borderRadius: 12, padding: "12px 14px", marginBottom: 16 }}>
                <div style={{ fontWeight: 600, marginBottom: 8 }}>Ditt anställningsavtal</div>
                {rows.filter(([, val]) => val && String(val).trim()).map(([k, val]) => (
                  <div key={k} style={{ display: "flex", gap: 10, fontSize: 13.5, padding: "4px 0", borderTop: `1px solid ${C.line}` }}>
                    <span style={{ width: 120, flexShrink: 0, color: C.muted }}>{k}</span>
                    <span style={{ whiteSpace: "pre-wrap", minWidth: 0 }}>{val}</span>
                  </div>
                ))}
                {e.contract_accepted_at ? (
                  <div style={{ marginTop: 10, fontSize: 13.5, color: C.green, fontWeight: 600 }}>Du godkände avtalet {dateTime(e.contract_accepted_at)}.</div>
                ) : (
                  <button type="button" disabled={acceptContract.isPending} onClick={() => acceptContract.mutate()} style={{ marginTop: 12, width: "100%", height: 46, borderRadius: 12, border: "none", background: C.green, color: "#fff", fontSize: 15, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>
                    {acceptContract.isPending ? "Sparar …" : "Jag har läst och godkänner avtalet"}
                  </button>
                )}
              </div>
            );
          })()}
          {empQ.data?.contract_notes?.trim() && !empQ.data?.contract_sent_at && (
            <div style={{ background: C.soft, borderRadius: 12, padding: "12px 14px", marginBottom: 16 }}>
              <div style={{ fontWeight: 600, marginBottom: 6 }}>Anteckningar från arbetsgivaren</div>
              <div style={{ fontSize: 14, lineHeight: 1.55, whiteSpace: "pre-wrap", color: C.ink }}>{empQ.data.contract_notes}</div>
            </div>
          )}
          <div style={{ fontWeight: 600, marginBottom: 8 }}>Tema</div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 16 }}>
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
          {profile?.role === "anstalld" && (
            <button type="button" onClick={logout} style={{ marginTop: 20, width: "100%", height: 46, borderRadius: 12, border: `1px solid ${C.line}`, background: C.card, color: C.ink, fontSize: 15, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>Logga ut</button>
          )}
          <p style={{ fontSize: 12.5, color: C.muted, marginTop: 18, lineHeight: 1.5 }}>
            Tips: öppna den här sidan i mobilen och välj ”Lägg till på hemskärmen” så kommer du hit med ett tryck. Senast uppdaterad {dateTime(new Date(now).toISOString())}.
          </p>
        </div>
      )}

      {/* Flikrad */}
      <nav style={{ position: "sticky", bottom: 10, marginTop: 24, display: "flex", background: C.card, border: `1px solid ${C.line}`, borderRadius: 20, padding: 6, boxShadow: "0 8px 24px rgba(0,0,0,.12)", zIndex: 5 }}>
        {TABS.map((t) => (
          <button key={t.k} type="button" onClick={() => setTab(t.k)} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 3, padding: "8px 4px", border: "none", borderRadius: 14, background: tab === t.k ? C.soft : "transparent", color: tab === t.k ? C.green : C.muted, cursor: "pointer", fontFamily: "inherit", fontSize: 12, fontWeight: 700 }}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={t.icon} /></svg>
            {t.label}
          </button>
        ))}
      </nav>
    </Wrap>
  );
}

const cardS = (): React.CSSProperties => ({ background: C.card, border: `1px solid ${C.line}`, borderRadius: 16, padding: 16, boxSizing: "border-box", color: C.ink });
const h2S = (): React.CSSProperties => ({ fontFamily: "Outfit, sans-serif", fontSize: 18, fontWeight: 700, color: C.ink, margin: "6px 0 12px" });
const selS = (): React.CSSProperties => ({ height: 40, border: `1px solid ${C.line}`, borderRadius: 8, padding: "0 10px", font: "inherit", fontSize: 15, background: C.card, color: C.ink });

function Tile({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div style={{ ...cardS(), padding: "14px 14px" }}>
      <div style={{ fontSize: 12.5, color: C.muted, fontWeight: 600 }}>{label}</div>
      <div style={{ fontFamily: "Outfit, sans-serif", fontSize: 26, fontWeight: 700, color: C.ink, margin: "2px 0" }}>{value}</div>
      <div style={{ fontSize: 12.5, color: C.muted }}>{sub}</div>
    </div>
  );
}

function Wrap({ children }: { children: React.ReactNode }) {
  const bg = C.name === "Natt" ? C.bg : `linear-gradient(180deg, ${C.soft} 0%, #FFFFFF 460px)`;
  return (
    <div style={{ background: bg, minHeight: "calc(100vh - 70px)", color: C.ink }}>
      <div style={{ maxWidth: 520, margin: "0 auto", padding: "20px 16px 24px", minWidth: 0 }}>{children}</div>
    </div>
  );
}
function Notice({ children }: { children: React.ReactNode }) {
  return <div style={{ ...cardS(), background: C.amberBg, borderColor: "#F3D58B", color: C.amber, lineHeight: 1.55 }}>{children}</div>;
}
