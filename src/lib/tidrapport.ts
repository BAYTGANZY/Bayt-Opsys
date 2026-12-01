/** Tidrapport per ärende + avtal per förening (BAYT:s egen fakturering, del 1–2). Tabellerna: tidrapport-avtal.sql. */
import { inspectionTypeLabel } from "@/lib/inspection-tokens";

export type ArendeKind = "issue" | "inspection" | "project";

export type WorkTime = {
  id: string;
  arende_kind: ArendeKind;
  issue_id: string | null;
  inspection_id: string | null;
  project_id: string | null;
  arende_title: string | null;
  property_id: string;
  performed_by: string | null;
  performed_by_name: string | null;
  performed_on: string;
  minutes: number;
  billable: boolean;
  invoice_comment: string | null;
  contract_id: string | null;
  invoice_id: string | null;
  created_at: string;
};

export type Contract = {
  id: string;
  property_id: string;
  title: string;
  scope_text: string | null;
  valid_from: string;
  valid_to: string | null;
  file_path: string | null;
  file_name: string | null;
};

export type ContractPrice = {
  contract_id: string;
  fixed_fee_amount: number | null;
  fixed_fee_period: "manad" | "ar";
  hourly_rate: number | null;
  vat_rate: number;
};

export const QUICK_MINUTES: Array<[number, string]> = [[15, "15 min"], [30, "30 min"], [45, "45 min"], [60, "1 tim"]];

export const KIND_COLUMN: Record<ArendeKind, "issue_id" | "inspection_id" | "project_id"> = {
  issue: "issue_id",
  inspection: "inspection_id",
  project: "project_id",
};

/** 90 → "1 tim 30 min", 120 → "2 tim", 25 → "25 min". */
export function fmtMinutes(min: number): string {
  const m = Math.max(0, Math.round(min));
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (h === 0) return `${r} min`;
  return r === 0 ? `${h} tim` : `${h} tim ${r} min`;
}

/** 90 → "1,5" — decimaltimmar som på en faktura. */
export const hoursDecimal = (min: number) => (Math.round((min / 60) * 100) / 100).toLocaleString("sv-SE", { maximumFractionDigits: 2 });

export const fmtKr = (n: number) => `${Math.round(n).toLocaleString("sv-SE")} kr`;

export const sumMinutes = (rows: Array<{ minutes: number }>) => rows.reduce((a, r) => a + r.minutes, 0);

/** Titeln som visas: besiktningens typ är rå text i databasen och översätts som i resten av appen. */
export function arendeTitleOf(r: Pick<WorkTime, "arende_kind" | "arende_title">): string {
  if (!r.arende_title) return "Raderat ärende";
  return r.arende_kind === "inspection" ? inspectionTypeLabel(r.arende_title) : r.arende_title;
}

/** Avtalet som gäller ett visst datum (senast startade vinner). */
export function contractOn(contracts: Contract[], date: string): Contract | null {
  const c = contracts
    .filter((x) => x.valid_from <= date && (!x.valid_to || x.valid_to >= date))
    .sort((a, b) => b.valid_from.localeCompare(a.valid_from));
  return c[0] ?? null;
}

export const monthKey = (ymd: string) => ymd.slice(0, 7);
export const monthLabel = (key: string) => {
  const [y, m] = key.split("-").map(Number);
  const s = new Date(y, (m || 1) - 1, 1).toLocaleDateString("sv-SE", { month: "long", year: "numeric" });
  return s.charAt(0).toUpperCase() + s.slice(1);
};

/** Postgres-fel → svenska. Låset i work_time_lock() ger P0001 med egen text. */
export function tidError(e: unknown): string {
  const m = (e as { message?: string })?.message ?? "";
  if (m.includes("fakturerad")) return m;
  if (/relation .* does not exist|42P01|PGRST205/.test(m)) return "Tabellerna för tidrapport saknas. Kör tidrapport-avtal.sql i Supabase först.";
  return m || "Något gick fel.";
}
export const isMissingTidTable = (e: unknown) => /does not exist|42P01|PGRST205|schema cache/.test(((e as { message?: string })?.message ?? "") + ((e as { code?: string })?.code ?? ""));
