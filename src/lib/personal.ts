/**
 * Personal & tid — typer och hjälpfunktioner som delas av /personal (admin) och /stampla (anställd).
 * Tabellerna kommer från supabase-functions/personal-tid.sql (körs för hand). Se CLAUDE.md, "Personal & tid".
 */
export type Employee = {
  id: string;
  profile_id: string | null;
  full_name: string;
  personnummer: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  postal_code: string | null;
  city: string | null;
  employment_type: string;
  start_date: string | null;
  end_date: string | null;
  probation_months: number | null;
  title: string | null;
  duties: string | null;
  workplace: string | null;
  hours_per_week: number | null;
  pay_type: string;
  pay_amount: number | null;
  pay_day: string | null;
  vacation_days: string | number | null; // fritext sedan 2026-12-04 (kolumnen var tidigare int)
  notice_period: string | null;
  collective_agreement: string | null;
  insurance: string | null;
  bank_account: string | null;
  emergency_contact: string | null;
  notes: string | null;
  contract_notes?: string | null; // skrivs ut i avtalet och syns för den anställde
  active: boolean;
  contract_signed_at: string | null;
  contract_sent_at?: string | null; // skickat till den anställdes app
  contract_accepted_at?: string | null; // digitalt godkänt av den anställde
  contract_accepted_prev_at?: string | null; // tidigare godkännande som upphävdes av ändrade villkor
};

export type Shift = {
  id: string;
  employee_id: string;
  property_id: string | null;
  starts_at: string;
  ends_at: string;
  note: string | null;
};

export type OvertimeStatus = "ingen" | "vantar" | "godkand" | "avslagen";
export type TimeEntry = {
  id: string;
  employee_id: string;
  shift_id: string | null;
  property_id: string | null;
  clock_in: string;
  clock_out: string | null;
  actual_out: string | null;
  break_minutes: number;
  overtime_minutes: number;
  overtime_status: OvertimeStatus;
  note: string | null;
  source: "app" | "admin";
  created_at: string;
};

export type EntryLog = {
  id: string;
  entry_id: string;
  employee_id: string;
  action: string;
  actor_name: string | null;
  old_value: Record<string, unknown> | null;
  new_value: Record<string, unknown> | null;
  reason: string | null;
  created_at: string;
};

export type Company = {
  name?: string | null;
  org_number?: string | null;
  address?: string | null;
  postal_city?: string | null;
  phone?: string | null;
  email?: string | null;
  workplace?: string | null;
  logo_data?: string | null;
};

export const EMPLOYMENT_TYPES: Array<{ value: string; label: string }> = [
  { value: "tillsvidare", label: "Tillsvidareanställning" },
  { value: "visstid", label: "Visstidsanställning" },
  { value: "vikariat", label: "Vikariat" },
  { value: "provanstallning", label: "Provanställning" },
  { value: "timanstallning", label: "Timanställning" },
];
export const employmentLabel = (v: string | null | undefined) => EMPLOYMENT_TYPES.find((t) => t.value === v)?.label ?? v ?? "—";

export const OT_LABEL: Record<OvertimeStatus, string> = { ingen: "Ingen", vantar: "Väntar på godkännande", godkand: "Godkänd", avslagen: "Avslagen" };

/** Det som saknas innan ett avtal går att skriva ut — det som lagen om anställningsbevis kräver i grunden. */
export function missingForContract(e: Employee): string[] {
  const m: string[] = [];
  if (!e.full_name?.trim()) m.push("namn");
  if (!e.personnummer?.trim()) m.push("personnummer");
  if (!e.start_date) m.push("startdatum");
  if (!e.title?.trim()) m.push("befattning");
  if (!e.duties?.trim()) m.push("arbetsuppgifter");
  if (e.pay_amount == null) m.push("lön");
  if (e.hours_per_week == null) m.push("arbetstid");
  if (e.employment_type !== "tillsvidare" && e.employment_type !== "timanstallning" && !e.end_date && e.employment_type !== "provanstallning") m.push("slutdatum");
  return m;
}

