#!/usr/bin/env bash
# Read-only checks against the hosted site and its Supabase project, to run
# after every deploy. Sends no data and writes nothing.
#
#   SITE=https://rievoree-ukazka.vercel.app \
#   SUPABASE_URL=https://<project-ref>.supabase.co \
#   SUPABASE_ANON_KEY=<public anon key> \
#   bash scripts/prod-smoke.sh
set -uo pipefail

SITE="${SITE:-https://rievoree-ukazka.vercel.app}"
: "${SUPABASE_URL:?set SUPABASE_URL}"
: "${SUPABASE_ANON_KEY:?set SUPABASE_ANON_KEY}"
FN="$SUPABASE_URL/functions/v1"
fail=0

check() { # name expected actual
  if [ "$2" = "$3" ]; then echo "✓ $1"; else echo "✗ $1: expected $2, got $3"; fail=1; fi
}
code() { curl -s -o /dev/null -w '%{http_code}' --max-time 20 "$@"; }
header() { curl -sI --max-time 20 "$1" | tr -d '\r' | grep -i "^$2:" | head -1 | cut -d' ' -f2-; }

# Edge functions refuse callers without a user session.
check "notify-review without a token → 401" 401 \
  "$(code -X POST -H 'content-type: application/json' -d '{}' "$FN/notify-review")"
check "notify-review with only the anon key → 401" 401 \
  "$(code -X POST -H 'content-type: application/json' -H "apikey: $SUPABASE_ANON_KEY" \
       -H "Authorization: Bearer $SUPABASE_ANON_KEY" -d '{}' "$FN/notify-review")"
check "ingest-submit with only the anon key → 401" 401 \
  "$(code -X POST -H 'content-type: application/json' -H "apikey: $SUPABASE_ANON_KEY" \
       -H "Authorization: Bearer $SUPABASE_ANON_KEY" -d '{"action":"create"}' "$FN/ingest-submit")"

# The demo function answers browsers only from the site (a preflight, no data).
cors() {
  curl -s -o /dev/null -D - --max-time 20 -X OPTIONS -H "Origin: $1" "$FN/demo-session" \
    | tr -d '\r' | grep -i '^access-control-allow-origin:' | head -1 | cut -d' ' -f2-
}
check "demo-session allows the site" "$SITE" "$(cors "$SITE")"
check "demo-session gives another origin nothing" "" "$(cors https://example.org)"

# Retired Google Drive functions are gone.
for f in connector-oauth connector-callback connector-sync; do
  check "$f is not deployed → 404" 404 "$(code "$FN/$f")"
done

# Anonymous visitors read no table.
check "anon reads no leads" "[]" \
  "$(curl -s --max-time 20 -H "apikey: $SUPABASE_ANON_KEY" "$SUPABASE_URL/rest/v1/leads?select=id&limit=1" \
       | sed 's/{"code".*/[]/')"

# Static hosting: missing chunks 404 (not index.html), assets cached.
check "missing asset → 404" 404 "$(code "$SITE/assets/does-not-exist.js")"
asset=$(curl -s --max-time 20 "$SITE/" | grep -oE '/assets/[^"]+\.js' | head -1)
check "real asset → 200" 200 "$(code "$SITE$asset")"
case "$(header "$SITE$asset" cache-control)" in
  *immutable*) echo "✓ assets are cached as immutable" ;;
  *) echo "✗ assets are not cached as immutable"; fail=1 ;;
esac
case "$(header "$SITE/img/demo-peek.webp" cache-control)" in
  *max-age=604800*) echo "✓ images are cached for a week" ;;
  *) echo "✗ images are not cached for a week"; fail=1 ;;
esac
check "security headers: CSP present" yes \
  "$([ -n "$(header "$SITE/" content-security-policy)" ] && echo yes || echo no)"

exit $fail
