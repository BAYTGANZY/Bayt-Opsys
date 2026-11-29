// Utskrifter för Personal & tid: anställningsavtal, närvaroförteckning (personalliggare), tidrapport och ändringslogg.
// Öppnar ett eget fönster med ren A4-vy — inget sparas, inget skickas. Samma mönster som andrahand-print.ts.
import { type Company, type Employee, type EntryLog, type TimeEntry, employmentLabel, fmtDur, hm, longDate, workedMinutes, dayLabel, OT_LABEL } from "./personal";

const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const nl = (s: unknown) => esc(s).replace(/\n/g, "<br>");

const CSS = `
  @page { size: A4; margin: 16mm; }
  * { box-sizing: border-box; }
  body { font: 12.5px/1.5 Inter, Arial, sans-serif; color: #111; margin: 0; }
  h1 { font: 700 21px Outfit, Arial, sans-serif; margin: 0 0 4px; color: #0D2B1E; }
  h2 { font: 700 14px Outfit, Arial, sans-serif; margin: 18px 0 6px; color: #0D2B1E; }
  .lh { display: flex; gap: 14px; align-items: center; border-bottom: 2px solid #0D2B1E; padding-bottom: 10px; margin-bottom: 16px; font-size: 11.5px; color: #444; }
  .lh img { max-height: 54px; max-width: 150px; }
  .lh-name { font-weight: 700; font-size: 14px; color: #0D2B1E; }
  table { width: 100%; border-collapse: collapse; }
  table.kv th { text-align: left; width: 34%; font-weight: 500; color: #555; padding: 4px 8px 4px 0; vertical-align: top; }
  table.kv td { padding: 4px 0; font-weight: 600; }
  table.grid th, table.grid td { border: 1px solid #ccc; padding: 4px 6px; text-align: left; font-size: 11.5px; }
  table.grid th { background: #F3F4F6; font-weight: 700; }
  td.n, th.n { text-align: right; }
  tr { page-break-inside: avoid; }
  .muted { color: #666; font-size: 11px; }
  .sign { display: grid; grid-template-columns: 1fr 1fr; gap: 36px; margin-top: 46px; page-break-inside: avoid; }
  .sign div { border-top: 1px solid #111; padding-top: 4px; font-size: 11.5px; }
  .note { margin-top: 18px; padding: 8px 10px; background: #F9FAFB; border: 1px solid #E5E7EB; font-size: 11px; color: #555; }
  .tot { font-weight: 700; background: #F3F4F6; }
  @media print { .noprint { display: none; } }
`;

function head(c: Company | null): string {
  const logo = c?.logo_data && c.logo_data.startsWith("data:image/") ? `<img src="${c.logo_data}" alt="">` : "";
  const lines = [c?.address, c?.postal_city, c?.phone, c?.email].filter((x): x is string => !!x && !!x.trim());
  return `<div class="lh">${logo}<div><div class="lh-name">${esc(c?.name || "Arbetsgivare")}</div>${c?.org_number ? `<div>Org.nr ${esc(c.org_number)}</div>` : ""}${lines.map((l) => `<div>${esc(l)}</div>`).join("")}</div></div>`;
}

function openPrint(title: string, body: string): boolean {
  const w = window.open("", "_blank", "width=900,height=1100");
  if (!w) return false;
  w.document.write(`<!doctype html><html lang="sv"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${CSS}</style></head><body>${body}
<p class="noprint" style="text-align:center;margin-top:24px"><button onclick="window.print()" style="font:600 14px Inter,Arial;padding:10px 22px;border-radius:8px;border:0;background:#3D8A30;color:#fff;cursor:pointer">Skriv ut / spara som PDF</button></p>
<script>window.onload=function(){setTimeout(function(){window.print()},350)}</script></body></html>`);
  w.document.close();
  return true;
}

const row = (k: string, v: unknown) => `<tr><th>${esc(k)}</th><td>${v === null || v === undefined || v === "" ? "—" : nl(v)}</td></tr>`;

