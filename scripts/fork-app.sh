#!/bin/zsh
# Runs this fork's desktop app as a prebuilt production build, with no
# installation and no dev server. Builds live outside the checkout in
# $T3CODE_FORK_APP_ROOT (default ~/Documents/private/t3code-app):
#
#   current/          the build the running app uses
#   builds/<branch>/  the newest build of each branch, waiting to be switched to
#   staging/          where `prepare` builds; recycled from a replaced build
#   home/             app state (T3CODE_HOME): settings and the saved service connection
#   servers/<branch>.json  the newest fork server built from each branch
#
# The app keeps its local environment off and talks to the machine's t3
# background service, so restarting it never stops agents.
#
#   scripts/fork-app.sh prepare           build this checkout (including uncommitted
#                                         changes) into staging/, then its server as
#                                         prepare-server does, then move the build
#                                         into builds/<branch>/, replacing that
#                                         branch's older build — agents run this
#   scripts/fork-app.sh restart <branch>  switch to that branch's build and relaunch;
#                                         the app's update menu runs this, beside
#                                         restart-service when the branch's server
#                                         differs from the one the service runs
#   scripts/fork-app.sh delete <branch>   remove a branch's build and server
#   scripts/fork-app.sh start | stop | status
#   scripts/fork-app.sh setup-signing     sign builds with a local certificate so macOS
#                                         keeps Screen Recording and Accessibility
#                                         across builds; remove-signing undoes it
#
# Features with a server side need the fork's server too, because the app only
# ever talks to the machine's t3 service:
#
#   scripts/fork-app.sh prepare-server    the server half of prepare on its own: when
#                                         the server changed since the branch's last
#                                         one built, build this checkout into a t3
#                                         runtime and install it beside the others;
#                                         the service keeps running
#   scripts/fork-app.sh restart-service <version>
#                                         switch the service to that runtime
#                                         and restart it; running threads,
#                                         subagents and workflows continue after
#                                         it (Continue threads after restarts)
#
# Undo a server switch by putting the previous version back into
# ~/.t3/runtime/service-state.json; the release runtime stays installed.
#
# Staying current with the fork branch, without touching the working checkout:
#
#   scripts/fork-app.sh watch   fetch origin/fork and prepare the app and, when
#                               needed, the server for a new commit
#
# The running app runs `watch` every minute. It builds from its own detached
# worktree in source/, so an agent's uncommitted work is never built or
# disturbed, and it only prepares; switching stays the user's click.
set -euo pipefail

# `watch` builds the fork worktree in source/ with this script, so the slots
# it fills are the ones this script reads; the override names that worktree.
SCRIPT_REPO="${T3CODE_FORK_REPO:-${0:A:h:h}}"
# Inside a function $0 is the function's name, so the path is taken here.
SCRIPT_PATH="${0:A}"
ROOT="${T3CODE_FORK_APP_ROOT:-$HOME/Documents/private/t3code-app}"
# The runtimes the servers go to are global, but only the default root knows
# every branch's server; a scratch root prunes none of them.
DEFAULT_ROOT="$HOME/Documents/private/t3code-app"
HOME_DIR="$ROOT/home"
LOG_DIR="$ROOT/logs"
BUILDS_DIR="$ROOT/builds"
SERVERS_DIR="$ROOT/servers"
NODE_MAJOR=26
PNPM="pnpm@11.10.0"

mkdir -p "$ROOT" "$HOME_DIR/userdata" "$LOG_DIR" "$BUILDS_DIR" "$SERVERS_DIR"

# A restart without a terminal comes from the app's update button or the
# Finder launcher; nobody sees its output, so keep a log.
if [[ ! -t 1 && "${1:-}" == restart ]]; then
  exec >>"$LOG_DIR/fork-app.log" 2>&1
  echo "--- $(date '+%F %T') fork-app.sh ${*:-} (pid $$, parent $PPID)"
fi

use_node() {
  if [[ "$(node -v 2>/dev/null)" != v$NODE_MAJOR.* ]]; then
    export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
    source "$NVM_DIR/nvm.sh" >/dev/null
    nvm use "$NODE_MAJOR" >/dev/null
  fi
}

# T3 Connect's public cloud config, as app.t3.codes ships it. Vite bakes it into
# the web bundle at build time; without all three the app hides sign-in and the
# account avatar. `watch` builds without a shell environment or `.env`, so the
# build sets them itself. Values the caller exports still win.
use_cloud_config() {
  export T3CODE_RELAY_URL="${T3CODE_RELAY_URL:-https://relay.t3.codes}"
  export T3CODE_CLERK_PUBLISHABLE_KEY="${T3CODE_CLERK_PUBLISHABLE_KEY:-pk_live_Y2xlcmsudDMuY29kZXMk}"
  export T3CODE_CLERK_JWT_TEMPLATE="${T3CODE_CLERK_JWT_TEMPLATE:-t3-relay}"
}

# mkdir-based lock; waits while another holder is alive, steals a dead one.
acquire_lock() {
  local lock="$ROOT/.$1.lock"
  while ! mkdir "$lock" 2>/dev/null; do
    local holder
    holder="$(cat "$lock/pid" 2>/dev/null || true)"
    if [[ -n "$holder" ]] && ! kill -0 "$holder" 2>/dev/null; then
      rm -rf "$lock"
      continue
    fi
    echo "Waiting for another $1 (pid ${holder:-?}) …"
    sleep 3
  done
  echo $$ > "$lock/pid"
}

