#!/usr/bin/env bash
# Migration-safety scanner. Fails CI if a policy ships a "fake RLS"
# USING (true) / WITH CHECK (true) escape hatch. Comments (-- …) are ignored, so
# the migrations that merely MENTION the rule in prose still pass.
set -euo pipefail

dir="supabase/migrations"
status=0

# Strip line comments, then look for an unrestricted policy predicate.
hits=$(grep -rniE '(using|with check)[[:space:]]*\([[:space:]]*true[[:space:]]*\)' "$dir" \
  | grep -vE '^[^:]+:[0-9]+:[[:space:]]*--' || true)

if [ -n "$hits" ]; then
  echo "✗ migration-safety: unrestricted RLS predicate found (using/with check (true)):"
  echo "$hits"
  status=1
else
  echo "✓ migration-safety: no fake-RLS predicates"
fi

# Two old migrations opened anonymous INSERT with check (true) on the visitor
# forms (leads = contact email, tour_feedback = 👍/👎 + note). Migration
# 20261207000004_abuse_limits drops both policies (visitors now go through
# rate-limited functions); the old files stay as history. Allowlist exactly
# those files; any other hit still fails.
ALLOW='leads.sql|tour_feedback.sql'
if [ "$status" -eq 1 ] && [ -z "$(echo "$hits" | grep -vE "$ALLOW" || true)" ]; then
  echo "  (only the two historic visitor-form policies, dropped by 20261207000004 — OK)"
  status=0
fi

# pg_safeupdate: an UPDATE/DELETE without WHERE fails when called from the app.
node scripts/check-safeupdate.mjs || status=1

exit $status
