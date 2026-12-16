#!/usr/bin/env bash
# Fork-only: the fixed steps of .github/workflows/fork-upstream-sync.yml, kept
# out of the agent's reach. The workflow runs this file from the fork commit it
# started on (`bash <(git show $FORK_SHA:<this file>) <command>`), so nothing
# the merge or the agent writes into the checkout changes what it checks.
#
# Env: FORK_SHA (fork before the merge), TARGET (upstream commit to merge),
# SYNC_DIR (reports and outputs), optionally PREV (head of an earlier sync
# attempt that stayed red, to continue from). Run from the repository root.
#
#   merge     merge TARGET into the checked-out FORK_SHA, rerere on; lists the
#             files left unmerged in $SYNC_DIR/conflicts.txt, exits 1 if any.
#             With PREV it merges FORK_SHA and TARGET into PREV instead, so the
#             earlier attempt's resolutions and fixes carry over; writes
#             $SYNC_DIR/continued when it did
#   fold      with PREV: once the merge is committed, rewrites the history to
#             FORK_SHA + one merge commit of TARGET holding the same tree
#   checks    install, typecheck, and the tests related to the files both
#             sides changed or the agent touched; report in checks.md
#   guards    hard rules the result must meet; report in guards.md
#   audit     lines the fork added that the result lost; audit.md, the lines
#             themselves in audit-lines.txt. Fails above
#             AUDIT_MAX_LOST (default 50): a careful merge loses a few to
#             upstream rewrites, taking upstream's side of a conflict hundreds
#   verify    fold, then checks, guards and audit in one go
#   workflows every .github file the sync changed equals upstream's version
set -uo pipefail

: "${FORK_SHA:?}" "${TARGET:?}" "${SYNC_DIR:?}"
mkdir -p "$SYNC_DIR"
BASE=$(git merge-base "$FORK_SHA" "$TARGET")
MSG="chore: merge upstream/main ($(git rev-parse --short "$TARGET"))"

# The sync's merge commit: first commit on HEAD's first-parent chain after FORK_SHA.
merge_commit() { git rev-list --first-parent --reverse "$FORK_SHA..HEAD" | head -1; }

changed() { git diff --name-only --no-renames "$@"; }

cmd_merge() {
  git config rerere.enabled true
  git config rerere.autoUpdate true
  rm -f "$SYNC_DIR/continued"
  if [ -n "${PREV:-}" ]; then
    # fork's own new commits rarely conflict with the earlier attempt; if they
    # do, start fresh from fork rather than hand the agent two merges at once.
    git checkout -q --detach "$PREV"
    if git merge --no-edit -m "chore: merge fork into the previous upstream sync" "$FORK_SHA" >/dev/null 2>&1; then
      echo "$PREV" > "$SYNC_DIR/continued"
      echo "Continuing the earlier sync attempt $PREV."
    else
      git merge --abort
      git checkout -q "$FORK_SHA"
      echo "fork's new commits conflict with the earlier sync attempt; starting fresh from fork."
    fi
  fi
  git merge --no-ff --no-edit -m "$MSG" "$TARGET" >/dev/null 2>&1
  # rerere may have resolved every conflict; `ls-files -u` is the truth, not the exit code.
  git ls-files -u | cut -f2 | sort -u > "$SYNC_DIR/conflicts.txt"
  if [ -s "$SYNC_DIR/conflicts.txt" ]; then
    echo "Unmerged files: $(wc -l < "$SYNC_DIR/conflicts.txt")"
    return 1
  fi
  git rev-parse -q --verify MERGE_HEAD >/dev/null && git commit --no-edit >/dev/null
  echo "Merged without conflicts."
}

cmd_fold() {
  [ -s "$SYNC_DIR/continued" ] || return 0
  git rev-parse -q --verify MERGE_HEAD >/dev/null && return 0
  [ -n "$(git ls-files -u)" ] && return 0
  local m
  m=$(merge_commit)
  if [ -n "$m" ] && [ "$(git rev-parse "$m^1")" = "$FORK_SHA" ] &&
    [ "$(git rev-parse "$m^2" 2>/dev/null)" = "$(git rev-parse "$TARGET")" ]; then
    return 0
  fi
  # Only content that really came through merges of both sides gets folded.
  git merge-base --is-ancestor "$FORK_SHA" HEAD && git merge-base --is-ancestor "$TARGET" HEAD || return 0
  git reset -q --soft "$(git commit-tree "HEAD^{tree}" -p "$FORK_SHA" -p "$TARGET" -m "$MSG")"
  echo "Folded the continued sync into one merge commit of fork and upstream."
}

