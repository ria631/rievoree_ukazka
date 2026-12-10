import { createClient } from "@supabase/supabase-js"
import type { Database, Json } from "./database.types"
import { createInstrumentedFetch } from "./xray/instrumentedFetch"

/**
 * The ONLY way the app talks to Supabase. Every request flows through the
 * instrumented fetch, so the X-ray panel sees all traffic from day one.
 * Import this client — never call createClient elsewhere. The one exception is
 * the X-ray RLS tab's short-lived probe client, which asks as another demo
 * identity without touching this session (and also uses the instrumented fetch).
 * Typed from the schema: src/lib/database.types.ts is generated from the local
 * database (npm run db:types) and CI fails when it drifts from the migrations.
 */
export const supabase = createClient<Database>(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_ANON_KEY,
  {
    global: { fetch: createInstrumentedFetch() },
  },
)

/** Plain data sent as a json/jsonb argument (the database reads it as JSON). */
export const asJson = (value: unknown) => value as Json

/** A json/jsonb result, read as the shape its SQL function returns. */
export const fromJson = <T>(value: Json | null | undefined) => value as unknown as T
