import { queryOptions, useQuery } from "@tanstack/react-query"
import { supabase } from "@/lib/supabase"
import { useAuth } from "@/lib/auth/useAuth"

/** RLS-scoped entities the signed-in identity can see (id + name). */
export const entitiesQuery = (uid: string) => queryOptions({
  queryKey: ["entities", uid],
  queryFn: async (): Promise<{ id: string; name: string }[]> => {
    const { data, error } = await supabase
      .from("entities")
      .select("id,name")
      .order("name")
    if (error) throw error
    return (data ?? []) as { id: string; name: string }[]
  },
})

export function useEntities() {
  const { user } = useAuth()
  return useQuery({ ...entitiesQuery(user?.id ?? "anon"), enabled: Boolean(user) })
}
