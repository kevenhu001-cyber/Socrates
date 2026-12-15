#!/usr/bin/env bash
set -euo pipefail

# Classify changed repository paths into the expensive CI lanes they can
# actually affect. Output is compatible with $GITHUB_OUTPUT.
#
# Safety rule: an unknown path enables every lane. A new source tree can
# therefore waste CI minutes, but it can never silently bypass the gate.

site=false
frontend=false
frontendnext=false
server=false
shared=false
unknown=false

set_all() {
  site=true
  frontend=true
  frontendnext=true
  server=true
  shared=true
}

if [[ "${1:-}" == "--all" ]]; then
  set_all
else
  while IFS= read -r path; do
    [[ -n "$path" ]] || continue

    case "$path" in
      # Documentation / repository metadata. docs/api/openapi.yaml is still
      # guarded by the always-on Repo sanity job. Tree-root agent docs are
      # documentation too — they cannot break a build. Deeper .md files
      # (attribution, upstream notes, public/ assets) stay in their lane.
      docs/*|README.md|README.zh.md|AGENTS.md|CLAUDE.md|.gitignore|.hintrc|\
      .github/PULL_REQUEST_TEMPLATE.md|.github/CODEOWNERS|LICENSE|\
      frontend/AGENTS.md|frontend/README.md|frontend/design-qa.md|\
      frontend-next/AGENTS.md|frontend-next/README.md|frontend-next/design-qa.md|\
      frontend-next/design/*.md)
        ;;

      # The classifier and the main workflow are protected by the always-on
      # classifier regression test and YAML parsing; changing them should not
      # wake every heavyweight product lane.
      .github/workflows/ci.yml|scripts/ci-classify.sh|scripts/test-ci-classify.sh)
        ;;

      # Other workflow-only changes are owned by their own workflow or are
      # manually dispatched. Main product CI does not need to rebuild code.
      .github/workflows/*)
        ;;

      # Marketing / documentation site.
      site/*|test/site-*.test.mjs|scripts/sync-site-chrome.mjs)
        site=true
        ;;

      # Root Node tooling is consumed by Repo sanity and Site.
      package.json|package-lock.json)
        site=true
        ;;

      # Frontend dependency changes wake the SPA build and smoke tests.
      frontend/package.json|frontend/package-lock.json)
        frontend=true
        ;;

      frontend/*)
        frontend=true
        ;;

      # The React Router SPA is the production default (deploy.sh
      # SPA_SOURCE); it has its own lane and must never fall into unknown.
      frontend-next/*)
        frontendnext=true
        ;;

      # The server consumes the generated catalog; the SPA owns the generator
      # and checks that it stays in sync with the actual OpenUI library.
      server/src/services/openUiPrompt.generated.ts)
        frontend=true
        frontendnext=true
        server=true
        ;;

      server/*|prompts/*)
        server=true
        ;;

      # packages/ is shared source. The dependency graph is intentionally
      # source-linked rather than published, so classify by the actual
      # consumers instead of waking every product lane for every package.
      # UI and theme are frontend-only; contracts and core are consumed by
      # both product lanes. Unknown packages stay conservative below.
      packages/ui/*|packages/theme/*)
        frontend=true
        frontendnext=true
        shared=true
        ;;
      packages/contracts/*|packages/core/*)
        frontend=true
        frontendnext=true
        server=true
        shared=true
        ;;
      packages/*)
        frontend=true
        frontendnext=true
        server=true
        shared=true
        ;;

      # Shared root guards with known ownership.
      scripts/check-bundle-size.mjs|scripts/check-explicit-any.mjs|\
      scripts/gen-csp-hashes.mjs|scripts/check-doc-paths.mjs|\
      scripts/check-forwarding-shims.mjs)
        frontend=true
        ;;

      scripts/check-packages-dom.mjs)
        frontend=true
        frontendnext=true
        ;;

      scripts/check-drizzle-drift.mjs)
        server=true
        ;;

      scripts/coverage-ratchet.mjs)
        frontend=true
        server=true
        ;;

      # These are executed by the always-on Repo sanity lane.
      scripts/check-openapi-drift.mjs|scripts/generate-site-openapi.mjs|\
      scripts/test-verify-sbom.mjs|scripts/test-deploy-flow.sh|test/site-openapi.test.mjs)
        ;;

      *)
        echo "unclassified CI path: $path — enabling the full gate" >&2
        unknown=true
        ;;
    esac
  done

  if [[ "$unknown" == true ]]; then
    set_all
  fi
fi

printf 'site=%s\n' "$site"
printf 'frontend=%s\n' "$frontend"
printf 'frontendnext=%s\n' "$frontendnext"
printf 'server=%s\n' "$server"
printf 'shared=%s\n' "$shared"