// ---- datum och tid (allt visas i svensk tid; databasen lagrar UTC) ----------------------------------------
export const pad = (n: number) => String(n).padStart(2, "0");
export const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const hm = (iso: string | Date | null | undefined) => {
  if (!iso) return "—";
  const d = typeof iso === "string" ? new Date(iso) : iso;
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
export const dayLabel = (iso: string | Date) =>
  (typeof iso === "string" ? new Date(iso.length <= 10 ? `${iso}T00:00:00` : iso) : iso).toLocaleDateString("sv-SE", { weekday: "short", day: "numeric", month: "short" });
export const longDate = (iso: string | null | undefined) =>
  iso ? new Date(iso.length <= 10 ? `${iso}T00:00:00` : iso).toLocaleDateString("sv-SE", { day: "numeric", month: "long", year: "numeric" }) : "—";
export const dateTime = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString("sv-SE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—";

/** Lokal tid på formen "YYYY-MM-DD" + "HH:MM" → ISO (UTC). */
export function localToIso(date: string, time: string): string {
  return new Date(`${date}T${time}:00`).toISOString();
}
export function isoToLocalParts(iso: string | null | undefined): { date: string; time: string } {
  if (!iso) return { date: "", time: "" };
  const d = new Date(iso);
  return { date: ymd(d), time: hm(d) };
}

export function mondayOf(d: Date): Date {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const wd = (x.getDay() + 6) % 7;
  x.setDate(x.getDate() - wd);
  return x;
}
export const addDays = (d: Date, n: number) => {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
};
export function isoWeek(d: Date): number {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
  const y = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return Math.ceil(((t.getTime() - y.getTime()) / 86_400_000 + 1) / 7);
}

export const minutesBetween = (a: string, b: string) => Math.max(0, Math.round((new Date(b).getTime() - new Date(a).getTime()) / 60_000));
/** Arbetad tid i minuter: ut − in − rast (+ godkänd övertid). Öppen rad räknas till nu. */
export function workedMinutes(e: TimeEntry, now = Date.now()): number {
  const end = e.clock_out ?? new Date(now).toISOString();
  let m = minutesBetween(e.clock_in, end) - (e.break_minutes ?? 0);
  if (e.overtime_status === "godkand") m += e.overtime_minutes;
  return Math.max(0, m);
}
export const fmtDur = (min: number) => `${Math.floor(min / 60)} h ${pad(min % 60)} min`;
export const fmtHours = (min: number) => (min / 60).toLocaleString("sv-SE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Varningar på ett pass mot arbetstidslagens grunder: dygnsvila och passlängd. Rent stöd — inget stoppas. */
export function shiftWarnings(s: Shift, others: Shift[]): string[] {
  const w: string[] = [];
  const len = minutesBetween(s.starts_at, s.ends_at);
  if (len > 10 * 60) w.push("Passet är längre än 10 timmar.");
  const mine = others.filter((o) => o.employee_id === s.employee_id && o.id !== s.id);
  for (const o of mine) {
    if (new Date(o.starts_at) < new Date(s.ends_at) && new Date(s.starts_at) < new Date(o.ends_at)) {
      w.push("Passet överlappar ett annat pass.");
      break;
    }
  }
  for (const o of mine) {
    const gapBefore = (new Date(s.starts_at).getTime() - new Date(o.ends_at).getTime()) / 3_600_000;
    const gapAfter = (new Date(o.starts_at).getTime() - new Date(s.ends_at).getTime()) / 3_600_000;
    if ((gapBefore >= 0 && gapBefore < 11) || (gapAfter >= 0 && gapAfter < 11)) {
      w.push("Mindre än 11 timmars dygnsvila till ett annat pass.");
      break;
    }
  }
  return w;
}

export function csvCell(v: unknown): string {
  const s = String(v ?? "");
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export function downloadCsv(name: string, rows: Array<Array<unknown>>) {
  const body = rows.map((r) => r.map(csvCell).join(";")).join("\r\n");
  const blob = new Blob(["﻿" + body], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

/** Funktionen/tabellen kan saknas tills SQL:en körts — då visar vi en notis i stället för ett fel. */
export function isMissingTable(err: unknown): boolean {
  const e = err as { code?: string; message?: string } | null;
  if (!e) return false;
  return e.code === "42P01" || e.code === "PGRST205" || e.code === "PGRST202" || /does not exist|schema cache/i.test(e.message ?? "");
}
