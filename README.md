<div align="center">

<img src="app-icon.svg" alt="Desk" width="112" height="112">

# Desk

**Every agent. One desk.**

A calm macOS workspace for Claude Code, Codex and friends.<br>
Projects, terminals, files, git and chat in one window, and the right account for every project.

[**Download Desk 2.0 for macOS**](https://github.com/s-nish/desk/releases/latest/download/Desk.dmg) · [Release notes](https://github.com/s-nish/desk/releases/tag/v2.0.0) · [Website](https://github.com/s-nish/desk/tree/main/site) · [Report an issue](https://github.com/s-nish/desk/issues)

![macOS 12+](https://img.shields.io/badge/macOS-12%2B-0297DE?style=flat-square&logo=apple&logoColor=white)
![Apple silicon](https://img.shields.io/badge/Apple%20silicon-arm64-0297DE?style=flat-square)
![Tauri 2](https://img.shields.io/badge/Tauri-2-FC734D?style=flat-square&logo=tauri&logoColor=white)
![License: MIT](https://img.shields.io/badge/License-MIT-EAF4F8?style=flat-square)
![Version 2.0](https://img.shields.io/badge/Desk-2.0-FC734D?style=flat-square)
![Sandboxes](https://img.shields.io/badge/Sandboxes-Docker%20·%20Modal%20·%20Vercel-7FEE64?style=flat-square&labelColor=0b0b0d)

<br>

<picture>
  <source media="(prefers-color-scheme: light)" srcset="site/assets/shots/home-light.png">
  <img src="site/assets/shots/home-dark.png" alt="Desk's Home screen: a prompt that starts work in any project, a live crew that needs you, projects with one-click Claude Code, Codex and Shell sessions, recent conversations, and usage rings in the sidebar." width="100%">
</picture>

<sub>The screenshot follows your GitHub theme. Switch between light and dark to see both.</sub>

</div>

<br>

## Runs the agents you already use

<table>
  <tr>
    <td align="center" width="12%"><img src=".github/assets/claude.svg" width="48" alt=""><br><sub><b>Claude Code</b></sub></td>
    <td align="center" width="12%"><img src=".github/assets/codex.svg" width="48" alt=""><br><sub><b>Codex</b></sub></td>
    <td align="center" width="12%"><img src=".github/assets/gemini.svg" width="48" alt=""><br><sub><b>Gemini CLI</b></sub></td>
    <td align="center" width="12%"><img src=".github/assets/cursor.svg" width="48" alt=""><br><sub><b>Cursor Agent</b></sub></td>
    <td align="center" width="12%"><img src=".github/assets/grok.svg" width="48" alt=""><br><sub><b>Grok</b></sub></td>
    <td align="center" width="12%"><img src=".github/assets/opencode.svg" width="48" alt=""><br><sub><b>OpenCode</b></sub></td>
    <td align="center" width="12%"><img src=".github/assets/fx.svg" width="48" alt=""><br><sub><b>fx</b></sub></td>
    <td align="center" width="12%"><img src=".github/assets/github.svg" width="48" alt=""><br><sub><b>GitHub</b></sub></td>
  </tr>
</table>

Desk runs the command-line tools you already have installed and signed in. It never stores or sends your tokens, unless you paste one into Settings ▸ Sandboxes so an agent can sign in inside a sandbox; that token is kept in a file only you can read and goes only to that sandbox.

## New in 2.0: say hi to your crew

<p align="center">
  <img src="site/assets/shots/crew.png" alt="A crew at work in Desk: the lead's chat, the saved crew in the sidebar and the Crew panel with its timeline." width="100%">
  <br><sub>The lead's chat in the middle, the crew in the sidebar, and the Crew panel on the right.</sub>
</p>

<table>
  <tr>
    <td width="46%"><img src="site/assets/shots/crew-timeline.png" alt="The crew timeline: the lead's turns on top, then Mochi, Biscuit and Pixel as bars over 14 minutes, with Pixel waiting on you."></td>
    <td>
      <h3>Watch the crew work</h3>
      <p>Every message you send the lead starts a <b>run</b> on the timeline: the lead's turns on top, each member on its own row, time running left to right.</p>
      <ul>
        <li>Bars show who's <b>working</b>, <b>done</b> or <b>waiting on you</b></li>
        <li>Diamonds mark follow-ups the lead sent a member</li>
        <li>Hover a bar for its task and timing; click to peek at that member's chat</li>
        <li>Zoom in and out; long quiet gaps are squeezed so a whole afternoon fits</li>
      </ul>
    </td>
  </tr>
</table>

|  |  |
| --- | --- |
| 🧑‍✈️ **Crews** | One agent leads a whole crew. Tell the lead what you want: it plans the work, shares it out to Claude Code, Codex and friends, and reports back. Each member gets its own worktree, or they share one folder. Press <kbd>⇧</kbd> <kbd>⌘</kbd> <kbd>D</kbd> to start one. |
| 🐾 **Pixel pals** | Twelve original pixel characters (a cat, pup, bunny, fox and more) give every crew a face. |
| 🏠 **A new Home** | Type what you want, pick the project and agent, and press <kbd>Enter</kbd> to start. Agents that are working or waiting on you sit right under it, with projects and recent conversations below. |
| 𝕏 **Your X feed, beside your work** | The X button next to the browser button opens your feed in a side panel. Sign in once, with Google or Apple too, and you stay signed in. |
| 🎄 **Christmas and New Year** | Falling snow, string lights and Santa's sleigh and reindeer skiing along the chat box. At midnight, fireworks over the harbor and above every message you send. |
| ☁️ **Vercel Sandbox** | A fourth sandbox, next to Docker, Docker Cloud and Modal. Its disk is saved when it stops. |
| ⚡ **fx joins Desk** | Run fx, the small open coding agent from Vercel Labs, in chats and terminals. |
| ✨ **Clearer tabs, permissions that stick** | Every tab shows its agent and account. New chats start with the permission you last chose, and the crew follows the lead's. |

See the [full changelog](site/changelog.html).

## Also in Desk

| | |
| --- | --- |
| **Every agent, in the notch** | Working and waiting agents sit beside the camera. Hover to see them all, allow or deny a request, or reply without switching windows. Turn it on in **Settings ▸ Notch**. |
| **Answer from your phone** | Pair your phone once with a QR code in **Settings ▸ Phone**. It reaches Desk over your own Tailscale tailnet (`tailscale serve`), never the open internet, and can see every open chat and agent tab, then allow, deny, reply and stop. Desk itself only listens on `127.0.0.1`. |
| **Sandboxes on Modal** | Run a chat in a **[Modal](https://modal.com)** cloud sandbox, Docker Cloud, or an isolated Docker container on this Mac. Desk syncs the project in and out, forwards dev-server ports to `localhost`, and stops sandboxes that sit idle. Set them up in **Settings ▸ Sandboxes**. |
| **More than one window** | <kbd>⌘</kbd> <kbd>⇧</kbd> <kbd>N</kbd> opens another Desk window with its own projects and tabs. Settings, accounts and sandboxes stay in step, and windows reopen where you left them. |

## Highlights

|  |  |
| --- | --- |
| **The right account, every time** | Pick a Claude Code, Codex and GitHub account per project. Every tab opens already signed in as the right you. |
| **Terminal or chat** | Run agents in real terminals, or as a conversation with attachments, permission modes and a worktree per chat. |
| **Files beside the session** | Browse and edit with syntax highlighting. Preview images, PDFs and CSV. Unsaved buffers survive a restart. |
| **Review before you ship** | Stage, commit and open pull requests. Comment on a diff line and send it to the agent. Desk never pushes on its own. |
| **A browser for your dev server** | Dock it next to the agent. Design mode picks an element and hands it over as context. |
| **Limits at a glance** | Usage rings for every account: blue, cantaloupe from 80%, red at the limit. |
| **Quit without fear** | Open files, unsaved buffers, splits and tab order all come back. |

## Tour

<table>
  <tr>
    <td width="50%"><img src="site/assets/shots/terminal-history.png" alt="Claude Code in a Desk terminal with the project's conversation history"><br><sub><b>Terminals and history.</b> Every past conversation, one click away.</sub></td>
    <td width="50%"><img src="site/assets/shots/terminal-files.png" alt="Codex in a Desk terminal beside the file tree"><br><sub><b>Files.</b> The tree and editor stay next to the session.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="site/assets/shots/terminal-git.png" alt="Desk's source control panel beside a running agent"><br><sub><b>Git.</b> Review, commit and open PRs with the project's GitHub account.</sub></td>
    <td width="50%"><img src="site/assets/shots/chat-browser.png" alt="A Codex chat with a docked browser pane"><br><sub><b>Chat and browser.</b> A conversation view with a browser docked beside it.</sub></td>
  </tr>
</table>

## Make it yours

<table>
  <tr>
    <td width="50%"><img src="site/assets/shots/settings-appearance.png" alt="Appearance settings with theme previews"><br><sub><b>Appearance.</b> 31 app themes, dark and light.</sub></td>
    <td width="50%"><img src="site/assets/shots/settings-terminal.png" alt="Terminal settings with colour palettes"><br><sub><b>Terminal.</b> 18 palettes with a live preview.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="site/assets/shots/settings-editor.png" alt="Editor settings with syntax colour themes"><br><sub><b>Editor.</b> Syntax colours, previewed per language.</sub></td>
    <td width="50%"><img src="site/assets/shots/settings-accounts.png" alt="Accounts settings listing every supported tool"><br><sub><b>Accounts.</b> Seven tools, as many accounts as you need.</sub></td>
  </tr>
</table>

Desk opens in **Electric**: Midnight `#02070A`, Electric Blue `#0297DE` and a touch of Cantaloupe `#FC734D`, with serif headings, pill buttons and an animated pixel-wave backdrop on Home. Ten themes have **pixel backdrops**, including Electric, Ember, Aurora and the seasonal **Christmas** and **New Year**, which add snow, Santa's sleigh and fireworks to the chat box. Turn the animation off from the sidebar or **Settings ▸ Appearance**. It always stays still when Reduce motion is on.

## Install

**From Terminal:**

```sh
curl -fL https://github.com/s-nish/desk/releases/latest/download/Desk.dmg -o ~/Downloads/Desk.dmg && open ~/Downloads/Desk.dmg
```

**Or by hand:** download [**Desk.dmg**](https://github.com/s-nish/desk/releases/latest/download/Desk.dmg) from the latest release.

Then drag Desk to Applications, and install and sign in to the agents you use, such as `claude` or `codex`. Desk picks them up on launch.

> [!TIP]
> Desk isn't notarized yet. If you downloaded it in a browser, macOS asks on first launch: open **System Settings ▸ Privacy & Security** and choose **Open Anyway**. The Terminal command above skips that prompt.

> [!NOTE]
> The release is built for Apple silicon. On an Intel Mac, [build from source](#develop).

## How accounts work

An account is a config folder. Desk sets the right folder for every terminal and chat it opens.

| Tool        | Variable            | Default folder | Extra accounts            |
| ----------- | ------------------- | -------------- | ------------------------- |
| Claude Code | `CLAUDE_CONFIG_DIR` | `~/.claude`    | `~/.claude-<name>`        |
| Codex       | `CODEX_HOME`        | `~/.codex`     | `~/.codex-<name>`         |
| GitHub      | `GH_CONFIG_DIR`     | `~/.config/gh` | `~/.config/gh-<name>`     |

Desk finds existing folders on launch. **Add account** creates a new folder and runs the tool's own sign-in inside it. To show which email is signed in, Desk reads that one field locally: `oauthAccount.emailAddress` from `.claude.json`, and only the `email` claim from Codex's `auth.json`.

> [!IMPORTANT]
> **Pull requests are untrusted code.** When you check out or review someone else's pull request, Desk asks first and marks the worktree untrusted. Agents there start without the branch's own settings, hooks and MCP servers (`--setting-sources user --strict-mcp-config`), in plan mode for Claude Code and a read-only sandbox for Codex.

## Shortcuts

| Keys            | Action                         | Keys            | Action                        |
| --------------- | ------------------------------ | --------------- | ----------------------------- |
| <kbd>⌘</kbd> <kbd>⇧</kbd> <kbd>P</kbd> | Command palette | <kbd>⌘</kbd> <kbd>P</kbd> | Open file in project |
| <kbd>⌘</kbd> <kbd>⇧</kbd> <kbd>F</kbd> | Search and replace | <kbd>⌘</kbd> <kbd>O</kbd> | Add project folder |
| <kbd>⌘</kbd> <kbd>\\</kbd> | Toggle split panes | <kbd>⌘</kbd> <kbd>B</kbd> / <kbd>⌘</kbd> <kbd>⇧</kbd> <kbd>B</kbd> | Toggle projects / files |
| <kbd>⌘</kbd> <kbd>T</kbd> | New Claude Code tab | <kbd>⌘</kbd> <kbd>K</kbd> | Clear terminal |
| <kbd>⌘</kbd> <kbd>W</kbd> | Close tab | <kbd>⌘</kbd> <kbd>1</kbd>–<kbd>9</kbd> | Switch tabs |
| <kbd>⌘</kbd> <kbd>S</kbd> | Save file | <kbd>⌥</kbd> <kbd>⌘</kbd> <kbd>↑</kbd> / <kbd>↓</kbd> | Switch projects |
| <kbd>⌘</kbd> <kbd>,</kbd> | Settings | <kbd>⇧</kbd> <kbd>Enter</kbd> | Newline in Claude Code / Codex |
| <kbd>⌘</kbd> <kbd>⇧</kbd> <kbd>N</kbd> | New window | <kbd>⌥</kbd> <kbd>⌘</kbd> <kbd>N</kbd> | New SSH connection |

Drop folders on the window to add projects. Drop files on a terminal to paste their paths.

<details>
<summary><b>More details</b>: workspace, terminal, editor and appearance</summary>

<br>

**Workspace**

- **Home** appears whenever nothing is open: a prompt that starts a chat in any project, live agents and crews, every project with one-click Claude Code, Codex and Shell sessions, plus recent conversations.
- **Recovery** restores open files, unsaved buffers, tab selection and split layout. Changed files on disk show a conflict before overwrite. Terminal tabs restore as restart cards.
- **Tab order:** drag tabs to reorder, or focus one and use <kbd>⌥</kbd> <kbd>⇧</kbd> <kbd>←</kbd> / <kbd>→</kbd>. <kbd>Esc</kbd> cancels a drag.
- **Split panes:** click a pane to target it, drag the divider or use its arrow keys to resize.
- **Source control** covers the repository root, including when the project is a subfolder. Unsaved editor buffers are not included in commits.
- **Project search** respects ignore files and skips binary files and build folders. Replace previews every change and skips dirty buffers.

**Terminal**

- 12 original palettes plus 6 neutral ones, individual colour overrides and smooth scrolling. Text contrast is corrected to 7:1 where xterm supports it.
- 20,000 lines of history. Incoming output never moves you to the bottom; use **Latest output** or <kbd>⇧</kbd> <kbd>End</kbd> to return.

**Editor**

- Eight file colour themes: Match Desk, VS Code Dark, GitHub Dark, Dracula, Nord, GitHub Light, Solarized Light and Monochrome.
- Syntax highlighting follows filenames, with lazy-loaded support for many languages.

**Appearance**

- 31 themes, or match your system. Comfortable or compact spacing, panel visibility and optional account colours.
- Preferences are saved on this Mac.

</details>

## Develop

Requires Rust ([rustup](https://rustup.rs)) and Node 20+.

```sh
npm install
npm run tauri dev           # live-reloading dev build
npm run tauri build         # release Desk.app and .dmg in src-tauri/target/release/bundle
cd src-tauri && cargo test  # backend tests
```

| Path | What lives there |
| --- | --- |
| `src-tauri/src` | Rust backend: `pty.rs` terminals, `accounts.rs` account discovery, `files.rs` tree and editor I/O, `gh.rs` GitHub |
| `src` | React UI. `terminals.ts` and `editors.ts` keep xterm.js and CodeMirror alive outside React, so sessions survive tab and project switches |
| `site` | The landing page: plain HTML, CSS and JS |

App state is saved to `~/Library/Application Support/Desk/state.json`.

<details>
<summary><b>Validation</b></summary>

<br>

```sh
npm run build
npm run test:backend
npm run dev -- --host 127.0.0.1 --port 1421
# In another terminal (uses an installed Chrome, isolated data, mocked IPC):
npm run test:ui
npm run test:appearance
```

Set `CHROME_PATH` to use a different Chrome, or `DESK_TEST_URL` for a different dev-server address. The UI smoke test covers restoration, split panes, search and replace, Git controls, the command palette and quit-time persistence. Appearance checks cover theme contrast, system theme changes, terminal palettes, scrollback and alternate-screen navigation.

</details>

## License

[MIT](LICENSE)

<sub>Claude, Codex, Gemini, Cursor, Grok, OpenCode, fx and GitHub are trademarks of their owners. Desk is independent and not affiliated with them. Logos from [Lobe Icons](https://lobehub.com/icons) (MIT).</sub>
