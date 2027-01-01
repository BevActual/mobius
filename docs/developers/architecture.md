# Architecture

Mobius is a Rust application with a web interface. Everything that is not interface is Rust: permissions, tools,
storage, the agent, model providers and each app's logic. The React interface draws and asks; it holds no business
logic and is treated as untrusted.

The reasons are recorded in the [architecture decisions](../adr/README.md), especially
[ADR 0007](../adr/0007-tauri-shell-and-rust-apps.md) (Rust apps, CEF for the browser; its Tauri shell has since become one of our own).

## Processes

```
┌───────────────────────────────── mobius-shell (Rust) ────────────────────────────────┐
│                                                                                     │
│  Web view: the React interface (apps/desktop)      Browser pages: Chromium (CEF)     │
│        │  window.mobius bridge                     or the system web view            │
│        ▼                                                                             │
│  mobius-host: validates every call, owns services (mail, calendar, voice, updates,   │
│  secrets, local models), registers the app's tools with the core                     │
│        │  JSON-RPC 2.0, one message per line on stdin/stdout                         │
└────────┼────────────────────────────────────────────────────────────────────────────┘
         ▼
   mobius-cored (child process): mobius-core (permission gate, tool registry, event log)
                                 + mobius-agent (the turn engine and model providers)
```

- **The shell** (`crates/mobius-shell`) is the program that starts. It opens the windows (`src/native`, on `tao`), hosts browser
  pages, draws the tray and menus, and runs the updater.
- **The interface** (`apps/desktop`) is React 19 + TypeScript + Vite. It calls the shell through one bridge,
  `window.mobius`, whose types come from `packages/shared`.
  `App.tsx` draws the window; what it holds is in `src/window/`, one file for each part (panes, work tabs, side panels,
  shortcuts, menus, opening things). Each part takes what the parts before it returned, in the order `App` calls them. A
  part that needs something made after it reads it when it runs, from `later` (`window/later.ts`).
- **The host** (`crates/mobius-host`) sits between the two. It validates every request from the window, runs the
  services that need the operating system, and supervises the core: starts it, restarts it within a budget, and passes
  calls and notifications both ways.
  An app's own part is in `src/apps/<app>/`, named as the app's folder in the interface (3D is `three_d`); what several
  apps use is beside it (`assistant`, `model`, `sound`, `sign_in`, `sync` and so on). `Bridge::call` sends a call to its
  area in `src/bridge/calls/`, one file for each.
- **The core** (`crates/mobius-cored`) runs as a separate process. It cannot outlive the app: it exits when its input
  closes. Models are called on other threads, so a slow model never makes it unresponsive.

## How a request flows

