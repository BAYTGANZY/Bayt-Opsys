/**
 * Avsändaren på de publika formulären är FÖRENINGEN, inte BAYT. En boende som anmäler ett fel i Brf RTB ska se RTB:s logga
 * (eller, saknas den, föreningens namn) — ärendet hamnar ändå i BAYT-portalen precis som förut. Loggan kommer ur
 * property_letterhead via vyn public_properties.logo_data (supabase-functions/forening-logga-publik.sql, körs för hand).
 * Saknas kolumnen läses bara id + namn, och namnet visas i stället för loggan. Ingen BAYT-logga används på de här sidorna.
 *
 * Hur det används: sidan anropar useSetBrand({ id }) eller useSetBrand({ name }) när den vet vilken förening det gäller,
 * och <PublicBrand /> (ligger i varje sidas Shell) ritar den. Innan föreningen är känd ritas ingenting.
 */
import { useEffect, useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";

type Sel = { id: string | null; name: string | null };
let sel: Sel = { id: null, name: null };
const subs = new Set<() => void>();
const get = () => sel;
const subscribe = (fn: () => void) => { subs.add(fn); return () => { subs.delete(fn); }; };
function setSel(next: Sel) {
  if (next.id === sel.id && next.name === sel.name) return;
  sel = next;
  subs.forEach((f) => f());
}

/** Berättar för <PublicBrand /> vilken förening sidan gäller (id eller namn; id vinner). */
export function useSetBrand(p: { id?: string | null; name?: string | null }) {
  const id = p.id || null, name = p.name || null;
  useEffect(() => { setSel({ id, name }); }, [id, name]);
}

type Row = { id: string; name: string; logo_data?: string | null };

export function PublicBrand({ height = 56, hideOrgNr = false }: { height?: number; hideOrgNr?: boolean }) {
  const s = useSyncExternalStore(get, get, get);
  const { data: rows = [] } = useQuery({
    queryKey: ["public-brand-list"],
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<Row[]> => {
      const a = await supabase.from("public_properties").select("id, name, logo_data");
      if (!a.error) return (a.data ?? []) as Row[];
      const b = await supabase.from("public_properties").select("id, name"); // kolumnen saknas → bara namn
      if (b.error) throw b.error;
      return (b.data ?? []) as Row[];
    },
  });
  const row = (s.id && rows.find((r) => r.id === s.id)) || (s.name && rows.find((r) => r.name === s.name)) || null;
  const rawName = row?.name ?? s.name;
  const name = rawName && hideOrgNr ? rawName.replace(/\s*\b\d{6}-\d{4}\b\s*/g, " ").replace(/\s{2,}/g, " ").trim() : rawName;
  if (!name) return <div aria-hidden style={{ height: 8 }} />;
  const logo = row?.logo_data && row.logo_data.startsWith("data:image/") ? row.logo_data : null;
  if (logo) {
    return (
      <div style={{ background: "#fff", borderRadius: 12, padding: "8px 14px", display: "inline-flex", boxShadow: "0 1px 4px rgba(0,0,0,0.12)" }}>
        <img src={logo} alt={name} style={{ height, maxWidth: "min(260px, 70vw)", width: "auto", objectFit: "contain", display: "block" }} />
      </div>
    );
  }
  return <div style={{ fontFamily: "Outfit, sans-serif", fontSize: "clamp(20px, 5vw, 26px)", fontWeight: 600, color: "#fff", textAlign: "center", letterSpacing: "0.01em" }}>{name}</div>;
}