# Files where both sides meet, files the result takes from neither side, and
# whatever came after the merge commit.
touched_files() {
  local m
  m=$(merge_commit)
  {
    comm -12 <(changed "$BASE" "$FORK_SHA" | sort) <(changed "$BASE" "$TARGET" | sort)
    comm -12 <(changed "$FORK_SHA" HEAD | sort) <(changed "$TARGET" HEAD | sort)
    [ -n "$m" ] && changed "$m" HEAD
  } | sort -u | while read -r f; do
    [ -n "$(git ls-tree HEAD -- "$f")" ] && printf '%s\n' "$f"
  done
}

cmd_checks() {
  local report="$SYNC_DIR/checks.md" failed=0 log="$SYNC_DIR/checks.log"
  : > "$log"
  echo "## Checks" > "$report"
  step() {
    local name=$1; shift
    echo "::group::$name"
    if "$@" 2>&1 | tee -a "$log"; then
      echo "- ✅ $name" >> "$report"
    else
      echo "- ❌ $name" >> "$report"
      failed=1
    fi
    echo "::endgroup::"
  }
  step "vp install" vp install --no-frozen-lockfile
  # Nothing after a failed install means anything (it once fell back to fork's
  # lockfile after a hand-merged patches/ file), so it is the one thing to fix.
  if [ "$failed" = 1 ]; then
    {
      echo
      echo "**vp install failed; fix that first (see the ERR_PNPM lines in checks.log). Nothing else was checked.**"
    } >> "$report"
    return 1
  fi
  step "pnpm-lock.yaml committed" git diff --quiet HEAD -- pnpm-lock.yaml
  step "electron runtime" vp run --filter @t3tools/desktop ensure:electron
  # Packages have no typecheck script of their own: upstream type checks the whole
  # repo through the linter. Its lint rules do not gate the fork, so types only.
  step "typecheck" npx effect-tsgo vp lint --type-check-only

  # vitest runs per package with the package's own `test` script flags.
  local files pkg rel extra
  files=$(touched_files | grep -E '\.(ts|tsx|mts|cts)$' || true)
  for pkg in $(printf '%s\n' "$files" | grep -oE '^(apps|packages)/[^/]+' | sort -u); do
    extra=$(node -p "(require('./$pkg/package.json').scripts?.test || '')" 2>/dev/null)
    case "$extra" in "vp test run"*) extra=${extra#vp test run} ;; *) continue ;; esac
    extra=${extra//--passWithNoTests/}
    rel=$(printf '%s\n' "$files" | grep "^$pkg/" | sed "s|^$pkg/||")
    # One retry, so a flaky test does not leave the sync for the maintainer.
    # shellcheck disable=SC2086
    step "tests related to $(echo "$rel" | wc -l | tr -d ' ') changed files in $pkg" \
      bash -c 'cd "$1" && shift && vp test related --run --passWithNoTests --retry 1 "$@"' _ "$pkg" $extra $rel
  done
  # It reads the sources from disk, so `vp test related` never selects it. A
  # merge that made ChatView skip the React Compiler crashed every thread (#301).
  step "React Compiler coverage in apps/web" \
    bash -c 'cd apps/web && vp test run src/reactCompilerCoverage.test.ts'
  return $failed
}

cmd_guards() {
  local report="$SYNC_DIR/guards.md" failed=0 m
  echo "## Guards" > "$report"
  fail() { echo "- ❌ $*" >> "$report"; failed=1; }
  ok() { echo "- ✅ $*" >> "$report"; }

  m=$(merge_commit)
  if [ -n "$m" ] && [ "$(git rev-parse "$m^1" 2>/dev/null)" = "$FORK_SHA" ] &&
    [ "$(git rev-parse "$m^2" 2>/dev/null)" = "$(git rev-parse "$TARGET")" ]; then
    ok "merge commit of fork and upstream, no rebase"
  else
    fail "HEAD is not fork + a merge commit of upstream (+ fixes)"
  fi
  [ -n "$m" ] && [ -n "$(git rev-list --merges "$m..HEAD")" ] && fail "extra merge commits after the sync merge"

  if [ -n "$(git ls-files -u)" ] || git rev-parse -q --verify MERGE_HEAD >/dev/null; then
    fail "the merge is not committed or has unmerged files"
  fi

  local markers
  markers=$(changed "$FORK_SHA" HEAD | while read -r f; do
    git grep -a -l -E '^(<<<<<<<|>>>>>>>)( |$)' HEAD -- "$f" 2>/dev/null
  done | sed 's/^HEAD://')
  if [ -n "$markers" ]; then fail "conflict markers in: $(echo $markers)"; else ok "no conflict markers"; fi

  # A file the fork has may only disappear when upstream removed it.
  local dropped
  dropped=$(comm -23 <(git ls-tree -r --name-only "$FORK_SHA" | sort) <(git ls-tree -r --name-only HEAD | sort) |
    while read -r f; do
      if [ -n "$(git ls-tree "$TARGET" -- "$f")" ] || [ -z "$(git ls-tree "$BASE" -- "$f")" ]; then echo "$f"; fi
    done)
  if [ -n "$dropped" ]; then fail "fork files deleted: $(echo $dropped)"; else ok "no fork files deleted"; fi

  # Fork strings live in apps/{web,mobile}/src/i18n/fork, so upstream's catalogs stay its own.
  local catalogs
  catalogs=$(changed "$TARGET" HEAD -- apps/web/src/i18n/translations apps/mobile/src/i18n/translations)
  if [ -n "$catalogs" ]; then
    fail "catalogs differ from upstream's (take upstream's, then \`vp run i18n:generate:fork\`): $(echo $catalogs)"
  else
    ok "translation catalogs are upstream's"
  fi

  skips() {
    git grep -a -c -E '(^|[^A-Za-z0-9_])(it|test|describe)\.(skip|only|todo)\(' "$1" 2>/dev/null |
      awk -F: '{ s += $NF } END { print s + 0 }'
  }
  local allowed=$(($(skips "$FORK_SHA") + $(skips "$TARGET") - $(skips "$BASE"))) now
  now=$(skips HEAD)
  if [ "$now" -gt "$allowed" ]; then fail "skipped/only tests: $now, both sides have $allowed"; else ok "no new skipped tests"; fi

  return $failed
}

cmd_audit() {
  local report="$SYNC_DIR/audit.md" f lines lost total=0 rows=""
  # The lines themselves, for the agent's next round.
  : > "$SYNC_DIR/audit-lines.txt"
  for f in $(changed --diff-filter=AM "$BASE" "$FORK_SHA" -- . ':!pnpm-lock.yaml'); do
    [ -z "$(git ls-tree HEAD -- "$f")" ] && continue
    lines=$(git diff -U0 "$BASE" "$FORK_SHA" -- "$f" | grep -a '^+[^+]' | cut -c2- |
      awk 'length($0) - gsub(/[[:space:]]/, "&") >= 4' | sort -u |
      grep -a -vxFf <(git show "HEAD:$f"))
    lost=$(printf '%s' "$lines" | grep -c '' || true)
    if [ "$lost" -gt 0 ]; then
      total=$((total + lost))
      rows+="| \`$f\` | $lost |"$'\n'
      { echo "== $f"; printf '%s\n' "$lines" | head -15; } >> "$SYNC_DIR/audit-lines.txt"
    fi
  done
  {
    echo "## Fork lines not in the result"
    echo
    if [ "$total" -eq 0 ]; then
      echo "Every line the fork added is still there."
    else
      echo "$total lines the fork added are missing verbatim. Upstream rewrites and reformatting cause some; check that the features still exist."
      echo
      echo "| File | Lines |"
      echo "| --- | --- |"
      printf '%s' "$rows" | sort -t'|' -k3 -nr | head -40
    fi
  } > "$report"
  [ "$total" -le "${AUDIT_MAX_LOST:-50}" ]
}

cmd_verify() {
  local failed=0
  cmd_fold
  cmd_checks || failed=1
  cmd_guards || failed=1
  cmd_audit || failed=1
  return $failed
}

# The push token may write workflows, so the sync may change a .github file only
# to exactly upstream's version of it.
cmd_workflows() {
  local f bad=""
  for f in $(changed "$FORK_SHA" HEAD -- .github); do
    [ "$(git rev-parse -q --verify "HEAD:$f")" = "$(git rev-parse -q --verify "$TARGET:$f")" ] || bad+=" $f"
  done
  if [ -n "$bad" ]; then
    echo "The sync changed .github files away from upstream's version:$bad"
    return 1
  fi
}

"cmd_${1:?command}"
