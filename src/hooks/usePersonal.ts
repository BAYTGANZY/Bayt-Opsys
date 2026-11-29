import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { type Company, type Employee, isMissingTable } from "@/lib/personal";

/** Alla anställda (admin). `missing` = SQL:en är inte körd ännu — sidan visar då en notis i stället för ett fel. */
export function useEmployees() {
  const q = useQuery({
    queryKey: ["personal", "employees"],
    queryFn: async () => {
      const { data, error } = await supabase.from("employees").select("*").order("full_name");
      if (error) throw error;
      return (data ?? []) as Employee[];
    },
  });
  return { employees: q.data ?? [], loading: q.isLoading, missing: !!q.error && isMissingTable(q.error), error: q.error && !isMissingTable(q.error) ? (q.error as Error).message : null };
}

/** Företagsuppgifterna till utskrifterna. Ett läsfel sväljs — då skrivs utskriften utan brevhuvud, den stoppas inte. */
export function useCompany() {
  return useQuery({
    queryKey: ["personal", "company"],
    queryFn: async () => {
      const { data, error } = await supabase.from("staff_company").select("*").eq("id", 1).maybeSingle();
      if (error) return null;
      return (data ?? null) as Company | null;
    },
  });
}

export function usePropertyNames() {
  return useQuery({
    queryKey: ["personal", "property-names"],
    queryFn: async () => {
      const { data } = await supabase.from("properties").select("id, name").order("name");
      return (data ?? []).map((p) => ({ id: String(p.id), name: String(p.name) }));
    },
  });
}
