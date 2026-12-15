<p align="center">
  <img src="assets/fork/esveo-code-macos-icon.svg" width="112" alt="esveo code icon">
</p>

<h1 align="center">esveo code</h1>

<p align="center">
  esveo's fork of <a href="https://github.com/pingdotgg/t3code">T3 Code</a>, the agent harness for Claude Code, Codex and more.
</p>

Works with your subscriptions on Claude Code, Codex, Cursor, Grok Build, OpenCode, Google Antigravity, Kiro, Pi, Muse Code, fx, and any ACP agent. If they're set up on your computer, esveo code can control them.

<p align="center">
  <a href="#getting-started">Getting started</a> ·
  <a href="#features">Features</a> ·
  <a href="docs/fork/changelog.md">Changelog</a> ·
  <a href="https://github.com/pingdotgg/t3code">Upstream</a>
</p>

## Getting started

Setting up the app, the server and your clients is described in [docs/fork/setup.md](docs/fork/setup.md).

## Features

> [!WARNING]
> esveo code currently supports Codex, Claude, Cursor, Grok Build, OpenCode, Antigravity, Kiro, Pi, Muse Code, fx, and ACP agents. Install and authenticate at least one provider before use:
>
> - Codex: install [Codex CLI](https://developers.openai.com/codex/cli) and run `codex login`
> - Claude: install [Claude Code](https://claude.com/product/claude-code) and run `claude auth login`
> - Cursor: install [Cursor CLI](https://cursor.com/cli) and run `agent login`
> - Grok Build: install [Grok Build CLI](https://x.ai/cli) and run `grok login`
> - OpenCode: install [OpenCode](https://opencode.ai) and run `opencode auth login`
> - Antigravity: enable it in Settings, then use **Install Antigravity** and **Sign in with Google**. No CLI is required.
> - Kiro, Pi, and Muse Code: follow the provider instructions in [the setup docs](./docs/user/install.md#providers).
> - fx: install [fx](https://fx.sh) and run `fx login` on the machine running the esveo code server ([setup guide](./docs/user/providers-fx.md))
> - ACP agents: add one from the registry or configure a local command in Settings ([setup guide](./docs/user/providers-acp.md)).

### Split view

Drag a thread next to the one you have open.

<p align="center">
  <img src="docs/fork/media/split-view.gif" alt="Dragging a second thread from the sidebar onto the right half of the chat" width="100%">
</p>

### Git graph

The repository's commit graph in the side panel. Click a commit to see its diff, or <kbd>⌘</kbd>-click a second one to diff the range.

<p align="center">
  <img src="docs/fork/media/git-graph.webp" alt="The git graph with a range diff between two commits" width="100%">
</p>

### Context, cost and cache

The composer shows context usage, the thread's cost and how long the prompt cache stays warm.

<table>
  <tr>
    <td width="33%"><img src="docs/fork/media/usage-context.webp" alt="Context tab of the usage popover"></td>
    <td width="33%"><img src="docs/fork/media/usage-cost.webp" alt="Cost tab of the usage popover"></td>
    <td width="33%"><img src="docs/fork/media/prompt-cache.webp" alt="Prompt cache timer tooltip"></td>
  </tr>
</table>

### Subagent chats

Every subagent opens as its own thread, live while it runs. From there you can send it a message through the main agent, and stop a Claude subagent.

### Thread orchestration

A coordinator thread starts child threads, waits for them and collects their results. Existing threads can be moved under a coordinator, to another one, or released again. To let it start and reach threads in other projects too, turn on Cross-project threads in Settings → Threads.

<p align="center">
  <img src="docs/fork/media/orchestration.gif" alt="A coordinator starts three child threads across three projects" width="100%">
</p>

### Agent stage

Watch every agent move between thinking, reading, editing, terminal and subagents.

<p align="center">
  <img src="docs/fork/media/agent-stage.gif" alt="The agent stage with several threads at work" width="100%">
</p>

### Thought trail

Read back the thinking behind any answer.

<p align="center">
  <img src="docs/fork/media/thinking-trail.webp" alt="The thought trail under an answer" width="80%">
</p>

### Voice calls

Talk to the open thread instead of typing. GPT-Live holds the conversation on your Codex ChatGPT login, hands the work to the thread's agent and reads the result back. Turn it on under Settings → Voice → Voice calls; while it is off, nothing of it runs and agents don't get its `voice_say` tool.

### esveo themes

_esveo_ and _esveo Midnight_, each in light and dark.

<p align="center">
  <img src="docs/fork/media/themes.webp" alt="esveo Midnight in dark and light" width="100%">
</p>

### And more

- A Notes tab in the right panel for notes and todos per thread, per project and globally: capture with <kbd>⌥</kbd><kbd>⌘</kbd><kbd>K</kbd>, drag to sort or tick off, and insert a note into the composer in one click.
- Notion pages in the right panel: a Notion link in the chat opens the page read-only, with its properties, content and relations, once a Notion integration secret is stored under Settings → Source Control.
- An Instructions tab in the right panel to read and edit the `CLAUDE.md` or `AGENTS.md` your Claude or Codex agent reads, for the thread's checkout or globally.
- Runs on upstream's Orchestrator V2 ahead of upstream's own release: fork a thread from any answer, switch provider mid-thread, attach threads as context, scheduled tasks, and usage limits that resume by themselves. Your chats are backed up before the one-time move to it.
- Threads, subagents and workflows survive a server restart.
- Two-line thread cards, grouped by project.
- Prompts lost to an early interrupt carry over to the next turn.

## License

The source code is licensed under the [MIT License](./LICENSE). esveo code is an unofficial fork, not affiliated with or endorsed by T3 Tools, Inc.; the T3 Code name and branding are covered by [TRADEMARK.md](./TRADEMARK.md).
