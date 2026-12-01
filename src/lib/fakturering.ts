/** Fakturering (del 3). Tabeller och funktioner: supabase-functions/fakturering.sql. Beräkningen här är bara förhandsvisning —
 *  databasen räknar om när fakturan utfärdas (issue_invoice) och är den som gäller. Måste ge samma resultat: radsumma
 *  avrundas till öre, moms räknas per rad på den avrundade summan. */
import type { Company } from "./personal";

export type Invoice = {
  id: string; number: number | null; kind: "faktura" | "kredit"; credit_of: string | null; status: "utkast" | "utfardad";
  property_id: string | null; customer_name: string; customer_org: string | null; customer_address: string | null; customer_postal_city: string | null;
  customer_email: string | null; customer_ref: string | null; our_ref: string | null;
  invoice_date: string; due_date: string; intro_text: string | null;
  net: number; vat: number; gross: number; sent_at: string | null; sent_to: string | null; issued_at: string | null; created_at: string;
};
export type InvoiceLine = { id?: string; description: string; quantity: number; unit: string; unit_price: number; vat_rate: number; time_entry_ids: string[] };
export type InvoiceSettings = { next_number: number; payment_days: number; f_tax: boolean; vat_reg_no: string | null; bankgiro: string | null; plusgiro: string | null; payment_note: string | null; footer_text: string | null };

export const UNITS = ["st", "tim", "fastpris", "mån", "år", "km", "dag"];
export const VAT_RATES = [25, 12, 6, 0];

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export const lineNet = (l: Pick<InvoiceLine, "quantity" | "unit_price">) => r2((Number(l.quantity) || 0) * (Number(l.unit_price) || 0));

export function calcTotals(lines: InvoiceLine[]) {
  const byRate = new Map<number, { net: number; vat: number }>();
  let net = 0, vat = 0;
  for (const l of lines) {
    const n = lineNet(l), v = r2((n * (Number(l.vat_rate) || 0)) / 100);
    net += n; vat += v;
    const b = byRate.get(Number(l.vat_rate)) ?? { net: 0, vat: 0 };
    byRate.set(Number(l.vat_rate), { net: r2(b.net + n), vat: r2(b.vat + v) });
  }
  return { net: r2(net), vat: r2(vat), gross: r2(net + vat), byRate: Array.from(byRate.entries()).sort((a, b) => b[0] - a[0]) };
}

