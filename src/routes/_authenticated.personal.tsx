import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useAuth } from "@/lib/auth";
import { useCompany, useEmployees } from "@/hooks/usePersonal";
import { PersonalOversikt } from "@/components/personal/PersonalOversikt";
import { PersonalSchema } from "@/components/personal/PersonalSchema";
import { PersonalTider } from "@/components/personal/PersonalTider";
import { PersonalAnstallda } from "@/components/personal/PersonalAnstallda";
import { PersonalRapporter } from "@/components/personal/PersonalRapporter";
import { Notice, P } from "@/components/personal/ui";

/**
 * /personal — personalregister, schema, tider, rapporter. Bara admin: personnummer och lön ligger här, och RLS i
 * personal-tid.sql ger ingen annan roll läsrätt. De anställda stämplar på /stampla. Se CLAUDE.md, "Personal & tid".
 */
export const Route = createFileRoute("/_authenticated/personal")({
  head: () => ({ meta: [{ title: "Personal & tid — BAYT" }] }),
  component: PersonalPage,
});

type Tab = "oversikt" | "schema" | "tider" | "anstallda" | "rapporter";
const TABS: Array<[Tab, string]> = [["oversikt", "Översikt"], ["schema", "Schema"], ["tider", "Tider"], ["anstallda", "Anställda"], ["rapporter", "Rapporter"]];

function PersonalPage() {
  const { profile } = useAuth();
  const [tab, setTab] = useState<Tab>("oversikt");
  const { employees, loading, missing, error } = useEmployees();
  const company = useCompany().data ?? null;

  if (profile && profile.role !== "admin") return <div style={{ padding: 24 }}><Notice tone="red">Den här sidan är bara för admin.</Notice></div>;

  return (
    <div style={{ padding: "22px 20px 60px", maxWidth: 1180, margin: "0 auto", minWidth: 0 }}>
      <h1 style={{ fontFamily: "Outfit, sans-serif", fontSize: 28, fontWeight: 700, color: P.ink, margin: "0 0 4px" }}>Personal & tid</h1>
      <p style={{ margin: "0 0 18px", color: P.muted, fontSize: 14.5 }}>Anställda, schema och in-/utstämpling. De anställda stämplar på <strong>/stampla</strong> i mobilen.</p>

      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 18 }}>
        {TABS.map(([k, l]) => (
          <button key={k} type="button" onClick={() => setTab(k)} style={{ height: 38, padding: "0 16px", borderRadius: 999, border: `1px solid ${tab === k ? P.ink : P.line}`, background: tab === k ? P.ink : "#fff", color: tab === k ? "#fff" : P.ink, fontWeight: 600, fontSize: 14, cursor: "pointer", fontFamily: "inherit" }}>{l}</button>
        ))}
      </div>

      {missing ? (
        <Notice>Personal & tid är inte aktiverat ännu. Kör <code>supabase-functions/personal-tid.sql</code> i Supabase SQL Editor och ladda om sidan.</Notice>
      ) : error ? (
        <Notice tone="red">Kunde inte läsa personalregistret: {error}</Notice>
      ) : loading ? (
        <p style={{ color: P.muted }}>Laddar …</p>
      ) : (
        <>
          {tab === "oversikt" && <PersonalOversikt employees={employees} />}
          {tab === "schema" && <PersonalSchema employees={employees} />}
          {tab === "tider" && <PersonalTider employees={employees} />}
          {tab === "anstallda" && <PersonalAnstallda employees={employees} company={company} />}
          {tab === "rapporter" && <PersonalRapporter employees={employees} company={company} />}
        </>
      )}
    </div>
  );
}