release_lock() {
  rm -rf "$ROOT/.$1.lock"
}

app_pids() {
  # -a: when the app's update button runs this script, the app is our
  # ancestor, which pgrep would otherwise leave out.
  pgrep -af "apps/desktop/.electron-runtime/.*/MacOS/Electron dist-electron/main.cjs" || true
  pgrep -af "vp run start:desktop" || true
  # `start` launches through this node script, which spawns Electron a moment later.
  pgrep -af "node scripts/start-electron.mjs" || true
}

stop() {
  local pids
  pids="$(app_pids)"
  [[ -z "$pids" ]] && return
  echo "Stopping app …"
  kill ${(f)pids} 2>/dev/null || true
  for _ in {1..20}; do
    [[ -z "$(app_pids)" ]] && return
    sleep 0.5
  done
  kill -9 ${(f)"$(app_pids)"} 2>/dev/null || true
}

# A flat string field of a JSON file, or nothing.
json_field() {
  sed -n "s/.*\"$2\": *\"\\([^\"]*\\)\".*/\\1/p" "$1" 2>/dev/null | head -1 || true
}

label_of() {
  json_field "$1/.fork-build.json" label
}

commit_of() {
  json_field "$1/.fork-build.json" commit
}

# The directory name a branch's build and server go by. Doubles as the semver
# prerelease identifier of the server, which allows [0-9A-Za-z-] only.
slug_of() {
  echo "$1" | tr -c '[:alnum:]-' '-' | sed 's/-\{2,\}/-/g; s/^-//; s/-$//'
}

# Rejects a slug that slug_of could not have made, so a name like `..` never
# turns a slot path into the app root.
require_slug() {
  [[ "$1" =~ '^[A-Za-z0-9-]+$' ]] || { echo "Not a branch slug: $1" >&2; exit 2; }
}

# The branch a build in a slot belongs to. Builds before slots were per branch
# carry only a label, which starts with the branch.
build_slug() {
  local branch
  branch="$(json_field "$1/.fork-build.json" branch)"
  [[ -n "$branch" ]] || branch="${$(label_of "$1")%%@*}"
  slug_of "${${branch:-unknown}#origin/}"
}

app_env() {
  # Agents running inside T3 Code inherit the service launcher's context;
  # a child server that sees it refuses to start.
  unset VITE_DEV_SERVER_URL T3_SERVICE_LAUNCHER_CONTEXT T3_BOOT_SERVICE_UNIT
  export T3CODE_HOME="$HOME_DIR"
  export T3CODE_DESKTOP_USER_DATA_DIR_NAME=t3code-fork
  export T3CODE_DISABLE_AUTO_UPDATE=1
  export T3CODE_FORK_APP_ROOT="$ROOT"
  export T3CODE_FORK_APP_SCRIPT="$SCRIPT_REPO/scripts/fork-app.sh"
}

