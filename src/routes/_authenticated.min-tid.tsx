import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/lib/auth";
import { isStaff } from "@/lib/permissions";
import { Chip, Notice, P, card, inp } from "@/components/personal/ui";
import { type ContractPrice, type WorkTime, arendeTitleOf, contractOn, fmtKr, fmtMinutes, hoursDecimal, isMissingTidTable, monthKey, monthLabel, sumMinutes, type Contract } from "@/lib/tidrapport";
import { longDate } from "@/lib/personal";

/**
 * /min-tid — tid per ärende, per förening och månad. Medarbetare ser bara sin egen tid och aldrig kronor
 * (RLS i tidrapport-avtal.sql). Admin ser alla och kronor (timmar × avtalets timpris). Se CLAUDE.md, "Tidrapport".
 */
export const Route = createFileRoute("/_authenticated/min-tid")({
  head: () => ({ meta: [{ title: "Min tid — BAYT" }] }),
  component: MinTidPage,
});

function MinTidPage() {
  const { profile } = useAuth();
  const isAdmin = profile?.role === "admin";
  const [month, setMonth] = useState<string>(() => monthKey(new Date().toISOString().slice(0, 10)));
  const [onlyMine, setOnlyMine] = useState(false);

  const q = useQuery({
    queryKey: ["work-time-all"],
    enabled: isStaff(profile?.role),
    queryFn: async () => {
      const [t, p, c, pr] = await Promise.all([
        supabase.from("work_time_entries").select("*").order("performed_on", { ascending: false }).limit(5000),
        supabase.from("properties").select("id, name"),
        supabase.from("property_contracts").select("*"),
        isAdmin ? supabase.from("property_contract_prices").select("*") : Promise.resolve({ data: [], error: null }),
      ]);
      if (t.error) throw t.error;
      return {
        rows: (t.data ?? []) as WorkTime[],
        props: new Map(((p.data ?? []) as Array<{ id: string; name: string }>).map((x) => [x.id, x.name])),
        contracts: (c.error ? [] : (c.data ?? [])) as Contract[],
        prices: new Map(((pr.data ?? []) as ContractPrice[]).map((x) => [x.contract_id, x])),
      };
    },
  });

  const view = useMemo(() => {
    const d = q.data;
    if (!d) return null;
    const months = Array.from(new Set([monthKey(new Date().toISOString().slice(0, 10)), ...d.rows.map((r) => monthKey(r.performed_on))])).sort().reverse();
    const rows = d.rows.filter((r) => monthKey(r.performed_on) === month && (!onlyMine || r.performed_by === profile?.id));
    const byProp = new Map<string, WorkTime[]>();
    for (const r of rows) byProp.set(r.property_id, [...(byProp.get(r.property_id) ?? []), r]);
    const groups = Array.from(byProp.entries()).map(([pid, rs]) => {
      const billable = rs.filter((r) => r.billable);
      const kr = isAdmin
        ? billable.reduce((a, r) => {
            const c = r.contract_id ? d.contracts.find((x) => x.id === r.contract_id) : contractOn(d.contracts, r.performed_on);
            const rate = c ? d.prices.get(c.id)?.hourly_rate ?? 0 : 0;
            return a + (r.minutes / 60) * rate;
          }, 0)
        : null;
      return { pid, name: d.props.get(pid) ?? "Okänd förening", rows: rs, total: sumMinutes(rs), billable: sumMinutes(billable), included: sumMinutes(rs.filter((r) => !r.billable)), kr };
    }).sort((a, b) => b.total - a.total);
    return { months, rows, groups };
  }, [q.data, month, onlyMine, isAdmin, profile?.id]);

  if (!isStaff(profile?.role)) return <div style={{ padding: 24 }}><Notice>Den här sidan är bara för personal.</Notice></div>;
  if (q.error && isMissingTidTable(q.error)) return <div style={{ padding: 24, maxWidth: 720 }}><Notice>Tidrapporten är inte påslagen ännu. Kör <b>tidrapport-avtal.sql</b> i Supabase.</Notice></div>;

  const total = view ? sumMinutes(view.rows) : 0;
  const billable = view ? sumMinutes(view.rows.filter((r) => r.billable)) : 0;
  const kr = view && isAdmin ? view.groups.reduce((a, g) => a + (g.kr ?? 0), 0) : null;

  return (
    <div style={{ padding: "20px 16px", maxWidth: 900, margin: "0 auto", display: "grid", gap: 16 }}>
      <div>
        <h1 style={{ fontFamily: "Outfit, sans-serif", fontSize: 26, fontWeight: 700, color: P.ink, margin: 0 }}>{isAdmin && !onlyMine ? "Tid" : "Min tid"}</h1>
        <div style={{ color: P.muted, fontSize: 14, marginTop: 2 }}>Rapportera tiden direkt på felanmälan, besiktning eller projekt.</div>
      </div>

      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
        <select style={{ ...inp, width: 220 }} value={month} onChange={(e) => setMonth(e.target.value)}>
          {(view?.months ?? [month]).map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
        </select>
        {isAdmin && (
          <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 14, color: P.ink }}>
            <input type="checkbox" checked={onlyMine} onChange={(e) => setOnlyMine(e.target.checked)} /> Bara min egen tid
          </label>
        )}
      </div>

      <div style={{ ...card, display: "flex", gap: 28, flexWrap: "wrap" }}>
        <Big label={isAdmin && !onlyMine ? "Totalt" : "Din tid"} value={fmtMinutes(total)} sub={`${hoursDecimal(total)} tim`} />
        <Big label="Debiterbart" value={fmtMinutes(billable)} sub={`${fmtMinutes(total - billable)} ingår i avtal`} />
        {kr != null && <Big label="Att fakturera" value={fmtKr(kr)} sub="exkl. moms" green />}
      </div>

      {q.isLoading && <div style={{ color: P.muted }}>Laddar …</div>}
      {view && view.groups.length === 0 && <div style={{ ...card, color: P.muted }}>Ingen tid rapporterad i {monthLabel(month).toLowerCase()}.</div>}

      {view?.groups.map((g) => (
        <div key={g.pid} style={{ ...card, display: "grid", gap: 10 }}>
          <div style={{ display: "flex", gap: 10, justifyContent: "space-between", flexWrap: "wrap", alignItems: "baseline" }}>
            <div style={{ fontFamily: "Outfit, sans-serif", fontSize: 18, fontWeight: 600, color: P.ink }}>{g.name}</div>
            <div style={{ fontSize: 14, color: P.muted }}>
              <b style={{ color: P.ink }}>{fmtMinutes(g.total)}</b> · {fmtMinutes(g.billable)} debiterbart · {fmtMinutes(g.included)} ingår{g.kr != null && <> · <b style={{ color: P.green }}>{fmtKr(g.kr)}</b></>}
            </div>
          </div>
          {g.rows.map((r) => {
            const to = r.arende_kind === "issue" && r.issue_id ? `/issues/${r.issue_id}` : r.arende_kind === "inspection" && r.inspection_id ? `/inspections/${r.inspection_id}` : r.arende_kind === "project" && r.project_id ? `/projects/${r.project_id}` : null;
            const title = arendeTitleOf(r);
            return (
              <div key={r.id} style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-start", borderTop: `1px solid ${P.line}`, paddingTop: 8 }}>
                <div style={{ flex: 1, minWidth: 200 }}>
                  <div style={{ fontSize: 14, fontWeight: 600, color: P.ink }}>
                    {to ? <Link to={to as never} style={{ color: P.ink }}>{title}</Link> : title}
                    <span style={{ fontWeight: 400, color: P.muted }}> · {fmtMinutes(r.minutes)} · {longDate(r.performed_on)}{isAdmin && !onlyMine && r.performed_by_name ? ` · ${r.performed_by_name}` : ""}</span>
                  </div>
                  {r.invoice_comment && <div style={{ fontSize: 13.5, color: P.muted, whiteSpace: "pre-wrap" }}>{r.invoice_comment}</div>}
                </div>
                {r.invoice_id ? <Chip bg={P.soft} fg={P.ink}>🔒 Fakturerad</Chip> : r.billable ? <Chip bg={P.okBg} fg={P.ok}>Debiterbar</Chip> : <Chip>Ingår</Chip>}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

function Big({ label, value, sub, green }: { label: string; value: string; sub?: string; green?: boolean }) {
  return (
    <div>
      <div style={{ fontSize: 12, fontWeight: 600, color: P.muted, textTransform: "uppercase", letterSpacing: "0.06em" }}>{label}</div>
      <div style={{ fontFamily: "Outfit, sans-serif", fontSize: 28, fontWeight: 700, color: green ? P.green : P.ink, lineHeight: 1.15 }}>{value}</div>
      {sub && <div style={{ fontSize: 13, color: P.muted }}>{sub}</div>}
    </div>
  );
}
