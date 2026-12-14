#!/usr/bin/env bash
# Writes to the job summary the tests that failed in a Detox attempt and passed in a later one.
# Usage: e2e-retry-summary.sh <detox output file>
log=$1
summary=${GITHUB_STEP_SUMMARY:-/dev/stdout}
if [ ! -f "$log" ]; then
  echo "No Detox output in $log" >&2
  exit 0
fi

# Jest prints "PASS|FAIL <spec>" and then one "✓|✕ <test> (<time>)" line per test
flaky=$(sed $'s/\x1b\\[[0-9;]*m//g' "$log" | awk '
  $1 == "PASS" || $1 == "FAIL" { spec = $2; next }
  $1 == "✕" || $1 == "✓" {
    name = $0
    sub(/^[ \t]*(✕|✓) /, "", name)
    sub(/ \([0-9.]+ m?s\)$/, "", name)
    key = spec " › " name
    if ($1 == "✕") failed[key] = 1
    else if (key in failed && !(key in flaky)) { flaky[key] = 1; print "- " key }
  }
')

{
  echo "### Tests that passed after a retry"
  if [ -n "$flaky" ]; then
    echo "$flaky"
  else
    echo "None"
  fi
} >> "$summary"
