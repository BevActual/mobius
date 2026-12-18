# Settings and launcher round (December 2026)

Andrew, 18 December 2026: Settings only covers a few apps, and the rest needs organising and refining. The launcher should
compete with Raycast, and Raycast Agents has just come out.

## What Raycast has now

- **Raycast Agents** (17 December 2026) is a separate Mac app, not part of the launcher. You give it a task. It runs on
  your own Claude or ChatGPT subscription (it drives the `claude` CLI and `codex app-server`). A code task gets a git
  worktree of its own and ends in a diff to review, with follow-ups: commit, open a PR, fix CI, resolve conflicts,
  merge. It can use the browser, the screen, and Raycast's own clipboard, snippets, quicklinks and extensions through
  Raycast's MCP server. Tasks can run for hours, and threads can be shared with a team. It is free, with paid cloud
  agents to come. Windows support is "soon".
- **The launcher on Windows**, 2.9 to 2.18: widgets above the results (schedule, now playing, notes, AI usage), a
  calculator that also does dates, units, money and tips, a local MCP server with one-click setup for Claude, Codex and
  Cursor, Browser Use, dictation, Send window or element to AI, fallback commands you can edit, and suggested hotkeys.

Mobius already has most of the base launcher: quick answers, quicklinks, snippets, clipboard history, aliases and keys,
the computer's own apps and files, inline Ask, AI commands on the selection, saved commands, the Ctrl+Space window, and
an MCP server (`crates/mobius-mcp/src/server.rs`). Claude through the CLI is in `crates/mobius-claude`.

## Settings today

21 sections. Only Browser, Mail, Calendar, Contacts and Messages have pages of their own, and four of those only list
accounts. Each app's real options live in menus, toolbars and dialogs, where search can't find them: Calendar's week
start and time zone, Docs' page setup and font, Notes' sort, Code's editor switches, Reader's look, Photo's export,
Music's export format and count-in, PDF's signature, Passwords' lock time, Cards' new cards per day, and more. Mail's
signature has no searchable row. Some defaults are fixed in code and should be choices: Mail's undo-send time, Docs'
font, Calendar's first view, the birthday reminder time, and Cards' retention.

## The plan

Settings:

1. **Groups.** Mobius (General, Appearance, Notifications, Keyboard, Launcher, Conversations, Schedules), Models and AI
   (Models, Gateways, Usage, Memory), Apps (one page per installed app), Connections (Accounts, Sync, Store), Privacy
   and safety (Approvals, Privacy), and System (Advanced, About).
2. **A page for every app.** Each page shows the app's own options, its accounts, what Mobius may do in it (the
   per-app permission from Approvals), and where it keeps its files. The options are shown from where they already
   live, so the menu, the dialog and Settings can't disagree. An app with no options of its own still gets the common
   part. The Builder builds the frame and the first apps. The Apps lead adds each app's options as it works on the app.
3. **Launcher page.** The key from anywhere, widgets, fallbacks, clipboard history, and lists of aliases, keys,
   quicklinks, snippets and saved commands you can edit.

Launcher:

1. **Widgets** above the results with nothing typed: the next event, tasks due, unread mail, and model usage. You choose
   them on the Launcher page.
2. **Fallbacks** when nothing matches: Ask Mobius, Start a task, Search the web, Search files. You can reorder and turn
   off each one.
3. **Start a task.** It runs in the background (`background` send), appears under Agents at work with live progress,
   and tells you when it's done. It then opens a review with follow-ups: Keep, Discard and Continue for a change, and
   Commit, Open a PR and Fix CI for a code task. A code task works in a git worktree of its own.
4. **Use Mobius from other agents.** One click writes Mobius's MCP server into Claude Code's, Codex's or Cursor's
   settings, with a choice of which apps each may use.
5. **Date math** (built): "days until christmas", "in 3 weeks", "what day is new year's eve".