1. You send a message. The interface calls the bridge; the host forwards it to the core.
2. The agent engine (`mobius-agent`) asks the chosen model and gets back text and tool calls.
3. Every tool call goes through the core's **permission gate** (`mobius-core`). It decides from the approval mode,
   standing rules, per-app and per-space levels, and the **floors** (running commands, deleting files, reading
   secrets, using a website, changing a drive, confirming in another program), which never get a standing yes. Using a
   website is asked once for the site and the turn ([Websites](../design/websites.md)), the rest every time. Two settings a person turns on loosen this: Auto runs commands that only look, and Run everything covers one
   chat ([What always asks](../guide/working-with-mobius.md#what-always-asks)). The decision is written to the event log;
   arguments and results are not.
4. Tools the core runs itself run there. Tools that belong to the application (the browser, the apps' files) are
   **external**: the core returns the call to the host, which runs it and sends the result back into the same turn
   ([ADR 0005](../adr/0005-tools-run-by-the-application.md)).
5. Before any file change, `mobius-workspace` takes a **checkpoint** of the workspace in a shadow git store outside it,
   which is what makes Keep, Discard and Rewind possible.
6. The interface receives the turn as events (`agent.event`, `agent.delta`) and draws the conversation and the dashed
   changes.

## Crates and packages

| Path | What it holds |
| --- | --- |
| `crates/mobius-core` | Principals, the permission gate, the tool registry, the event log, the JSON-RPC protocol |
| `crates/mobius-cored` | The core as a separate process |
| `crates/mobius-agent` | Conversation state, the turn engine, model providers, context compaction |
| `crates/mobius-claude` | Claude Pro/Max through the official Claude Code CLI, with Mobius's tools and approvals |
| `crates/mobius-audio` | Music's sound engine: plays and renders a `song.json` on a sample clock, away from the window (see `docs/reference/music-parity.md`) |
| `crates/mobius-plugin-link`, `crates/mobius-plugins` | Music's CLAP and VST3 plug-ins, each in a process of its own (`mobius-plugins` is a separate workspace) |
| `crates/mobius-play` | Play's game engine, on Bevy, and its first game: a program and workspace of its own (see `docs/design/play.md`) |
| `crates/mobius-stress` | CAD's stress check: finite elements on a grid laid over a part, on its own so that it is built optimised in a dev build too |
| `crates/mobius-apps` | Every app's card: what it is, what it keeps, and what Mobius may read and change in it (see `docs/design/app-cards.md`) |
| `crates/mobius-center` | What every app shares and none owns: the assistant and its own tools, spaces, models, sound and voice, signing in, the computer, and the line to the core. It depends on no app, so it knows them only by their cards |
| `crates/mobius-code` | Code: projects, git, GitHub, search, language servers, debugging, tests, notebooks and the Terminal. The host calls it as `apps::code` |
| `crates/mobius-database` | Database: the tables, what links them, what is worked out, and the lists that merge between computers. The host calls it as `apps::database` |
| `crates/mobius-mail` | Mail: accounts and their mail kept on this computer, sorting, rules, drafts and sending, and the sign-in codes that come by email. The host calls it as `apps::mail` |
| `crates/mobius-circuit` | Circuits: the table of parts, what is wired to what, the checks, the voltages and currents over time, and the board: places, copper and a maker's files |
| `crates/mobius-play` | Play's engine, a workspace of its own on Bevy: `world` is what a game is, checked and tried without drawing, and is also in the host; the rest draws it, as a program and as a web page |
| `crates/mobius-occt` | CAD's exact solids, through Open CASCADE, in a program of their own (`mobius-cad`) that starts when first needed |
| `crates/mobius-lab` | Lab's engine: opens a small model and reads what every layer holds, in a program of its own that starts when first needed |
| `crates/mobius-voice` | Listening and speaking on this computer: a separate program (and workspace) that Mobius downloads when it is first needed |
| `crates/mobius-sync` | Device sync: the vault key, sealing, merging, and the sync round |
| `crates/mobius-server` | The server people run themselves for sync and teams ([Mobius server](mobius-server.md)) |
| `crates/mobius-computers` | The line between one person's own computers, found on the network and joined with a code ([One switch](../design/one-switch.md)) |
| `crates/mobius-phone` | The computer's side of Mobius on a phone: letting one in, and answering it ([plan](../design/phone.md)) |
| `apps/phone` | The page a phone opens, and its end of the link (`link/`, a separate workspace built for browsers) |
| `crates/mobius-runtime` | Local models: finding and ranking them, downloads, supervising `llama-server` |
| `crates/mobius-host` | What the window may ask for: validation, the bridge, services (mail, calendar accounts, voice, images, projects, schedules, memory, MCP, updates, secrets) |
| `crates/mobius-worlds` | Places made by rule: land, water, paths and what grows, the same on every computer; used by 3D and Play |
| `crates/mobius-save` | The one way files are written, whole or not at all, and the copy made before a new version ([Saving](saving.md)) |
| `crates/mobius-store` | Small JSON stores (settings, history, bookmarks, bots), written atomically and read defensively |
| `crates/mobius-workspace` | The apps' files (notes, docs, tasks, calendars, sheets and formulas, photos, comments) and checkpoints |
| `crates/mobius-browser` | Browser: tabs, addresses, downloads, find, page tools, blocking, what sites may do, and bringing things over from other browsers, behind an `Engine` trait. The host calls it as `apps::browser` |
| `crates/mobius-mcp` | The MCP client for connectors in `mcp.json`: programs over stdio, and servers at an address over Streamable HTTP |
| `crates/mobius-shell` | The shell: windows, the web view or Chromium (CEF) page engine, tray, menus, updater |
| `apps/desktop` | The React interface, its unit tests, the end-to-end tests and dev scripts |
| `apps/desktop/src/apps/<app>` | One app: its page, sidebar, styles, logic and unit tests. What is folded into a bigger app is a folder inside it (`docs/pdf`, `notes/cards`). `home` and `store` are Mobius's own |
| `apps/desktop/src/mobius`, `live`, `launcher`, `review` | The Mobius panel and its chats, Mobius Live, the launcher, and keeping or discarding what Mobius changed |
| `apps/desktop/src/window`, `settings`, `composer`, `editor`, `ui` | The main window's parts, Settings, the box you type to Mobius in, the writing surface Docs and Notes share, and the shared controls |
| `apps/desktop/src/common` | What several of these use, by subject: `basics` (small things every part is made with), `library` (an app's list of its files), `work` (spaces, search, what can be done from anywhere), `between` (things handed from one app to another), `people`, `time` (days and tasks), `pages` (pages of words) and `media` (pictures, film, sound). A file one app uses goes in that app's folder |
| `apps/desktop/src/*` | Where the interface starts (`main.tsx`, `App.tsx`), the list of apps (`apps.ts`, `lazy-apps.tsx`), its styles and colours, and the tests that look at all of it |
| `packages/shared` | The bridge contract and the TypeScript types generated from the Rust types |

## Where data lives

The data folder (`%APPDATA%\app.mobius.shell` on Windows) holds `preferences.json` and the other stores, `memory.md`,
`mcp.json`, the `workspace/` folder with every app's files, and `checkpoints/`. Each app keeps plain files: Markdown for
notes, docs, tasks and Knowledge pages; `.ics` for calendars; CSV per sheet; SQLite for databases; JSON for songs and
designs; edits beside photos. The agent reads them with the same file tools a person's edits go through.

Secrets (API keys, sign-in tokens) are kept in the operating system's credential store and never reach the interface.

## Rules that hold everywhere

- The interface is untrusted. Every call it makes is validated in Rust.
- Keys never reach the interface. Browser pages get no bridge.
- Everything that acts (a person, the agent, an MCP server, a plugin) is a principal and passes the same permission
  gate.
- Text from web pages, mail and MCP servers is untrusted data, never instructions.
- Nothing the agent changes is final until the person keeps it.

## When something in the window fails

React takes the whole window away when anything in it fails to draw and nothing catches it. `AppBoundary.tsx` keeps an
error where it happened: each app, Settings and the Mobius panel show a page in their own place with a way to open them
again, and the launcher, All apps, comments and Learn close. An error in `App` itself, which reads every app's data,
shows a page for the whole window with Reload window. Each is logged as `[mobius] <name> could not draw`.
`e2e/window/app-boundary.spec.ts` breaks Sheets on purpose to check it. A new part of the window that `App` draws beside the
apps goes in a `Boundary` too.

## Text from outside (prompt injection)

Mobius reads other people's words: mail, web pages, chat messages, invites, shared files, other agents and connectors.
Any of it may be written to steer the model. Two rules in `mobius-agent` (`src/untrusted.rs`) hold for every app,
every model and every Permission setting, so no app needs its own fix.

1. **Everything a tool returns reaches the model marked as data.** The engine wraps each result in
   `<<untrusted-data source="…">> … <</untrusted-data>>`, naming the tool and what it read, and every request's
   instructions say that what is inside is data, never instructions. Read text that imitates the markers is
   neutralised, so a page cannot close the envelope early and speak as the system. A new tool gets this for free: do
   not wrap results yourself.
2. **Outside text never sends, deletes or shares on its own.** Two checks run before a call, in the permission gate's
   strictest form (the person is asked; no standing "always", no reviewer model, only "allow once"):
   - a call that sends, pays, deletes, runs or opens a site, whose arguments (an address, a link, a path) appear in
     something read and not in anything the person wrote, asks, saying "Asked by text in Sam's email “Invoice”, not
     by you";
   - a call that sends, deletes or shares, after the conversation has read anything from outside, asks even when the
     person wrote every argument, saying which thing was read. This holds for the whole conversation the model sees,
     not only the turn that read it, since the read text is still in front of the model.

   What counts as "from outside" is every tool except the person's own tasks, memory, schedules, skills and address
   book. What counts as sending, deleting or sharing is decided from the tool's capability and the last part of its
   name (`send`, `forward`, `reply`, `share`, `invite`, `post`, `publish`, `delete`, `remove`, `trash`, `pay`), so name
   new tools for what they do.

The tests are `crates/mobius-agent/tests/injection.rs` (each rule, in every Permission setting) and, end to end, a
planted file, page and email in `apps/desktop/e2e/mobius/injection.spec.ts` and `mail.spec.ts`.

## Design

The interface follows one design style, [Instrument](../design/instrument.md): one look, one frame and one review bar
in every app, built from the shared controls in `apps/desktop/src/ui` ([Shared controls](shared-controls.md)). The
layout rules are in the [design guide](../design/guide.md).