start() {
  if [[ ! -f "$ROOT/current/.fork-build.json" ]]; then
    echo "No build in $ROOT/current yet; run 'scripts/fork-app.sh prepare' first." >&2
    return 1
  fi
  use_node
  local settings="$HOME_DIR/userdata/desktop-settings.json"
  [[ -f "$settings" ]] || echo '{"localEnvironmentEnabled":false}' > "$settings"
  local log="$LOG_DIR/app.log"
  echo "Starting $(label_of "$ROOT/current") (log: $log) …"
  install_dock_launcher "$ROOT"/current/apps/desktop/.electron-runtime/*.app(N[1])
  (
    cd "$ROOT/current"
    app_env
    # &! detaches the job from this shell so it outlives the script. The
    # desktop's start script, without the second or so npx and vp add.
    cd apps/desktop
    nohup node scripts/start-electron.mjs > "$log" 2>&1 &!
  )
  for _ in {1..60}; do
    if grep -q "main window created" "$log" 2>/dev/null; then
      echo "App window is open."
      return
    fi
    if [[ -z "$(app_pids)" ]]; then
      echo "App exited during startup; last log lines:" >&2
      tail -20 "$log" >&2
      return 1
    fi
    sleep 1
  done
  echo "App did not report a window within 60 s; check $log" >&2
  return 1
}

# The name a build carries. `watch` builds from a detached worktree, where
# HEAD has no branch of its own, and says which branch it is building; a ref
# lookup alone loses the name when the branch moves on during the build.
branch_of() {
  local repo="$1" branch
  [[ -n "${T3CODE_FORK_BUILD_BRANCH:-}" ]] && { echo "$T3CODE_FORK_BUILD_BRANCH"; return; }
  branch="$(git -C "$repo" rev-parse --abbrev-ref HEAD)"
  if [[ "$branch" == HEAD ]]; then
    branch="$(git -C "$repo" for-each-ref --points-at HEAD --count 1 \
      --format='%(refname:short)' refs/remotes/origin refs/heads)"
    branch="${branch#origin/}"
  fi
  echo "${branch:-detached}"
}

# Whether the build in a slot is at, or past, the given commit.
build_contains() {
  local built
  built="$(commit_of "$1")"
  [[ -n "$built" ]] && git -C "$SCRIPT_REPO" merge-base --is-ancestor "$2" "$built" 2>/dev/null
}

# What a slot takes on disk, in bytes. Its node_modules is most of it, and
# pnpm clones that from its store, so deleting the slot frees somewhat less.
size_of() {
  echo $(( $(du -sk "$1" | cut -f1) * 1024 ))
}

# Builds from before sizes were recorded get theirs on the next watch pass.
measure_builds() {
  local slot
  for slot in "$BUILDS_DIR"/*(N/); do
    [[ -f "$slot/.fork-build.json" ]] || continue
    grep -q '"sizeBytes"' "$slot/.fork-build.json" && continue
    sed -i '' "s/}\$/, \"sizeBytes\": $(size_of "$slot")}/" "$slot/.fork-build.json"
  done
}

# Moves a finished directory out of the way without waiting for its removal.
discard() {
  local trash="$ROOT/.trash-$$-$RANDOM"
  mv "$1" "$trash"
  (rm -rf "$trash" &!)
}

# Copies the checkout into a build directory: tracked and untracked source,
# minus everything gitignored. Excluded paths (node_modules, dist) survive in
# the directory, so repeat builds stay fast. The vendored .repos are reading
# material only.
sync_source() {
  echo "Syncing $1 → $2 …"
  rsync -a --delete --exclude=.git --exclude=.fork-build.json --exclude=.repos \
    --filter=':- .gitignore' "$1/" "$2/"
  rm -rf "$2/.repos"
}

# Installs only the workspaces a build needs (the root, the build scripts and
# the given packages with their dependencies) for this machine alone. The whole
# workspace, with the mobile app, the relay infra and the Linux and x64
# binaries pnpm-workspace.yaml adds for CI, made every build ~6 GB.
install_deps() {
  local dir="$1" marker="$1/node_modules/.fork-slim-install"
  shift
  # A directory recycled from a full install keeps the packages a filtered
  # install leaves alone; start it over once.
  if [[ -d "$dir/node_modules" && ! -f "$marker" ]]; then
    echo "Removing the full install left in $dir …"
    find "$dir" -maxdepth 3 -type d -name node_modules -prune -exec rm -rf {} +
  fi
  local filters=(--filter @t3tools/monorepo --filter '@t3tools/scripts...')
  local package
  for package in "$@"; do filters+=(--filter "$package..."); done
  echo "Installing dependencies …"
  (cd "$dir" && npx -y "$PNPM" install --frozen-lockfile --prefer-offline \
    --os "$(node -p process.platform)" --cpu "$(node -p process.arch)" "${filters[@]}")
  touch "$marker"
}

# Fetches Electron (from its download cache) and builds the app bundle the
# launcher starts, both of which the first start did otherwise and which made
# an update take ~15 s. The launcher keeps the bundle while its record names
# the same Electron path; the build runs from current/ once it is switched to.
prepare_electron() {
  local desktop="$1/apps/desktop" electron
  electron="$(cd "$desktop" && node -p 'require("path").dirname(require.resolve("electron/package.json"))')"
  (cd "$electron" && node install.js)
  (cd "$desktop" && env -u VITE_DEV_SERVER_URL node -e \
    'import("./scripts/electron-launcher.mjs").then((m) => m.resolveElectronLaunchCommand())')
  sed -i '' "s|\"$1/|\"$ROOT/current/|" "$desktop/.electron-runtime/metadata.json"
}

# Electron answers a start without an app path, which is how the Dock and
# Finder open a bundle, with its default app. The bundle's executable becomes a
# launcher that starts Electron the way `start` does. Until the user allows
# the app into ~/Documents, which macOS asks for once Electron opens its first
# file there, macOS denies the launcher's shell any file there without asking.
# So everything it needs is written into the launcher, and it logs to
# ~/Library/Logs. `start` installs it while the app is stopped, so
# every build gets it, older ones too.
install_dock_launcher() {
  local bundle="${1:-}" name="esveo code Launcher"
  [[ -d "$bundle" ]] || return 0
  local launcher="$bundle/Contents/MacOS/$name" script var
  script="$(
    app_env
    print -r '#!/bin/sh'
    print -r 'unset VITE_DEV_SERVER_URL T3_SERVICE_LAUNCHER_CONTEXT T3_BOOT_SERVICE_UNIT'
    for var in T3CODE_HOME T3CODE_DESKTOP_USER_DATA_DIR_NAME T3CODE_DISABLE_AUTO_UPDATE \
      T3CODE_FORK_APP_ROOT T3CODE_FORK_APP_SCRIPT; do
      print -r "export $var=${(qq)${(P)var}}"
    done
    print -r "cd ${(qq)bundle:h:h} || exit 1"
    print -r "exec ${(qq)bundle}/Contents/MacOS/Electron dist-electron/main.cjs >>${(qq)HOME}/Library/Logs/esveo-code.log 2>&1"
  )"
  local identity
  identity="$(signing_identity)"
  [[ -f "$launcher" && "$(<"$launcher")" == "$script" ]] &&
    [[ "$(plutil -extract CFBundleExecutable raw "$bundle/Contents/Info.plist")" == "$name" ]] &&
    [[ "$(signed_by "$bundle")" == "${identity:+$SIGNING_NAME}" ]] && return
  print -r -- "$script" > "$launcher"
  chmod 755 "$launcher"
  plutil -replace CFBundleExecutable -string "$name" "$bundle/Contents/Info.plist"
  if [[ -z "$identity" ]] || ! codesign --force --deep --sign "$identity" --timestamp=none "$bundle"; then
    [[ -n "$identity" ]] && echo "Signing with \"$SIGNING_NAME\" failed; signing ad hoc." >&2
    codesign --force --deep --sign - --timestamp=none "$bundle"
  fi
  /System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$bundle"
}

# macOS ties Screen Recording and Accessibility grants to an ad-hoc build's
# hash, so every new build loses them. A local self-signed certificate keeps
# them across builds; `setup-signing` makes one per Mac, and without it builds
# stay ad hoc. Its own keychain with an empty password lets the app's update
# menu sign without a prompt. codesign only finds an untrusted identity by its
# hash and in a keychain on the search list.
SIGNING_NAME="esveo code local signing"
SIGNING_KEYCHAIN="$HOME/Library/Keychains/esveo-code-signing.keychain-db"

signing_identity() {
  [[ -f "$SIGNING_KEYCHAIN" ]] || return 0
  security unlock-keychain -p "" "$SIGNING_KEYCHAIN" 2>/dev/null || return 0
  security find-identity -p codesigning "$SIGNING_KEYCHAIN" |
    awk -v name="\"$SIGNING_NAME\"" '!found && index($0, name) { print $2; found = 1 }'
}

signed_by() {
  codesign -dvv "$1" 2>&1 | sed -n 's/^Authority=//p' | head -1
}

user_keychains() {
  security list-keychains -d user | sed -e 's/^[[:space:]]*"//' -e 's/"$//'
}

setup_signing() {
  if [[ -n "$(signing_identity)" ]]; then
    echo "\"$SIGNING_NAME\" is already set up."
    return
  fi
  local tmp
  tmp="$(mktemp -d)"
  trap "rm -rf ${(q)tmp}" EXIT
  # /usr/bin/openssl is LibreSSL, whose PKCS#12 `security import` reads;
  # a Homebrew OpenSSL 3 would need -legacy.
  /usr/bin/openssl req -x509 -newkey rsa:2048 -nodes -days 3650 \
    -keyout "$tmp/key.pem" -out "$tmp/cert.pem" -subj "/CN=$SIGNING_NAME" \
    -addext "keyUsage=critical,digitalSignature" \
    -addext "extendedKeyUsage=critical,codeSigning" \
    -addext "basicConstraints=critical,CA:false" 2>/dev/null
  /usr/bin/openssl pkcs12 -export -inkey "$tmp/key.pem" -in "$tmp/cert.pem" \
    -name "$SIGNING_NAME" -out "$tmp/identity.p12" -passout pass:import
  [[ -f "$SIGNING_KEYCHAIN" ]] || security create-keychain -p "" "$SIGNING_KEYCHAIN"
  security set-keychain-settings "$SIGNING_KEYCHAIN"
  security unlock-keychain -p "" "$SIGNING_KEYCHAIN"
  security import "$tmp/identity.p12" -k "$SIGNING_KEYCHAIN" -P import -T /usr/bin/codesign >/dev/null
  security set-key-partition-list -S apple-tool:,apple: -s -k "" "$SIGNING_KEYCHAIN" >/dev/null
  local keychains=("${(@f)$(user_keychains)}")
  (( ${keychains[(Ie)$SIGNING_KEYCHAIN]} )) ||
    security list-keychains -d user -s "${keychains[@]}" "$SIGNING_KEYCHAIN"
  echo "Created \"$SIGNING_NAME\" in $SIGNING_KEYCHAIN."
  echo "The next build you switch to is signed with it. Allow Screen Recording and"
  echo "Accessibility for esveo code once more; after that they last across builds."
}

remove_signing() {
  if [[ ! -f "$SIGNING_KEYCHAIN" ]]; then
    echo "No signing keychain to remove."
    return
  fi
  local keychains=("${(@f)$(user_keychains)}")
  security list-keychains -d user -s "${(@)keychains:#${(b)SIGNING_KEYCHAIN}}"
  security delete-keychain "$SIGNING_KEYCHAIN"
  echo "Removed \"$SIGNING_NAME\"; builds are signed ad hoc again from the next switch on."
}

# Builds the checkout into staging/ and leaves it there; publish_app moves it
# into its branch's slot. The prepare lock is held until the script exits, so
# staging/ stays ours across the server build in between.
build_app() {
  local source_repo="$SCRIPT_REPO"
  acquire_lock prepare
  trap 'release_lock prepare' EXIT
  use_node
  use_cloud_config

  local staging="$ROOT/staging"
  mkdir -p "$staging"
  rm -f "$staging/.fork-build.json"
  sync_source "$source_repo" "$staging"

  local branch slug commit sha dirty=""
  branch="$(branch_of "$source_repo")"
  slug="$(slug_of "$branch")"
  sha="$(git -C "$source_repo" rev-parse HEAD)"
  commit="${sha[1,7]}"
  [[ -n "$(git -C "$source_repo" status --porcelain)" ]] && dirty="+changes"
  local label="$branch@$commit$dirty $(date +%H:%M)"

  install_deps "$staging" @t3tools/desktop t3
  echo "Building $label …"
  (cd "$staging" && T3CODE_COMMIT_HASH="$sha" npx vp run build:desktop)
  prepare_electron "$staging"

  printf '{"label": "%s", "branch": "%s", "commit": "%s", "dirty": %s, "source": "%s", "builtAt": "%s", "sizeBytes": %s}\n' \
    "$label" "$branch" "$sha" "$([[ -n "$dirty" ]] && echo true || echo false)" \
    "$source_repo" "$(date -u +%FT%TZ)" "$(size_of "$staging")" > "$staging/.fork-build.json"
  echo "Built $label into staging/."
}

# Moves the build in staging/ into its branch's slot. The branch's older build
# becomes the next staging area and keeps its node_modules; the swap is what
# the update menu sees, so it is atomic-ish.
publish_app() {
  local staging="$ROOT/staging" slug label
  slug="$(build_slug "$staging")"
  label="$(label_of "$staging")"
  acquire_lock swap
  local slot="$BUILDS_DIR/$slug"
  if [[ -d "$slot" ]]; then
    mv "$slot" "$ROOT/staging.recycle"
    mv "$staging" "$slot"
    mv "$ROOT/staging.recycle" "$staging"
  else
    mv "$staging" "$slot"
  fi
  release_lock swap
  echo "Prepared $label into builds/$slug. The app's update menu now offers it."
}

# The app and, unless it is unchanged, its server. The app reaches its slot
# only once the server side is settled (built, found unchanged, or blocked):
# the update menu pairs a slot with whatever servers/<branch>.json says at the
# time, so an app published first would be offered with the previous commit's
# server for the minutes the server build takes. The server runs as its own
# process, so a failure there cannot take the staged app build with it; it is
# not published then either, so the menu never offers mixed versions.
prepare_with_server() {
  build_app
  "$SCRIPT_PATH" prepare-server || {
    echo "The server build failed, so the app build stays in staging/ and is not" >&2
    echo "offered: the menu would pair it with the previous commit's server. Fix" >&2
    echo "the cause and run 'scripts/fork-app.sh prepare' in this checkout again." >&2
    return 1
  }
  publish_app
}

# Builds a t3 runtime from this checkout and makes it the service's active
# version. Mirrors the release pipeline (single-executable, web client,
# resource monitor, runtime externals) so the result is layout-identical to an
# installed release.
RUNTIME_DIR="$HOME/.t3/runtime"
SERVICE_STATE="$RUNTIME_DIR/service-state.json"
# Written by the t3 CLI too; the launcher removes it when it starts, so it
# marks a switched version that the service has not picked up yet.
RESTART_PENDING="$RUNTIME_DIR/.restart-pending"
SERVER_STAGING="$ROOT/server-staging"

active_server_version() {
  json_field "$SERVICE_STATE" activeVersion
}

# Everything the t3 runtime is built from. The service also serves a web
# client, but the fork app carries its own, so client-only changes do not ask
# for a service restart.
SERVER_PATHS=(
  .
  ':(exclude)apps/web' ':(exclude)apps/desktop' ':(exclude)apps/mobile'
  ':(exclude)apps/marketing' ':(exclude)packages/client-runtime'
  ':(exclude)docs' ':(exclude)*.md' ':(exclude)scripts/fork-app.sh'
  ':(exclude).github' ':(exclude).repos'
)

# Builds this checkout into a t3 runtime when its server differs from the
# branch's last one built (or, before the first, from the one the service
# runs), and records the result in servers/<branch>.json. Never switches the
# service: that is restart-service, which the user triggers through the app's
# update menu.
prepare_server() {
  local source_repo="$SCRIPT_REPO"
  acquire_lock prepare-server
  trap 'release_lock prepare-server' EXIT
  use_node
  use_cloud_config
  [[ -f "$SERVICE_STATE" ]] || { echo "No t3 service state at $SERVICE_STATE." >&2; return 1; }

  local branch slug sha commit changes
  branch="$(branch_of "$source_repo")"
  slug="$(slug_of "$branch")"
  sha="$(git -C "$source_repo" rev-parse HEAD)"
  commit="${sha[1,7]}"
  changes="$(git -C "$source_repo" status --porcelain -- "${SERVER_PATHS[@]}")"
  local server_info="$SERVERS_DIR/$slug.json"

  # The baseline is the server a switch to this branch would run: the
  # branch's newest server built, or the service's own version. Fork versions
  # end in their commit; one built with uncommitted changes (.changes-<time>)
  # matches no commit, and neither do uncommitted changes, so both rebuild.
  local base_version base_commit=""
  base_version="$(json_field "$server_info" version)"
  [[ -n "$base_version" && -x "$RUNTIME_DIR/versions/$base_version/t3" ]] ||
    base_version="$(active_server_version)"
  [[ "$base_version" == *-fork.* && "$base_version" != *.changes-* ]] &&
    base_commit="${base_version##*.}"
  if [[ -n "$base_commit" && -z "$changes" ]] &&
    git -C "$source_repo" rev-parse --verify --quiet "$base_commit^{commit}" >/dev/null &&
    git -C "$source_repo" diff --quiet "$base_commit" -- "${SERVER_PATHS[@]}"
  then
    write_server_info "$server_info" "$branch" "$base_version" "$sha" ""
    echo "The server is unchanged since $base_version; nothing to build."
    return
  fi

  # A runtime runs only under the launcher protocols it lists as supported;
  # `t3 service restart` from it then moves the launcher to its own protocol.
  # Any other bump needs the launcher moved by hand (docs/fork/setup.md,
  # step 4), so offering the new server as a plain restart would crash-loop
  # the service.
  local protocol running_protocol supported
  protocol="$(sed -n 's/.*SERVICE_LAUNCHER_PROTOCOL = \([0-9]*\).*/\1/p' \
    "$source_repo/apps/server/src/cloud/serviceProtocol.ts")"
  supported="$(sed -n 's/^export type SupportedLauncherProtocol = \(.*\);/\1/p' \
    "$source_repo/apps/server/src/cloud/serviceProtocol.ts" | tr -c '0-9' ' ') $protocol"
  running_protocol="$(sed -n 's/.*"protocol": *\([0-9]*\).*/\1/p' "$SERVICE_STATE")"
  if [[ -z "$running_protocol" || " $supported " != *" $running_protocol "* ]]; then
    write_server_info "$server_info" "$branch" "$base_version" "$sha" \
      "The service launcher protocol changed ($running_protocol → $protocol). Move the launcher by hand as in docs/fork/setup.md, step 4."
    echo "Launcher protocol changed ($running_protocol → $protocol); not building the server." >&2
    return
  fi

  # The base is one patch above the checkout's server version, so the fork
  # outranks the release it came from and a later official release outranks
  # the fork. The service refuses to start a child whose own version differs
  # from the directory it was started from, so this string has to be baked
  # into the build.
  # Uncommitted changes get a time on top, so each such build has a version of
  # its own: it never overwrites a runtime the service may be running, and the
  # update menu sees a server that differs.
  local base version
  base="$(node -e "const v=require('$source_repo/apps/server/package.json').version.split('.');console.log([v[0],v[1],Number(v[2])+1].join('.'))")"
  version="$base-fork.$slug.$commit"
  [[ -n "$changes" ]] && version+=".changes-$(date +%Y%m%d%H%M%S)"

  # A committed state installed before, say one the branch moved away from and
  # back to, is the same runtime; rebuilding it would delete one in use, and
  # the one the service runs or falls back to is never replaced.
  local target="$RUNTIME_DIR/versions/$version"
  if [[ "$version" == "$(active_server_version)" ||
    "$version" == "$(cat "$RUNTIME_DIR/.fork-previous-version" 2>/dev/null || true)" ||
    ( -x "$target/t3" && "$(cat "$target/.install-complete" 2>/dev/null)" == "$version" ) ]]; then
    write_server_info "$server_info" "$branch" "$version" "$sha" ""
    echo "Server $version is already installed; nothing to build."
    return
  fi

  # Its own staging directory: the version is written into its package.json,
  # which must not reach an app build.
  local staging="$SERVER_STAGING"
  mkdir -p "$staging"
  sync_source "$source_repo" "$staging"

  node -e "const fs=require('fs');const p='$staging/apps/server/package.json';const j=JSON.parse(fs.readFileSync(p,'utf8'));j.version='$version';fs.writeFileSync(p,JSON.stringify(j,null,2)+'\n')"

  install_deps "$staging" t3
  # Both the packer and the archive builder spawn a bare `vp`, which lives only
  # in the workspace bin dir. That `vp` installs the archive's runtime with the
  # first `pnpm` on PATH, which can be an old global one (the app's PATH keeps
  # nvm's default Node ahead of Node 26); pnpm 9 rejects the archive's
  # workspace file. The pinned pnpm goes first.
  local pnpm_bin
  pnpm_bin="$(npx -y -p "$PNPM" -c 'command -v pnpm')"
  export PATH="$staging/node_modules/.bin:${pnpm_bin:h}:$PATH"

  local target_key rust_target
  case "$(uname -m)" in
    arm64|aarch64) target_key=darwin-arm64; rust_target=aarch64-apple-darwin ;;
    *) target_key=darwin-x64; rust_target=x86_64-apple-darwin ;;
  esac

  echo "Building web client …"
  (cd "$staging" && T3CODE_COMMIT_HASH="$sha" npx vp run --filter t3 build)
  echo "Building single-executable ($target_key) …"
  (cd "$staging" && T3CODE_COMMIT_HASH="$sha" \
    node apps/server/scripts/cli.ts build-exe --target "$target_key")

  # The release job hands the archive a directory keyed by platform-arch. The
  # monitor rarely changes, so a checkout's own Rust build or the one the
  # service already ships serves; cargo is only the fallback, and it is not
  # installed on every machine that runs this.
  local monitor_root="$staging/.fork-resource-monitor"
  rm -rf "$monitor_root"
  mkdir -p "$monitor_root/$target_key"
  local checkout monitor=""
  checkout="$(git -C "$source_repo" rev-parse --path-format=absolute --git-common-dir)"
  checkout="${checkout:h}"
  local candidate
  for candidate in \
    "$source_repo/native/resource-monitor/target/$rust_target/release/t3-resource-monitor" \
    "$checkout/native/resource-monitor/target/$rust_target/release/t3-resource-monitor" \
    "$RUNTIME_DIR/versions/$(active_server_version)/resource-monitor/$target_key/t3-resource-monitor"
  do
    if [[ -x "$candidate" ]]; then monitor="$candidate"; break; fi
  done
  if [[ -z "$monitor" ]]; then
    if ! command -v cargo >/dev/null; then
      echo "No resource monitor found and no cargo to build one." >&2
      echo "Run 'npx vp run build:resource-monitor' in the checkout, then retry." >&2
      return 1
    fi
    echo "Building resource monitor …"
    (cd "$source_repo" && cargo build --locked --release \
      --manifest-path native/resource-monitor/Cargo.toml)
    monitor="$source_repo/native/resource-monitor/target/$rust_target/release/t3-resource-monitor"
  fi
  cp "$monitor" "$monitor_root/$target_key/t3-resource-monitor"

  echo "Packaging runtime $version …"
  rm -rf "$staging/release-cli"
  (cd "$staging" && node scripts/build-cli-archive.ts \
    --platform mac --arch "${target_key##*-}" --version "$version" \
    --resource-monitor-dir "$monitor_root" --output-dir release-cli)

  local archive
  archive="$(echo "$staging"/release-cli/*.tar.gz)"
  [[ -f "$archive" ]] || { echo "No archive was produced." >&2; return 1; }

  echo "Installing into $target …"
  rm -rf "$target"
  mkdir -p "$target"
  tar -xzf "$archive" -C "$target" --strip-components 1
  [[ -x "$target/t3" ]] || { echo "Extracted runtime has no t3 executable." >&2; rm -rf "$target"; return 1; }
  printf '%s\n' "$version" > "$target/.install-complete"

  write_server_info "$server_info" "$branch" "$version" "$sha" ""
  prune_server_versions
  echo "Installed $version ($branch@$commit). The service keeps running"
  echo "$(active_server_version) until restart-service switches it."
}

