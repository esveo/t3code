# esveo's fork

**This checkout is not the T3 Code project itself but esveo's fork of
`pingdotgg/t3code`.** Everyone at esveo can use it and work on it; Paul
maintains it. It adds the features esveo wants (for example the agent stage in
`apps/web/src/components/agentStage/`) on top of upstream, which is merged in
every week. `AGENTS.md` is upstream's guide for its maintainers; follow it for
code and architecture, but these rules win wherever they differ.

**The app this fork builds is called "esveo code".** Use that name in replies,
issues, board items, the changelog and docs. "T3 Code" means upstream only,
even though `AGENTS.md`, the repo and its paths say `t3code`.

"The user" below is the esveo colleague you work for. Everyone runs the fork
the same way, so the rules about the `fork` branch, the board, the changelog,
the prebuilt app and the background service apply to each of them alike.

**Not working for someone at esveo?** The repository is public. In a clone
whose user has no push access to `github.com/esveo/t3code`, never create
issues, board items, pull requests or comments there unless that person asks,
and follow [docs/fork/setup.md](docs/fork/setup.md) to run the fork. The code
rules (staying mergeable with upstream, scoped checks, Node 26) apply
everywhere.

- Remotes: `origin` = `github.com/esveo/t3code` (public), `upstream` =
  `github.com/pingdotgg/t3code` (read-only; pushing is disabled). `gh` defaults
  to the fork. Never open issues, PRs, discussions, or comments on `upstream`,
  and never push there.
- Upstream's maintainer workflows do not apply: no releases, version bumps,
  changelogs, triage, PR evidence uploads, or CI babysitting. Commit on a
  feature branch; open a PR on the fork only when the user asks.
- The user runs the fork's desktop app from prebuilt slots in
  `$T3CODE_FORK_APP_ROOT`, by default `~/Documents/private/t3code-app` (see
  `scripts/fork-app.sh`), and switches builds themselves. Paths below that
  start with `~/Documents/private/t3code-app` mean that root.
