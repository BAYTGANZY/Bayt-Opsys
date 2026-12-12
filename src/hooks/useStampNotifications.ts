import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/lib/auth";
import { fmtDur, hm, minutesBetween, workedMinutes, type TimeEntry } from "@/lib/personal";

export type StampEvent = { id: string; kind: "in" | "ut"; name: string; at: string; detail: string };

/**
 * In- och utstämplingar för admin: en toast när någon stämplar, och en lista i klockan över de senaste 12 timmarna.
 * Bara admin (personalregistret är admin-only). Pollar var 30:e sekund och vid fönsterfokus — ingen ny
 * Realtime-publikation behövs. Första laddningen lär bara in vad som redan hänt, så en inloggning ger inga toasts.
 * Saknas tabellerna blir listan tom.
 */
export function useStampNotifications(): StampEvent[] {
  const { user, profile } = useAuth();
  const enabled = !!user?.id && profile?.role === "admin";
  const known = useRef<Map<string, string> | null>(null);

  const q = useQuery({
    queryKey: ["stamp-notifications", user?.id],
    enabled,
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
    queryFn: async () => {
      const since = new Date(Date.now() - 12 * 3_600_000).toISOString();
      const [e, emp] = await Promise.all([
        supabase.from("time_entries").select("*").or(`clock_in.gte.${since},clock_out.gte.${since}`).order("clock_in", { ascending: false }).limit(60),
        supabase.from("employees").select("id, full_name"),
      ]);
      if (e.error) return { entries: [] as TimeEntry[], names: {} as Record<string, string> };
      return {
        entries: (e.data ?? []) as TimeEntry[],
        names: Object.fromEntries(((emp.data ?? []) as Array<{ id: string; full_name: string }>).map((x) => [x.id, x.full_name])),
      };
    },
  });

  const events: StampEvent[] = [];
  for (const t of q.data?.entries ?? []) {
    const name = q.data?.names[t.employee_id] ?? "En anställd";
    if (t.clock_out) {
      events.push({ id: `${t.id}-ut`, kind: "ut", name, at: t.clock_out, detail: `${hm(t.clock_out)} · ${fmtDur(workedMinutes(t))} arbetat` });
    }
    events.push({ id: `${t.id}-in`, kind: "in", name, at: t.clock_in, detail: `${hm(t.clock_in)}${t.clock_out ? ` · pass ${hm(t.clock_in)}–${hm(t.clock_out)} (${fmtDur(minutesBetween(t.clock_in, t.clock_out))})` : ""}` });
  }
  events.sort((a, b) => b.at.localeCompare(a.at));
  const recent = events.filter((x) => Date.now() - new Date(x.at).getTime() < 12 * 3_600_000);

  useEffect(() => {
    if (!q.data) return;
    if (known.current === null) {
      known.current = new Map(recent.map((x) => [x.id, x.kind]));
      return;
    }
    for (const x of recent) {
      if (known.current.has(x.id)) continue;
      known.current.set(x.id, x.kind);
      toast.success(`${x.name} stämplade ${x.kind === "in" ? "in" : "ut"}`, { description: x.detail });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q.data]);

  return recent;
}