write_server_info() {
  local file="$1" branch="$2" version="$3" sha="$4" blocked="$5"
  printf '{"version": "%s", "branch": "%s", "commit": "%s", "blocked": "%s", "builtAt": "%s"}\n' \
    "$version" "$branch" "$sha" "$blocked" "$(date -u +%FT%TZ)" > "$file.tmp"
  mv "$file.tmp" "$file"
}

# Each runtime is ~200 MB. Keeps release versions, the one the service runs,
# the one it ran before, every branch's newest, and the launcher's own.
prune_server_versions() {
  # The runtimes are global, but the keep list below only knows this root's
  # builds: a scratch root would delete every other branch's server.
  if [[ "${ROOT:A}" != "${DEFAULT_ROOT:A}" ]]; then
    echo "Not pruning servers from the scratch root $ROOT."
    return 0
  fi
  local keep=(
    "$(active_server_version)"
    "$(cat "$RUNTIME_DIR/.fork-previous-version" 2>/dev/null || true)"
  )
  local info
  for info in "$SERVERS_DIR"/*.json(N); do
    keep+=("$(json_field "$info" version)")
  done
  local plist="$HOME/Library/LaunchAgents/com.t3tools.t3code.service.plist"
  # Before the service is set up there is no plist; that must not end the script.
  [[ -f "$plist" ]] &&
    keep+=(${(f)"$(sed -n 's|.*/runtime/versions/\([^/<]*\)/.*|\1|p' "$plist")"})
  local dir
  for dir in "$RUNTIME_DIR"/versions/*-fork.*(N/); do
    (( ${keep[(Ie)${dir:t}]} )) && continue
    echo "Removing unused server ${dir:t} …"
    rm -rf "$dir"
  done
}

# Points the install script's `t3` launcher at the given version, as `t3 update`
# does: only a symlink into our versions dir (dangling too), never a `t3` the
# user put there. Otherwise pruning the old version leaves it dangling, and the
# shell falls through to whatever older `t3` is next on PATH.
repoint_launcher() {
  local link="${T3CODE_INSTALL_BIN_DIR:-$HOME/.local/bin}/t3" target
  [[ -L "$link" ]] || return 0
  target="$(readlink "$link")"
  [[ "$target" == /* ]] || target="${link:h}/$target"
  [[ "${target:a}" == "${RUNTIME_DIR:a}/versions/"* ]] || return 0
  ln -sfn "$RUNTIME_DIR/versions/$1/t3" "$link.fork-tmp"
  mv -f "$link.fork-tmp" "$link"
}

# Switches the service to an installed fork server and restarts it. Running
# threads continue; only the user starts this, from the app's update menu.
restart_service() {
  local version="${1:-}"
  [[ -n "$version" ]] || { echo "usage: restart-service <version>" >&2; return 2; }
  [[ -x "$RUNTIME_DIR/versions/$version/t3" ]] ||
    { echo "Server $version is not installed; run prepare-server." >&2; return 1; }
  local previous
  previous="$(active_server_version)"
  if [[ "$previous" != "$version" ]]; then
    node -e "const fs=require('fs');const s='$SERVICE_STATE';const j=JSON.parse(fs.readFileSync(s,'utf8'));j.activeVersion='$version';fs.writeFileSync(s+'.fork-tmp',JSON.stringify(j,null,2)+'\n');fs.renameSync(s+'.fork-tmp',s)"
    printf '%s\n' "$previous" > "$RUNTIME_DIR/.fork-previous-version"
  fi
  repoint_launcher "$version"
  # Stays behind if the restart fails, so the app keeps offering it.
  printf '%s\n' "$version" > "$RESTART_PENDING"
  echo "Restarting the t3 service on $version (was $previous) …"
  # The service lives in ~/.t3, not in the app's own home, and the CLI refuses
  # a unit that belongs to another base directory.
  env -u T3_SERVICE_LAUNCHER_CONTEXT -u T3_BOOT_SERVICE_UNIT T3CODE_HOME="$HOME/.t3" \
    "$RUNTIME_DIR/versions/$version/t3" service restart
}

WATCH_BRANCH="${T3CODE_FORK_WATCH_BRANCH:-fork}"
WATCH_SOURCE="$ROOT/source"

# One pass: prepare the app and the server for what was pushed to the fork
# branch, skipping whichever is already built for that commit (prepare brings
# the server along and skips it on its own when unchanged). Never touches
# the working checkout beyond the fetch — it builds from its own detached
# worktree. The running app starts one every minute.
watch_once() {
  git -C "$SCRIPT_REPO" fetch --quiet origin "$WATCH_BRANCH" || {
    echo "$(date '+%F %T') fetch failed; trying again next pass" >&2
    return 0
  }
  measure_builds
  local remote slug app_built=0 server_built=0
  remote="$(git -C "$SCRIPT_REPO" rev-parse "origin/$WATCH_BRANCH")"
  slug="$(slug_of "$WATCH_BRANCH")"
  # The running build may already contain the branch's commit (a feature
  # branch merged from it, say); then the branch's own slot stays as it is.
  { build_contains "$BUILDS_DIR/$slug" "$remote" || build_contains "$ROOT/current" "$remote"; } &&
    app_built=1
  git -C "$SCRIPT_REPO" merge-base --is-ancestor "$remote" \
    "$(json_field "$SERVERS_DIR/$slug.json" commit)" 2>/dev/null && server_built=1
  (( app_built && server_built )) && return 0
  # A commit that failed to build waits half an hour before the next try,
  # instead of a full install and build every minute until the next push.
  local failed="$LOG_DIR/.watch-failed-$slug"
  if [[ "$(cat "$failed" 2>/dev/null)" == "$remote" && -n "$(find "$failed" -mmin -30)" ]]; then
    return 0
  fi
  if [[ ! -e "$WATCH_SOURCE/.git" ]]; then
    rm -rf "$WATCH_SOURCE"
    git -C "$SCRIPT_REPO" worktree add --detach "$WATCH_SOURCE" "$remote" >/dev/null
  fi
  # --force: the worktree is ours alone, so whatever a failed build left in it
  # gives way to the commit being built.
  git -C "$WATCH_SOURCE" checkout --detach --force "$remote" >/dev/null 2>&1
  echo "$(date '+%F %T') origin/$WATCH_BRANCH is at ${remote[1,7]}; preparing …"
  export T3CODE_FORK_REPO="$WATCH_SOURCE" T3CODE_FORK_BUILD_BRANCH="$WATCH_BRANCH"
  if { (( app_built )) || "$SCRIPT_PATH" prepare; } &&
    { (( ! app_built || server_built )) || "$SCRIPT_PATH" prepare-server; }; then
    rm -f "$failed"
  else
    echo "$remote" >"$failed"
    echo "$(date '+%F %T') preparing ${remote[1,7]} failed; next try in 30 minutes" >&2
    return 1
  fi
}

# Moves the running build back into its branch's slot, so the update menu can
# return to it, unless that branch has a newer build waiting; then the old one
# becomes the next staging area (keeping node_modules) or is thrown away.
retire_current() {
  [[ -d "$ROOT/current" ]] || return 0
  local slot="$BUILDS_DIR/$(build_slug "$ROOT/current")"
  if [[ -f "$ROOT/current/.fork-build.json" && ! -d "$slot" ]]; then
    mv "$ROOT/current" "$slot"
  elif [[ -d "$ROOT/staging" ]]; then
    discard "$ROOT/current"
  else
    mv "$ROOT/current" "$ROOT/staging"
  fi
}

restart() {
  local slug="${1:-}"
  acquire_lock swap
  trap 'release_lock swap' EXIT
  local build=""
  if [[ -n "$slug" ]]; then
    require_slug "$slug"
    build="$BUILDS_DIR/$slug"
    [[ -f "$build/.fork-build.json" ]] || { echo "No build for $slug in $BUILDS_DIR." >&2; return 1; }
  elif [[ -f "$ROOT/next/.fork-build.json" ]]; then
    # An app from before builds were per branch still installs next/.
    build="$ROOT/next"
  fi
  stop
  if [[ -n "$build" ]]; then
    retire_current
    mv "$build" "$ROOT/current"
  fi
  start
}

delete_build() {
  local slug="${1:-}"
  [[ -n "$slug" ]] || { echo "usage: delete <branch>" >&2; return 2; }
  require_slug "$slug"
  acquire_lock swap
  trap 'release_lock swap' EXIT
  local removed=0
  if [[ -d "$BUILDS_DIR/$slug" ]]; then
    discard "$BUILDS_DIR/$slug"
    removed=1
  fi
  if [[ -f "$SERVERS_DIR/$slug.json" ]]; then
    rm -f "$SERVERS_DIR/$slug.json"
    prune_server_versions
    removed=1
  fi
  (( removed )) && echo "Removed the build of $slug." || echo "No build of $slug to remove."
}

status() {
  echo "app:     $([[ -n "$(app_pids)" ]] && echo running || echo stopped)"
  echo "current: $([[ -d "$ROOT/current" ]] && label_of "$ROOT/current" || echo none)"
  local slot
  for slot in "$BUILDS_DIR"/*(N/); do
    echo "build:   ${slot:t}: $(label_of "$slot")"
  done
  echo "service: $(active_server_version)$([[ -f "$RESTART_PENDING" ]] && echo ", restart pending")"
  local info
  for info in "$SERVERS_DIR"/*.json(N); do
    echo "server:  ${${info:t}%.json}: $(json_field "$info" version)$([[ -n "$(json_field "$info" blocked)" ]] && echo " (blocked)")"
  done
}

case "${1:-}" in
  prepare) prepare_with_server ;;
  prepare-server) prepare_server ;;
  restart-service) restart_service "${2:-}" ;;
  watch) watch_once ;;
  restart) restart "${2:-}" ;;
  delete) delete_build "${2:-}" ;;
  start) stop && start ;;
  stop) stop ;;
  status) status ;;
  setup-signing) setup_signing ;;
  remove-signing) remove_signing ;;
  *)
    echo "usage: $0 prepare|restart [branch]|delete <branch>|start|stop|status|watch" >&2
    echo "       $0 prepare-server|restart-service <version>" >&2
    echo "       $0 setup-signing|remove-signing" >&2
    exit 2
    ;;
esac