- On Windows, `scripts\fork-app.ps1` (PowerShell 7) stands in for
  `scripts/fork-app.sh` with the same app commands; everything said below
  about one applies to the other. The Windows app has no service of its own,
  so it has no server commands. See
  [docs/fork/setup.md](docs/fork/setup.md#windows).
- Setting all of this up from a fresh checkout — app, server, service launcher,
  cloud config, client pairing — is written down in
  [docs/fork/setup.md](docs/fork/setup.md). Keep it accurate when the setup
  changes; it is the only place that records the traps.

## The `fork` branch

`fork` is what everyone at esveo runs: each colleague's app picks it up on its
own (see [Staying current with `fork`](#staying-current-with-fork)).
Everything that should go live is merged into it, and nothing else: feature
work happens on its own branch, so several features can be in flight without
disturbing the build people work in all day.

- Build features on a branch of their own, off `fork`. Never commit to `fork`
  directly, and never to `main`.
- A feature is live when it is merged into `fork` and a build prepared from
  `fork` (see below). Merge, do not rebase `fork` onto anything: its history is
  the record of what everyone has been running.
- Only merge a feature the user asked to go live. Ask when in doubt — an
  unfinished branch in `fork` is a broken app for everyone at esveo.
- Upstream reaches `fork` by itself: every Monday at 06:00
  `fork-upstream-sync.yml` merges upstream (see below), lets the Copilot CLI
  resolve conflicts and fix what broke, and lands the result as a PR it merges
  itself once typecheck, the related tests and its checks against dropped fork
  code are green. Copilot gets up to three sessions per run, each starting
  from the red checks of the one before. A sync still red after that stays
  open as a draft that mentions Paul, the maintainer, and a new run starts
  right away that continues from that PR's branch instead of starting over,
  then closes it, up to three runs per sync: fixes pushed to a red sync PR
  carry over, and the next Monday's run continues it too. Run it by hand from
  the Actions tab (`fresh` ignores an open sync PR, `dry_run` opens no PR); an
  older upstream commit as `upstream_ref` merges a large backlog in stages.
  Rebase feature branches onto `fork` to pick upstream up.
- The fork runs upstream's Orchestrator V2 (`orchestration-v2/`). Build fork
  features on it; the V1 orchestration is gone.

## Staying mergeable with upstream

Upstream keeps moving and gets rebased in regularly. Every line this fork adds
to a file upstream also edits is a conflict someone resolves by hand later, so
write changes with that merge in mind, not just with the current diff in mind.

- Prefer a new file over editing an existing one. A fork-only component, hook,
  or module costs nothing at merge time; twenty lines spread through an
  upstream file cost a conflict every time upstream touches it.
- A fork feature in the web app gets its own folder under
  `apps/web/src/components/<feature>/` holding its views, logic, tests and
  store (`agentStage/`, `gitGraph/`, `split/`). Only its mount points live in
  upstream folders.
- A fork feature's settings sit where their topic belongs (Appearance,
  General, …), as the fork's own small components mounted with one line in
  upstream's panels. Each row takes its `id` and title from
  `esveoSearchableSetting` (`apps/web/src/components/esveoSettings/`), which
  adds the esveo badge, and its search item sets `fork: true`, so searching
  "esveo" (or clicking a badge) lists every fork setting.
- When an upstream file has to change, make the edit as small and as local as
  possible: one import plus one call site beats an inline block, and a wrapper
  around upstream's code beats a rewrite of it.
- Translations of fork texts live in `apps/web/src/i18n/fork` and
  `apps/mobile/src/i18n/fork`. Update them with `vp run i18n:generate:fork` from
  the repo root, not with `i18n:generate` in the web or mobile app: that writes
  them into upstream's catalogs, which must stay identical to upstream's.
- Do not reformat, rename, or tidy upstream code along the way. Unrelated churn
  in an upstream file is pure merge cost.
- Keep the fork's parts recognizable, so a conflict is quick to resolve: group
  the change in one place instead of sprinkling it, and give it a name that
  makes clear it belongs to the fork.
- Mention in the handover when a change had to touch upstream files in a way
  that will likely conflict, so the next rebase is not a surprise.

## The board

Work on the fork is tracked on the project board
[esveo/projects/3](https://github.com/orgs/esveo/projects/3/views/1). Every
item is an issue in `esveo/t3code`, with the status `Ideen`, `In Arbeit` or
`Done`. Keep it current as you work, without being asked:

- **Starting a feature or fix:** first search the board for an issue that
  already covers the same problem or feature, not just the same title
  (`gh issue list -R esveo/t3code --state all --search "<keywords>"`).
  - In `Ideen`: take that issue instead of creating a new one.
  - In `In Arbeit`: find out who started it (see below). If it was not the
    user, stop and warn the user before working on it, naming that person.
    If it was the user, continue.
  - None found: create one (German title, a sentence or two of body, like
    the existing ones) and add it to the board.

  Then set it to `In Arbeit` and assign it to the user
  (`gh issue edit <N> -R esveo/t3code --add-assignee @me`), so the next agent
  sees who works on it. Who started an issue: its assignees; failing that,
  the actor of the issue's last status change (only recorded for changes made
  in the web UI, not via `gh project item-edit`); failing that, whoever added
  it to the board. The user is `gh api user --jq .login`.

- **Before a larger feature:** check whether upstream already builds it or
  something close. Look at upstream's open pull requests
  (`gh pr list -R pingdotgg/t3code --search "<keywords>"`), its branches
  (`git fetch upstream && git branch -r | grep upstream`), and recent
  `upstream/main`. Reading is fine; the rule against writing to upstream
  still holds. Note in the issue what you found and how the idea differs.
  If upstream builds the same thing, build on it or wait; if it builds
  part of it, keep the fork's work to the difference.
- **Feature live:** once it is merged into `fork`, set it to `Done` and close
  the issue. A build prepared from a feature branch alone is not done.
- **Abandoned or paused:** move it back to `Ideen` with a comment on the issue
  saying why and which branch holds the work.
- **Ideas on the side:** when the user mentions something for later, add it as
  an issue in `Ideen` instead of losing it.
- The board is shared by everyone at esveo. Touch only the items of your own
  work, and only the primary agent updates the board, not its subagents. Name the issue in the handover.

```bash
# Create an issue and put it on the board (prints the item id)
gh issue create -R esveo/t3code --title "…" --body "…"
gh project item-add 3 --owner esveo --url <issue url> --format json --jq .id
# Item id of an existing issue
gh project item-list 3 --owner esveo --format json \
  --jq '.items[] | select(.content.number == <N>) | .id'
# Who started an issue: assignees, board item creator, status changes
gh api graphql -f query='query{repository(owner:"esveo",name:"t3code"){issue(number:<N>){
  assignees(first:5){nodes{login}} projectItems(first:5){nodes{creator{login}}}
  timelineItems(last:5,itemTypes:[PROJECT_V2_ITEM_STATUS_CHANGED_EVENT]){nodes{
  ... on ProjectV2ItemStatusChangedEvent{actor{login} status createdAt}}}}}}'
# Set the status: Ideen 8bc1201f, In Arbeit 312ea0df, Done 02ced7e8
gh project item-edit --project-id PVT_kwDOAmJGXc4BkTTD --id <item id> \
  --field-id PVTSSF_lADOAmJGXc4BkTTDzhjEWVE --single-select-option-id <option>
```

## Finishing a feature

The user runs the fork's desktop app as a prebuilt build and switches to a new
one with the app's update menu. Your job ends with that build prepared.

1. Commit your work on its feature branch (or leave it uncommitted if the user
   prefers; `prepare` includes uncommitted changes of the checkout it runs in).
2. When the feature should go live, list it in
   [docs/fork/changelog.md](docs/fork/changelog.md) first: a separate
   last commit on the feature branch (after any rebase, so the hashes stay)
   that adds one bullet at the top of its section (New features, Changes or
   Fixes): a bold label of two to four words, a colon and one short phrase,
   naming its shortcut or the setting that turns it on, if it has one,
   then the commits as links (`[abc1234](https://github.com/esveo/t3code/commit/<full sha>)`).
   Start it with `` `upstream` `` when it takes over or builds on upstream's
   own work. A fix to a feature already listed adds its commit to that
   feature's bullet instead of a new one. A new main feature
   also gets a short section under Features in the README, with a screenshot or
   GIF from demo threads (media in `docs/fork/media/`).
3. Merge the feature into `fork` and prepare from there. Work the user has not
   asked to ship stays on its branch, and `prepare` from that branch is fine
   for trying it out — just say which branch the prepared build came from.
4. Run `scripts/fork-app.sh prepare` from the checkout or worktree that holds
   what should be built. It builds the app, then the branch's server when
   anything the server is built from changed, including uncommitted changes,
   and only then puts the build into
   `~/Documents/private/t3code-app/builds/<branch>`, replacing that branch's
   older build and touching neither the running app nor other branches'
   builds. The service keeps running; the update menu offers the switch. It
   takes one to two minutes, more when the server is rebuilt. If it fails,
   also on the server, the build is not offered: fix the cause and run it
   again.
5. Update the feature's board item (see [The board](#the-board)).
6. End with a short message: what changed, branch and commit, what you
   verified, and that the build is prepared, so the update menu offers it
   under its branch.

### Staying current with `fork`

While the app runs, it runs `scripts/fork-app.sh watch` every minute: that
fetches `origin/fork` and, when the branch moved, prepares the new commit
into the `fork` slot, just like `prepare`: the app, and the server when
anything it is built from changed. The app's update menu then offers
the branch in one click: it restarts the service on the new server and the
app side by side, and running threads, subagents and workflows continue after
the service restart. The log is
`~/Documents/private/t3code-app/logs/fork-watch.log`.

It builds from its own detached worktree in
`~/Documents/private/t3code-app/source`, never from a working checkout, so
uncommitted work is neither built nor disturbed. It prepares only — switching
stays the user's click, for the app and for the service alike. Every branch
has a slot of its own, so a build prepared from a feature branch stays on
offer until the user installs it or deletes it from the menu.

- **Never run `scripts/fork-app.sh restart`, `restart-service`, `start`, or
  `stop`**, never run
  `vp run start:desktop`, and never kill the app's Electron processes. The user
  decides when to switch.
- A branch holds one waiting build; a later `prepare` from the same branch
  replaces it. Builds of other branches are never touched.

## Other rules

- Never stop, restart, update, or reconfigure the `t3` background service
  (`t3 service …`, `t3 update`, its LaunchAgent plist). It hosts every running
  agent. Never quit or replace `/Applications/T3 Code (Alpha).app`.
- Do not start `vp run dev`, `dev:desktop`, or a server against `~/.t3`. For
  isolated UI experiments follow the `test-t3-app` skill with its own
  `--home-dir`, and stop what you started before you finish.
- Use Node 26 (`nvm use 26`) for every command, including `git commit`: the
  pre-commit hook fails under the shell's default Node 20.
- Scope checks to what you touched: typecheck with
  `npx effect-tsgo vp lint --type-check-only` (the whole repo in under a
  minute; packages have no typecheck script), run the touched specs with
  `npx vp test run <files>`, and `npx vp lint <files>`. The prepare hook
  rewrites `pnpm-lock.yaml`; restore it with `git checkout pnpm-lock.yaml`
  unless dependencies really changed.
- Commit on a feature branch, never on `fork` or `main`. A worktree needs its
  own `npx pnpm@11.10.0 install` first.