export const kr = (n: number) => (Number(n) || 0).toLocaleString("sv-SE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " kr";
export const num3 = (n: number) => (Number(n) || 0).toLocaleString("sv-SE", { maximumFractionDigits: 3 });
export const addDaysIso = (iso: string, days: number) => { const d = new Date(iso + "T12:00:00"); d.setDate(d.getDate() + days); return d.toISOString().slice(0, 10); };
export const invoiceLabel = (i: Pick<Invoice, "kind" | "number">) => `${i.kind === "kredit" ? "Kreditfaktura" : "Faktura"} ${i.number ?? "(utkast)"}`;

export function invoiceError(e: unknown): string {
  const m = (e as { message?: string })?.message ?? "";
  if (/relation .* does not exist|42P01|PGRST205|PGRST202|schema cache/.test(m + ((e as { code?: string })?.code ?? ""))) return "Faktureringen är inte påslagen ännu. Kör fakturering.sql i Supabase.";
  return m || "Något gick fel.";
}
export const isMissingInvoiceTable = (e: unknown) => /does not exist|42P01|PGRST205|schema cache/.test(((e as { message?: string })?.message ?? "") + ((e as { code?: string })?.code ?? ""));

const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const nl = (s: unknown) => esc(s).replace(/\n/g, "<br>");

/** A4-faktura i eget fönster (Skriv ut / spara som PDF). Måste anropas synkront i klickhandlern, med redan laddad data. */
export function printInvoice(inv: Invoice, lines: InvoiceLine[], co: Company | null, st: InvoiceSettings | null): boolean {
  const w = window.open("", "_blank", "width=900,height=1100");
  if (!w) return false;
  const t = calcTotals(lines);
  const logo = co?.logo_data && co.logo_data.startsWith("data:image/") ? `<img src="${co.logo_data}" alt="">` : "";
  const credit = inv.kind === "kredit";
  const coLines = [co?.address, co?.postal_city].filter(Boolean).map(esc).join("<br>");
  const rows = lines.map((l) => `<tr><td>${nl(l.description)}</td><td class="n">${num3(l.quantity)}</td><td>${esc(l.unit)}</td><td class="n">${kr(l.unit_price)}</td><td class="n">${l.vat_rate} %</td><td class="n">${kr(lineNet(l))}</td></tr>`).join("");
  const pay = [st?.bankgiro ? `Bankgiro ${esc(st.bankgiro)}` : "", st?.plusgiro ? `Plusgiro ${esc(st.plusgiro)}` : ""].filter(Boolean).join(" · ");
  const foot = [co?.name, co?.org_number ? `Org.nr ${co.org_number}` : "", st?.vat_reg_no ? `Momsreg.nr ${st.vat_reg_no}` : "", st?.f_tax ? "Godkänd för F-skatt" : "", co?.email, co?.phone].filter(Boolean).map(esc).join(" · ");
  w.document.write(`<!doctype html><html lang="sv"><head><meta charset="utf-8"><title>${esc(invoiceLabel(inv))}</title><style>
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  @page { size: A4; margin: 14mm 16mm 22mm; }
  body { font: 12px/1.5 Inter, Arial, sans-serif; color: #111; margin: 0; }
  .top { display: flex; justify-content: space-between; align-items: flex-start; gap: 20px; border-bottom: 3px solid #5CB84A; padding-bottom: 12px; }
  .top img { max-height: 56px; max-width: 170px; }
  .name { font: 700 18px Outfit, Arial, sans-serif; color: #0D2B1E; }
  h1 { font: 700 26px Outfit, Arial, sans-serif; color: #0D2B1E; margin: 0; text-align: right; }
  .meta { display: grid; grid-template-columns: 1.2fr 1fr; gap: 24px; margin: 18px 0; }
  .meta dl { margin: 0; display: grid; grid-template-columns: 120px 1fr; gap: 3px 10px; }
  .meta dt { color: #6B7280; } .meta dd { margin: 0; font-weight: 600; }
  .to b { font-size: 14px; }
  table { width: 100%; border-collapse: collapse; margin-top: 6px; }
  th { text-align: left; background: #0D2B1E; color: #fff; padding: 6px 8px; font-size: 11px; }
  td { padding: 7px 8px; border-bottom: 1px solid #E5E7EB; vertical-align: top; }
  .n { text-align: right; white-space: nowrap; } th.n { text-align: right; }
  tr { page-break-inside: avoid; }
  .sum { margin: 14px 0 0 auto; width: 300px; }
  .sum div { display: flex; justify-content: space-between; padding: 3px 0; }
  .sum .big { font: 700 16px Outfit, Arial, sans-serif; border-top: 2px solid #0D2B1E; margin-top: 4px; padding-top: 7px; color: #0D2B1E; }
  .pay { margin-top: 22px; padding: 10px 14px; background: #F0F7EE; border-left: 4px solid #5CB84A; border-radius: 0 8px 8px 0; page-break-inside: avoid; }
  .foot { position: fixed; left: 16mm; right: 16mm; bottom: 8mm; border-top: 1px solid #E5E7EB; padding-top: 5px; font-size: 9.5px; color: #6B7280; text-align: center; }
  @media print { .noprint { display: none; } }
  </style></head><body>
  <div class="top"><div>${logo}<div class="name">${esc(co?.name || "BAYT")}</div><div style="color:#555;font-size:11px">${coLines}</div></div>
  <div><h1>${credit ? "KREDITFAKTURA" : "FAKTURA"}</h1><div style="text-align:right;font-weight:700;font-size:15px">Nr ${inv.number ?? "—"}</div></div></div>
  <div class="meta"><div class="to"><div style="color:#6B7280;font-size:11px">Faktureras till</div><b>${esc(inv.customer_name)}</b><br>${[inv.customer_org ? "Org.nr " + inv.customer_org : "", inv.customer_address, inv.customer_postal_city].filter(Boolean).map(esc).join("<br>")}</div>
  <dl><dt>${credit ? "Kreditdatum" : "Fakturadatum"}</dt><dd>${esc(inv.invoice_date)}</dd>${credit ? "" : `<dt>Förfallodag</dt><dd>${esc(inv.due_date)}</dd>`}${inv.customer_ref ? `<dt>Er referens</dt><dd>${esc(inv.customer_ref)}</dd>` : ""}${inv.our_ref ? `<dt>Vår referens</dt><dd>${esc(inv.our_ref)}</dd>` : ""}</dl></div>
  ${inv.intro_text ? `<p>${nl(inv.intro_text)}</p>` : ""}
  <table><thead><tr><th>Beskrivning</th><th class="n">Antal</th><th>Enhet</th><th class="n">À-pris</th><th class="n">Moms</th><th class="n">Belopp</th></tr></thead><tbody>${rows}</tbody></table>
  <div class="sum"><div><span>Summa exkl. moms</span><span>${kr(t.net)}</span></div>${t.byRate.map(([r, b]) => `<div><span>Moms ${r} %</span><span>${kr(b.vat)}</span></div>`).join("")}<div class="big"><span>${credit ? "Att få tillbaka" : "Att betala"}</span><span>${kr(t.gross)}</span></div></div>
  ${credit ? "" : `<div class="pay"><b>Betalning</b><br>Förfallodag ${esc(inv.due_date)}${pay ? " · " + pay : ""}<br>Ange fakturanummer ${inv.number ?? ""} vid betalning.${st?.payment_note ? "<br>" + nl(st.payment_note) : ""}</div>`}
  ${st?.footer_text ? `<p style="margin-top:14px;color:#555">${nl(st.footer_text)}</p>` : ""}
  <div class="foot">${foot}</div>
  <p class="noprint" style="text-align:center;margin-top:24px"><button onclick="window.print()" style="font:600 14px Inter,Arial;padding:10px 22px;border-radius:8px;border:0;background:#3D8A30;color:#fff;cursor:pointer">Skriv ut / spara som PDF</button></p>
  <script>window.onload=function(){setTimeout(function(){window.print()},350)}</script></body></html>`);
  w.document.close();
  return true;
}