/** Anställningsavtal för underskrift för hand. Mallen är ett utkast — låt en jurist/kollektivavtalet granska den. */
export function printContract(e: Employee, c: Company | null): boolean {
  const addr = [e.address, [e.postal_code, e.city].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  const pay = e.pay_amount == null ? null : `${Number(e.pay_amount).toLocaleString("sv-SE")} kr ${e.pay_type === "timlon" ? "per timme" : "per månad"}`;
  const isTemp = e.employment_type === "visstid" || e.employment_type === "vikariat";
  const body = `${head(c)}
<h1>Anställningsavtal</h1>
<div class="muted">Anställningsbevis enligt lagen (1982:80) om anställningsskydd och lagen om anställningsbevis</div>

<h2>1. Parter</h2>
<table class="kv">
${row("Arbetsgivare", `${c?.name ?? ""}${c?.org_number ? `, org.nr ${c.org_number}` : ""}`)}
${row("Arbetstagare", e.full_name)}
${row("Personnummer", e.personnummer)}
${row("Adress", addr)}
${row("Telefon / e-post", [e.phone, e.email].filter(Boolean).join(" · "))}
</table>

<h2>2. Anställningen</h2>
<table class="kv">
${row("Anställningsform", employmentLabel(e.employment_type))}
${row("Tillträdesdag", longDate(e.start_date))}
${isTemp ? row("Anställningen upphör", e.end_date ? longDate(e.end_date) : "enligt överenskommelse") : ""}
${e.employment_type === "provanstallning" || e.probation_months ? row("Provanställning", e.probation_months ? `${e.probation_months} månader` : "ja") : ""}
${row("Befattning", e.title)}
${row("Arbetsuppgifter", e.duties)}
${row("Arbetsställe", e.workplace || c?.workplace)}
</table>

<h2>3. Arbetstid, lön och semester</h2>
<table class="kv">
${row("Arbetstid", e.hours_per_week == null ? null : `${e.hours_per_week} timmar per vecka, enligt schema`)}
${row("Lön", pay)}
${row("Löneutbetalning", e.pay_day)}
${row("Semester", e.vacation_days == null ? null : `${e.vacation_days} dagar per semesterår, enligt semesterlagen`)}
</table>

<h2>4. Villkor i övrigt</h2>
<table class="kv">
${row("Uppsägningstid", e.notice_period || "Enligt lag (LAS) och eventuellt kollektivavtal")}
${row("Kollektivavtal", e.collective_agreement || "Inget kollektivavtal tillämpas")}
${row("Försäkringar / pension", e.insurance)}
</table>

<div class="note">Arbetsgivaren behandlar arbetstagarens personuppgifter för att kunna administrera anställningen, löneutbetalning och tidrapportering. Närmare information lämnas av arbetsgivaren.</div>

<p>Detta avtal är upprättat i två exemplar, varav parterna tagit var sitt.</p>
<div class="sign"><div>Ort och datum<br><br>Arbetsgivare${c?.name ? `, ${esc(c.name)}` : ""}</div><div>Ort och datum<br><br>Arbetstagare, ${esc(e.full_name)}</div></div>`;
  return openPrint(`Anställningsavtal – ${e.full_name}`, body);
}

export type ReportOpts = {
  company: Company | null;
  from: string;
  to: string;
  propertyNames?: Record<string, string>;
};

/**
 * Närvaroförteckning i personalliggarens form: vem, personnummer, dag, in, ut, arbetsställe.
 * Rader sorteras på datum och in-tid. Ändringar som gjorts i efterhand står i ändringsloggen, inte här.
 */
export function printAttendance(entries: TimeEntry[], employees: Employee[], o: ReportOpts, withPnr = true): boolean {
  const emp = new Map(employees.map((e) => [e.id, e]));
  const rows = [...entries].sort((a, b) => a.clock_in.localeCompare(b.clock_in));
  const tr = rows
    .map((r) => {
      const e = emp.get(r.employee_id);
      const place = (r.property_id && o.propertyNames?.[r.property_id]) || o.company?.workplace || "";
      return `<tr><td>${esc(dayLabel(r.clock_in))}</td><td>${esc(e?.full_name ?? "—")}</td>${withPnr ? `<td>${esc(e?.personnummer ?? "—")}</td>` : ""}<td>${hm(r.clock_in)}</td><td>${r.clock_out ? hm(r.clock_out) : "pågår"}</td><td>${esc(place)}</td></tr>`;
    })
    .join("");
  const body = `${head(o.company)}
<h1>Närvaroförteckning</h1>
<div class="muted">Period ${esc(longDate(o.from))} – ${esc(longDate(o.to))} · Arbetsgivare ${esc(o.company?.name ?? "—")}${o.company?.org_number ? `, org.nr ${esc(o.company.org_number)}` : ""} · Utskriven ${esc(new Date().toLocaleString("sv-SE"))}</div>
<table class="grid" style="margin-top:12px"><tr><th>Datum</th><th>Namn</th>${withPnr ? "<th>Personnummer</th>" : ""}<th>In</th><th>Ut</th><th>Arbetsställe</th></tr>${tr || `<tr><td colspan="6">Inga registrerade tider i perioden.</td></tr>`}</table>
<div class="note">Uppgifterna är hämtade ur plattformens tidregistrering. Stämplingens tidpunkt sätts av servern, och varje ändring i efterhand sparas med vem som gjorde den och varför. Kontrollera med revisor eller Skatteverkets information om personalliggare att formen uppfyller kraven för just er bransch.</div>`;
  return openPrint("Närvaroförteckning", body);
}

/** Tidrapport för en anställd: dag för dag, rast, övertid och summa. Underlag för lön och för myndighet. */
export function printTimesheet(e: Employee, entries: TimeEntry[], o: ReportOpts, withPnr = true): boolean {
  const rows = [...entries].filter((r) => r.employee_id === e.id).sort((a, b) => a.clock_in.localeCompare(b.clock_in));
  let tot = 0, ot = 0, otPending = 0;
  const tr = rows
    .map((r) => {
      const w = workedMinutes(r);
      tot += w;
      if (r.overtime_status === "godkand") ot += r.overtime_minutes;
      if (r.overtime_status === "vantar") otPending += r.overtime_minutes;
      return `<tr><td>${esc(dayLabel(r.clock_in))}</td><td>${hm(r.clock_in)}</td><td>${r.clock_out ? hm(r.clock_out) : "pågår"}</td><td class="n">${r.break_minutes}</td><td class="n">${r.overtime_minutes > 0 ? `${r.overtime_minutes} (${esc(OT_LABEL[r.overtime_status])})` : ""}</td><td class="n">${fmtDur(w)}</td><td>${esc(r.note ?? "")}</td></tr>`;
    })
    .join("");
  const body = `${head(o.company)}
<h1>Tidrapport</h1>
<table class="kv" style="margin-bottom:8px">${row("Anställd", e.full_name)}${withPnr ? row("Personnummer", e.personnummer) : ""}${row("Period", `${longDate(o.from)} – ${longDate(o.to)}`)}${row("Anställningsform", employmentLabel(e.employment_type))}</table>
<table class="grid"><tr><th>Datum</th><th>In</th><th>Ut</th><th class="n">Rast (min)</th><th class="n">Övertid (min)</th><th class="n">Arbetad tid</th><th>Notering</th></tr>
${tr || `<tr><td colspan="7">Inga registrerade tider i perioden.</td></tr>`}
<tr class="tot"><td colspan="5">Summa arbetad tid</td><td class="n">${fmtDur(tot)}</td><td></td></tr></table>
<p class="muted">Godkänd övertid ingår i summan (${fmtDur(ot)}).${otPending ? ` Övertid som väntar på godkännande (${fmtDur(otPending)}) ingår inte.` : ""} Rast om 30 min dras automatiskt på pass över fem timmar.</p>
<div class="sign"><div>Datum och underskrift, anställd</div><div>Datum och underskrift, arbetsgivare</div></div>`;
  return openPrint(`Tidrapport – ${e.full_name}`, body);
}

/** Ändringslogg: allt som rättats i efterhand, med vem och varför. Visas för myndighet vid granskning. */
export function printChangeLog(logs: EntryLog[], employees: Employee[], o: ReportOpts): boolean {
  const emp = new Map(employees.map((e) => [e.id, e.full_name]));
  const t = (v: Record<string, unknown> | null) => (v ? `${hm(v.clock_in as string)}–${v.clock_out ? hm(v.clock_out as string) : "pågår"}` : "—");
  const tr = logs
    .filter((l) => l.action === "andrad")
    .map((l) => `<tr><td>${esc(new Date(l.created_at).toLocaleString("sv-SE"))}</td><td>${esc(emp.get(l.employee_id) ?? "—")}</td><td>${esc(t(l.old_value))}</td><td>${esc(t(l.new_value))}</td><td>${esc(l.actor_name ?? "—")}</td><td>${esc(l.reason ?? "")}</td></tr>`)
    .join("");
  const body = `${head(o.company)}<h1>Ändringslogg för tidregistrering</h1>
<div class="muted">Period ${esc(longDate(o.from))} – ${esc(longDate(o.to))}</div>
<table class="grid" style="margin-top:12px"><tr><th>Ändrad</th><th>Anställd</th><th>Före (in–ut)</th><th>Efter (in–ut)</th><th>Ändrad av</th><th>Anledning</th></tr>${tr || `<tr><td colspan="6">Inga ändringar i efterhand i perioden.</td></tr>`}</table>`;
  return openPrint("Ändringslogg", body);
}

