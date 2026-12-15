# Running this fork

This fork adds features on top of upstream T3 Code. Using them means running
two fork-built pieces:

- the **desktop app**, a prebuilt production build launched from outside the
  checkout, and
- the **server**, installed as an extra runtime next to the release one and
  picked up by the machine's `t3` background service.

Both install beside the official release rather than replacing it, and one
command puts you back on the release.

The app deliberately keeps its own local environment switched off and talks to
the background service instead, so restarting the app never stops running
agents. That also means a feature with a server side needs both halves built,
or the client asks for something the server cannot answer.

## Quick version

With the [prerequisites](#prerequisites) in place, these commands build and
launch the app and build the server. Steps 4 and 5 below then point the
background service at the fork server and pair your clients.

```bash
git clone https://github.com/esveo/t3code.git && cd t3code
npx pnpm@11.10.0 install
scripts/fork-app.sh prepare          # build the desktop app and the fork server
scripts/fork-app.sh restart fork     # launch the app
```

## Prerequisites

- **macOS.** `scripts/fork-app.sh` is zsh, and the server half edits a
  LaunchAgent. Linux would need the equivalent systemd work. On Windows only
  the app runs, as a client of another machine's service; see
  [Windows](#windows).
- **Node 26**, through nvm. The pre-commit hook fails under older Node, and the
  script switches to 26 on its own via `nvm use`.
- **pnpm 11.10.0**, invoked as `npx pnpm@11.10.0`. Do not use a different one:
  the build installs with `--frozen-lockfile`.
- **A working T3 Code release install, with its background service running.**
  See [install](../user/install.md) and [the background
  service](../user/background-service.md). This is not optional. The fork
  borrows two things from the release install: its `cloudflared` binary and its
  baked-in cloud configuration (see [step 4](#4-give-the-server-its-cloud-config)).
- **Rust/cargo**, or a prebuilt resource monitor. `prepare-server` reuses
  `native/resource-monitor/target/<triple>/release/t3-resource-monitor` from the
  checkout when it exists, then the one the running service ships, and falls
  back to cargo. `npx vp run build:resource-monitor` produces it once.

## 1. Check out and install

```bash
git clone https://github.com/<you>/t3code.git && cd t3code
npx pnpm@11.10.0 install
```

A git worktree needs its own `npx pnpm@11.10.0 install`.

## 2. Build and run the desktop app

```bash
scripts/fork-app.sh prepare
scripts/fork-app.sh restart fork
```

`prepare` builds the checkout — including uncommitted changes — into a staging
slot and, once the server half below is settled, promotes it to
`builds/<branch>/`, replacing that branch's older build; the update menu pairs
a build with the branch's recorded server, so neither is offered before the
other is ready. `restart <branch>` swaps that build into `current/` and relaunches, and
moves the build it replaces back into its own branch's slot, so you can return
to it. From then on the app's own update menu runs `restart` for you, so the
usual loop is: `prepare`, then pick the branch in the app.

Everything lives outside the checkout, under `$T3CODE_FORK_APP_ROOT`
(default `~/Documents/private/t3code-app`):

| Slot                    | What it holds                                                          |
| ----------------------- | ---------------------------------------------------------------------- |
| `current/`              | the build the running app uses                                         |
| `builds/<branch>/`      | the newest prepared build of each branch, waiting to be switched to    |
| `staging/`              | where `prepare` builds; recycled from a replaced build                 |
| `home/`                 | the app's own `T3CODE_HOME`: settings and the saved service connection |
| `servers/<branch>.json` | the newest fork server `prepare` built from each branch                |

`scripts/fork-app.sh status` prints which build is where. Each branch keeps
one waiting build — a second `prepare` from the same branch replaces it —
and `scripts/fork-app.sh delete <branch>` removes a branch's build and
server. A build takes several gigabytes; the menu shows each one's size and
the icon's tooltip their sum, so delete the ones you are done with.

While it runs, the app checks `origin/fork` every minute
(`fork-app.sh watch`, logged to `logs/fork-watch.log`) and prepares new commits
from its own worktree into the `fork` slot: the app always, the server only
when something it is built from changed. The sidebar's update icon opens a
menu listing every branch's build with its own update and delete buttons.
Updating a branch runs `fork-app.sh restart <branch>` and, when the branch's
server differs from the one the service runs,
`fork-app.sh restart-service <version>` side by side. With
**Settings → General → Continue threads after restarts** on (the default),
running threads, subagents and workflows continue after the service restart.

Note that `home/` is the app's state, separate from `~/.t3`, which belongs to
the background service. Your threads and projects live in the service's
`~/.t3/userdata`, not here.

## 3. Build and install the fork server

`prepare` from step 2 already did this after the app;
`scripts/fork-app.sh prepare-server` does it on its own. It mirrors the release
pipeline (single executable, web client, resource monitor) and installs the
result into
`~/.t3/runtime/versions/<version>`, where `<version>` is one patch above the
checkout's server version plus a branch-and-commit prerelease tag, for example
`0.0.43-fork.feat-git-graph.2763366`, with `.changes-<time>` appended when the
server has uncommitted changes, and records it in
`servers/<branch>.json` beside the app slots. When the server is unchanged
since the branch's last one built (or, before that, since the one the service
runs), it builds nothing and records that version for the branch.

Unlike upstream's release, the fork server sends no product usage data: its
telemetry is off unless `T3CODE_TELEMETRY_ENABLED=true` is set, and even then it
reports to upstream's PostHog project, so leave it off.

It deliberately does not switch or restart anything: that is
`scripts/fork-app.sh restart-service <version>`, which the app's update menu
runs once the service is set up.

**On its own, this is not enough.** Two further steps are needed, and skipping
either one leaves you with a service that crash-loops or a server that cannot
reach T3 Connect.

## 4. Point the launcher at the fork, and give the server its cloud config

### Why the launcher has to move too

The LaunchAgent starts a _launcher_ process, which spawns the actual server as
its child, using `activeVersion` to decide which one. Launcher and child talk
over a versioned protocol, `SERVICE_LAUNCHER_PROTOCOL` in
[`serviceProtocol.ts`](../../apps/server/src/cloud/serviceProtocol.ts). Neither
side can read the other's startup context or state file across a protocol bump.

So if the fork is built from a newer upstream than the installed release, an
old launcher spawning the fork child dies immediately with:

```
ServiceLauncherClientError: The service launcher supplied invalid startup context.
```

and the service crash-loops every five seconds. The plist picks the launcher and
`service-state.json` picks its child; both have to name a build that speaks the
same protocol.

Upstream's own update path never hits this: `t3 update` runs a preflight against
the staged binary and refuses a build that needs a newer launcher. See
[server updates](../internals/server-updates.md). `prepare-server` bypasses that
check, which is why the launcher is yours to move.

### Why the cloud config has to be supplied

Release binaries get the relay URL, the Clerk publishable key and the CLI OAuth
client id baked in at build time, as the `__T3CODE_BUILD_*` defines in
[`publicConfig.ts`](../../apps/server/src/cloud/publicConfig.ts). The fork build
has none of them, because those values are injected by upstream's release
pipeline.

Without them the server still starts and still serves the local web app, but
T3 Connect stays dark: no managed tunnel, no access from the phone or from
app.t3.codes, no GitHub-account sign-in. The failure is quiet — the server logs
no error, it simply never starts a relay client.

Each value is read from the runtime environment first, so passing them to the
service is enough; no rebuild is needed. They are public values that ship in
every release, so take them from your own installed release binary rather than
copying them from anywhere else.

The app's web bundle needs the same config plus the Clerk JWT template, and
reads none of it at runtime: Vite bakes it in when the app is built. Without
it the app hides T3 Connect's sign-in and account avatar, again without an
error. `scripts/fork-app.sh` sets app.t3.codes' values for every `prepare` and
`watch` build, so nothing needs doing on this side.

### Doing both

`FORK` is the version `prepare-server` just built for your branch (replace
`fork` with its name as `scripts/fork-app.sh status` prints it), and
`PROTOCOL` is read from the source the fork was built from, so the two always
agree:

```bash
FORK=$(python3 -c "import json;print(json.load(open('$HOME/Documents/private/t3code-app/servers/fork.json'))['version'])")
PROTOCOL=$(sed -n 's/.*SERVICE_LAUNCHER_PROTOCOL = \([0-9]*\).*/\1/p' apps/server/src/cloud/serviceProtocol.ts)
RELEASE=<your installed release version, e.g. 0.0.42>
PLIST="$HOME/Library/LaunchAgents/com.t3tools.t3code.service.plist"
PB=/usr/libexec/PlistBuddy
```

Keep a way back before touching anything:

```bash
mkdir -p ~/.t3/runtime/.fork-launcher-backup
cp "$PLIST" ~/.t3/runtime/.fork-launcher-backup/plist.$RELEASE
cp ~/.t3/runtime/service-state.json ~/.t3/runtime/.fork-launcher-backup/service-state.json.$RELEASE
```

Read the three cloud values out of the release binary:

```bash
strings -n 6 "$HOME/.t3/runtime/versions/$RELEASE/t3" | grep -E '^const buildTime(RelayUrl|ClerkPublishableKey|ClerkCliOAuthClientId)'
```

Stop the service, move both halves, add the cloud config, start it again:

```bash
launchctl bootout "gui/$(id -u)/com.t3tools.t3code.service"
sed -i '' "s|versions/$RELEASE/t3|versions/$FORK/t3|g; s|versions/$RELEASE<|versions/$FORK<|g" "$PLIST"
printf '{\n  "protocol": %s,\n  "activeVersion": "%s"\n}\n' "$PROTOCOL" "$FORK" > ~/.t3/runtime/service-state.json
"$PB" -c "Add :EnvironmentVariables:T3CODE_RELAY_URL string <relay url>" "$PLIST"
"$PB" -c "Add :EnvironmentVariables:T3CODE_CLERK_PUBLISHABLE_KEY string <publishable key>" "$PLIST"
"$PB" -c "Add :EnvironmentVariables:T3CODE_CLERK_CLI_OAUTH_CLIENT_ID string <client id>" "$PLIST"
launchctl bootstrap "gui/$(id -u)" "$PLIST"
```

A wrong `protocol` makes the launcher reject its own state as "invalid or
unsupported", so run these from the checkout the fork was built from — that is
where the `PROTOCOL` line reads the right number.

Verify:

```bash
curl -s http://127.0.0.1:3773/.well-known/t3/environment | python3 -m json.tool | head -20
pgrep -fl cloudflared
```

The descriptor should report the fork's `serverVersion`, and a `cloudflared
tunnel run` process should appear within a few seconds. If it does not, the
cloud config did not take.

## 5. Connect the client

The service normally listens on `127.0.0.1:3773`. It falls back to an ephemeral
port when 3773 is busy — which happens when a previous child is still shutting
down — and clients remember whatever address they paired with. A client stuck
in "Reconnecting" on an unfamiliar high port has a stale saved address; the
server cannot correct it, because the client sets it at pairing time.

Check the current one:

```bash
cat ~/.t3/userdata/server-runtime.json
```

Mint a pairing token against the running service:

```bash
T3CODE_HOME=~/.t3 ~/.t3/runtime/versions/$FORK/t3 pair --label "Desktop app"
```

In the app, under Settings → Connections, paste the printed pairing URL into the
**Host** field of **Add environment** — it fills in both the host and the code.
A saved environment's address cannot be edited, so a stale one has to be removed
via its `···` menu first. Removing it forgets only this device's cached copy;
threads live on the server and come back on reconnect.

Phones and app.t3.codes need no pairing. They reach the environment through the
managed tunnel and the T3 account, which is why step 4's cloud config matters.

## Android app

Every push to `fork` that touches the mobile app builds esveo code for Android
and publishes it as a
[GitHub release](https://github.com/esveo/t3code/releases), tagged with its
version. To install it and keep it current, install
[Obtainium](https://github.com/ImranR98/Obtainium) on the phone and add the
app `https://github.com/esveo/t3code`; Obtainium checks the releases and offers
each new build.

The APK installs as `com.esveo.code`, next to the official T3 Code app. Clerk
sends the GitHub, Google and Apple sign-in back only to the official package's
callback, so esveo code builds its sign-in on that callback and claims it too:
with both apps installed, Android asks which one opens it after sign-in; pick
esveo code. A phone still on an older build under `com.t3tools.t3code` has to
uninstall it once and install the new one.

The workflow signs with the keystore in the repo secrets
`ESVEO_ANDROID_KEYSTORE` and `ESVEO_ANDROID_KEYSTORE_PASSWORD`; Paul keeps a copy
of it. A new key means every phone has to uninstall and reinstall.

To try a branch on a phone before it lands, run **Fork Android APK** by hand
from the Actions tab on that branch. It builds the same signed APK but attaches
it to the run as an artifact (a zip) instead of publishing a release, so
Obtainium does not offer it.

## macOS permissions across builds

Builds are signed ad hoc, and macOS ties Screen Recording and Accessibility to
an ad-hoc build's exact binary. Every build you switch to therefore loses
them: SnapShots keep asking for access although System Settings shows esveo
code switched on. Sign your builds with a certificate of your own instead:

```bash
scripts/fork-app.sh setup-signing
```

It creates a self-signed certificate in its own keychain
(`~/Library/Keychains/esveo-code-signing.keychain-db`), which stays on your
Mac. Every build you switch to from then on is signed with it. Allow both
permissions once more after that switch; if System Settings already lists
esveo code, remove the entry with **–** first. From then on the grants last
across builds.
`scripts/fork-app.sh remove-signing` goes back to ad-hoc signing.

## Dictation

Dictation is upstream's. Builds before it ran their own Whisper and left its
model (about 550 MB) in `~/.t3/models/whisper/` on the server's machine;
delete that folder to free the space.

## Orchestrator V2 data

The fork runs upstream's Orchestrator V2, which keeps its state in
`~/.t3/userdata/statev2.sqlite`. The first V2 start backs up
`state.sqlite` to `~/.t3/userdata/backups/state-v1-<time>.sqlite` and then
copies it into `statev2.sqlite` once. From then on V2 never writes
`state.sqlite` again.

- Running agents lose their provider session at that first start; switch when
  nothing important is running.
- A pre-V2 build, including the official release below, still reads
  `state.sqlite`: it does not see anything done under V2, and V2 does not see
  what it does. Going back and forth splits the history instead of restoring
  it. To import again from scratch, stop the service and move
  `statev2.sqlite` and its `-wal`/`-shm` files aside (never delete the backup).

## Going back to the release

Both halves have to move together again:

```bash
launchctl bootout "gui/$(id -u)/com.t3tools.t3code.service"
cp ~/.t3/runtime/.fork-launcher-backup/plist.$RELEASE "$PLIST"
cp ~/.t3/runtime/.fork-launcher-backup/service-state.json.$RELEASE ~/.t3/runtime/service-state.json
launchctl bootstrap "gui/$(id -u)" "$PLIST"
```

The release runtime is never removed, so this always has something to return to.
For the app, `scripts/fork-app.sh stop` is enough; the official
`/Applications/T3 Code*.app` is untouched throughout.

## Rebuilding later

`scripts/fork-app.sh prepare`, then the branch in the update menu. It rebuilds
the server too when that changed, and offers the build only once the server is
done; when the server build fails, fix the cause and run `prepare` again.
`scripts/fork-app.sh prepare-server` rebuilds only the server. Both happen on
their own for commits pushed to `origin/fork`. The plist
and the cloud environment variables stay valid and do not need redoing —
unless a rebase brings a `SERVICE_LAUNCHER_PROTOCOL` bump the new runtime
does not support (`SupportedLauncherProtocol` in the same file), in which case
step 4 has to be repeated, because the plist would still name a launcher
speaking the old protocol. A supported bump needs nothing: the update menu's
restart reinstalls the unit and moves the launcher. `prepare-server` notices an
unsupported bump, builds nothing, and records
why in `servers/<branch>.json`; the update menu then marks the branch's server
as blocked and installs only the app, and `logs/fork-watch.log` points here.

## Windows

On Windows only the desktop app runs. It has no service of its own and
connects to a machine that runs one (set up as above, usually a Mac), so steps
3 and 4 do not apply, and `prepare-server` and `restart-service` do not exist
here. `scripts\fork-app.ps1` stands in for `scripts/fork-app.sh`.

Prerequisites: PowerShell 7 (`pwsh`), git, and
[nvm-windows](https://github.com/coreybutler/nvm-windows) with Node 26
installed (`nvm install 26`). The script puts Node 26 first on its own `PATH`,
because nvm-windows' `nvm use` needs admin rights.

```powershell
git clone https://github.com/esveo/t3code.git; cd t3code
npx pnpm@11.10.0 install
pwsh scripts\fork-app.ps1 prepare         # build the desktop app
pwsh scripts\fork-app.ps1 restart <slug>  # launch it; <slug> as `status` prints it
pwsh scripts\fork-app.ps1 shortcut        # Start menu and desktop shortcuts
```

`status`, `delete <slug>`, `start`, `stop` and `watch` work as on macOS, and
the running app's update menu runs the script through `pwsh`, so updates and
the `origin/fork` watch work the same way. The shortcuts run `restart`, which
relaunches the current build.

The root's layout differs in one respect: builds never move. pnpm's
`node_modules` on Windows is made of junctions with absolute targets, so a
moved build breaks. Each build lives in its own `slot-*` directory, and
`current` and `builds\<branch>` are junctions pointing at them. A slot no
junction points at is spare. The next `prepare` reuses its `node_modules` when
the lockfile matches the previous install. If a build with reused dependencies
fails, `prepare` clears them and retries once. One spare stays, the others are
deleted.

The app registers the `t3code://` URL handler (needed for signing in) to
point at `fork-app.ps1 open-url` on every start. Clerk's own registration
points at a bare `electron.exe`, which cannot open the app.

To connect, mint a pairing URL on the service's machine as in
[step 5](#5-connect-the-client) and paste it under Settings → Connections →
Add environment.
