/** Shortest password the sign-up, reset and account forms accept (Supabase Auth is set to the same). */
export const PASSWORD_MIN = 10

/**
 * Where to go after signing in. Only a path on this site is accepted: one
 * leading "/" and no second slash, backslash or "@" right after it, so
 * "//evil.example", "/\evil.example" and "@evil.example/x" (which becomes
 * "https://site@evil.example/x" once the origin is put in front) fall back to
 * the dashboard.
 */
export function safeRedirect(value: unknown, fallback = "/dashboard"): string {
  if (typeof value !== "string") return fallback
  if (!/^\/(?![/\\@])/.test(value)) return fallback
  if (/\s/.test(value) || [...value].some((c) => c.charCodeAt(0) < 32)) return fallback
  return value
}
