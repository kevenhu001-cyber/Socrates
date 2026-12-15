#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CLASSIFIER="$ROOT/scripts/ci-classify.sh"

assert_case() {
  local name="$1"
  local paths="$2"
  local expected="$3"
  local actual
  actual="$(printf '%s\n' "$paths" | bash "$CLASSIFIER")"
  if [[ "$actual" != "$expected" ]]; then
    echo "::error title=CI classifier regression::$name" >&2
    echo "paths:" >&2
    printf '  %s\n' "$paths" >&2
    echo "expected:" >&2
    printf '%s\n' "$expected" >&2
    echo "actual:" >&2
    printf '%s\n' "$actual" >&2
    exit 1
  fi
}

none=$'site=false\nfrontend=false\nfrontendnext=false\nserver=false\nshared=false'
server_only=$'site=false\nfrontend=false\nfrontendnext=false\nserver=true\nshared=false'
frontend_only=$'site=false\nfrontend=true\nfrontendnext=false\nserver=false\nshared=false'
frontendnext_only=$'site=false\nfrontend=false\nfrontendnext=true\nserver=false\nshared=false'
site_only=$'site=true\nfrontend=false\nfrontendnext=false\nserver=false\nshared=false'
frontend_shared=$'site=false\nfrontend=true\nfrontendnext=true\nserver=false\nshared=true'
shared_source=$'site=false\nfrontend=true\nfrontendnext=true\nserver=true\nshared=true'
frontend_server=$'site=false\nfrontend=true\nfrontendnext=false\nserver=true\nshared=false'
frontend_next_server=$'site=false\nfrontend=true\nfrontendnext=true\nserver=true\nshared=false'
all=$'site=true\nfrontend=true\nfrontendnext=true\nserver=true\nshared=true'

assert_case "docs only stays cheap" "README.md" "$none"
assert_case "OpenAPI docs stay in Repo sanity" "docs/api/openapi.yaml" "$none"
assert_case "tree agent docs stay cheap" $'frontend/AGENTS.md\nfrontend-next/AGENTS.md\nfrontend-next/design/COMPONENTS.md' "$none"
assert_case "shipped markdown stays in its lane" "frontend/public/provider-marks/ATTRIBUTION.md" "$frontend_only"
assert_case "server source only wakes Server" "server/src/index.runtime.ts" "$server_only"
assert_case "prompt changes wake Server" "prompts/teacher-mode.md" "$server_only"
assert_case "SPA source only wakes Frontend" "frontend/src/main.tsx" "$frontend_only"
assert_case "frontend-next source only wakes Frontend Next" "frontend-next/app/routes.ts" "$frontendnext_only"
assert_case "frontend-next lockfile wakes Frontend Next" "frontend-next/package-lock.json" "$frontendnext_only"
assert_case "frontend lockfile wakes SPA" "frontend/package-lock.json" "$frontend_only"
assert_case "generated OpenUI catalog wakes SPA and Server" "server/src/services/openUiPrompt.generated.ts" "$frontend_next_server"
assert_case "site source only wakes Site" "site/index.html" "$site_only"
assert_case "shared package source expands to every consumer" "packages/core/src/toolRun.ts" "$shared_source"
assert_case "contracts are consumed by both product lanes" "packages/contracts/src/index.ts" "$shared_source"
assert_case "UI package only wakes Frontend and shared tests" "packages/ui/src/settings/index.tsx" "$frontend_shared"
assert_case "theme package only wakes Frontend and shared tests" "packages/theme/src/ui.ts" "$frontend_shared"
assert_case "coverage guard wakes both covered products" "scripts/coverage-ratchet.mjs" "$frontend_server"
assert_case "main workflow change is self-tested without full rebuild" ".github/workflows/ci.yml" "$none"
assert_case "multiple independent paths compose scopes" $'server/src/index.ts\nfrontend/src/main.tsx' "$frontend_server"
assert_case "both SPAs compose independently" $'frontend/src/main.tsx\nfrontend-next/app/routes.ts' $'site=false\nfrontend=true\nfrontendnext=true\nserver=false\nshared=false'
assert_case "unknown path fails safe to full gate" "new-runtime/entry.ts" "$all"

forced="$(bash "$CLASSIFIER" --all)"
if [[ "$forced" != "$all" ]]; then
  echo "::error::--all must enable every lane" >&2
  exit 1
fi

echo "CI path classifier: all regression cases passed"
