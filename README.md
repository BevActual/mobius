<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/banner-dark.png">
  <img src="docs/readme/banner-light.png" alt="Mobius Workspace. Every app. One agent.">
</picture>

<h3>An open-source AI workspace: your everyday apps in one app, with an agent that works across all of them.</h3>

<p>
  <a href="https://github.com/BevActual/mobius/releases"><b>Download</b></a> &nbsp;·&nbsp;
  <a href="#every-app"><b>Every app</b></a> &nbsp;·&nbsp;
  <a href="docs/README.md"><b>Docs</b></a> &nbsp;·&nbsp;
  <a href="#where-it-stands"><b>Where it stands</b></a> &nbsp;·&nbsp;
  <a href="#build-from-source"><b>Build from source</b></a> &nbsp;·&nbsp;
  <a href="CONTRIBUTING.md"><b>Contribute</b></a>
</p>

<p>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-5856D6?style=flat-square"></a>
  <img alt="Windows" src="https://img.shields.io/badge/platform-Windows-5856D6?style=flat-square">
  <img alt="Built with Rust, Chromium and React" src="https://img.shields.io/badge/built%20with-Rust%20%C2%B7%20Chromium%20%C2%B7%20React-5856D6?style=flat-square">
  <img alt="Status: early preview" src="https://img.shields.io/badge/status-early%20preview-8E8E93?style=flat-square">
</p>

<br>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/hero-dark.png">
  <img src="docs/readme/hero-light.png" alt="Mobius in the Calendar app, with the Mobius agent open in the panel beside the week">
</picture>

<sub>Calendar, with Mobius open in the panel on the right. Every app works the same way.</sub>

</div>

<br>

## What it is

Mobius is one app that holds the apps you use every day, Notes, Mail, Calendar, Docs, Tasks, a Browser and more, in one
calm design. Built into all of them is **Mobius, the agent**. It sees the app you have open, moves with you from one app
to the next, and carries your work between them: a date from an email becomes an event, a note becomes a document, a
quote becomes a row in a sheet.

Beside every app sits the **Mobius panel**: a glance at what you have open (what's due today, the free time left, the
sum of the cells you picked), a short list of what Mobius can do with it, and the conversation. Some apps add a mode of
their own, such as **Triage** in Mail or **Analyze** in Sheets.

It suggests and you decide. As it comes, nothing is sent, paid for, deleted or run without your OK.

New here? [Install it](docs/getting-started/install.md), then take the [two-minute tour](docs/getting-started/tour.md).

## Why we're making it

Work today is split across a dozen apps, and AI sits beside them in a chat box that can't see or touch most of it. You
end up copying and pasting between your tools and the AI, and explaining the same context again and again.

Mobius puts the apps and the agent in one place. The agent can follow your work from an email to a task to a document,
and every change it makes shows up in place for you to keep or throw away. It is open source, and you choose the AI
behind it, so you are not locked into one company.

## Who it's for

People whose day is spread across lots of tools and who already lean on AI: founders, freelancers, students and small
teams.

Right now, while Mobius is early, it is for **tinkerers and AI enthusiasts** who like open source, want to choose their
own models, and are happy to try something unfinished and tell us what breaks.

## How we're building it

- **Start small, add what you need.** A new install has six everyday apps. The rest wait in the Store, and each one is
  worked on until it can stand beside the app people use for that job today.
- **Designed with care.** One set of [interface guidelines](docs/design/guide.md) for every screen:
  calm, precise and labeled, with one window layout and one way of reviewing changes in every app.
- **You stay in charge.** Mobius proposes and you approve. Keep, Discard and Rewind make its work undoable.
- **Your AI, your choice.** Use your ChatGPT, Claude or GitHub Copilot plan, an API key, OpenRouter, or a model on your
  own computer, and pick a different model for each job.
- **Local and open.** Your notes, documents and settings live in files on your computer, keys sit in the system's
  secret store, and the code is MIT licensed. There is no Mobius account. To keep several computers in step or work with
  a team, you run [your own Mobius server](docs/guide/sync-and-teams.md).
- **Built by using it.** Mobius is developed with AI agents that also use Mobius to do real work, so problems surface
  from real use rather than guesses.

<br>

## Every app

A new install starts with **Notes, Tasks, Calendar, Mail, Docs and Browser**, beside Mobius's own **Home** (with Agents,
Activity and Changes), **Files**, **Store** and **Settings**. Add the rest from **Store** whenever you want them. Apps load
the first time you open them, so the ones you don't use cost nothing. Every app shares one look and one way of reviewing
what Mobius changed, with Mobius in its own panel that you open when you want it. Each app has its own section in the
[app guide](docs/apps/README.md).

The look is being refined right now, so the app you install may differ a little from these pictures. They follow your
light or dark setting.

### Assistant

Mobius's own apps, always there.

<table>
<tr>
<td width="50%" valign="top"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/apps/agent-dark.png"><img src="docs/readme/apps/agent.png" alt="The Agent app in Mobius"></picture><br><b>Home</b> · The desk and your conversations with Mobius.<br><sub>Talk to Mobius about anything in your workspace and see what it's working on.</sub></td>
<td width="50%" valign="top"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/apps/agents-dark.png"><img src="docs/readme/apps/agents.png" alt="The Agents page in Mobius"></picture><br><b>Agents</b> · Named helpers with their own instructions, model and schedule.<br><sub>Hand off jobs you repeat, like a weekly summary, and see each run: finished, waiting for you, or failed.</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/apps/abilities-dark.png"><img src="docs/readme/apps/abilities.png" alt="Store in Mobius"></picture><br><b>Store</b> · The app library, plus connectors, skills and plugins.<br><sub>Start small and add apps and tools when you need them. Removing an app keeps its files.</sub></td>
<td width="50%" valign="top"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/apps/settings-dark.png"><img src="docs/readme/apps/settings.png" alt="The Settings app in Mobius"></picture><br><b>Settings</b> · Gateways, models, voice, approvals, privacy and more.<br><sub>Choose which AI does which job and how far Mobius may go on its own.</sub></td>
</tr>
</table>

### Write and plan

<table>
<tr>
<td width="50%" valign="top"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/apps/notes-dark.png"><img src="docs/readme/apps/notes.png" alt="The Notes app in Mobius"></picture><br><b>Notes</b> · Quick pages, saved as you type, kept as Markdown files.<br><sub>Capture ideas, checklists and #tags. Mobius tidies, links and fills them in on request.</sub></td>
<td width="50%" valign="top"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/apps/docs-dark.png"><img src="docs/readme/apps/docs.png" alt="The Docs app in Mobius"></picture><br><b>Docs</b> · Longer documents with an outline, comments and history.<br><sub>Opens and exports Word files. Mobius drafts, proofreads and answers comments in place.</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/apps/tasks-dark.png"><img src="docs/readme/apps/tasks.png" alt="The Tasks app in Mobius"></picture><br><b>Tasks</b> · Lists of things to do, in the spirit of Apple's Reminders.<br><sub>Keep track of what's due. Mobius adds and plans tasks, and you keep what you like.</sub></td>
<td width="50%" valign="top"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/apps/calendar-dark.png"><img src="docs/readme/apps/calendar.png" alt="The Calendar app in Mobius"></picture><br><b>Calendar</b> · Your calendars by day, week or month, with due tasks.<br><sub>See your time at a glance. Quick add in plain words, and Mobius finds time for things.</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/apps/sheets-dark.png"><img src="docs/readme/apps/sheets.png" alt="The Sheets app in Mobius"></picture><br><b>Sheets</b> · Spreadsheets with formulas, saved as CSV files.<br><sub>Opens and exports Excel files. Mobius fills cells and explains formulas.</sub></td>
<td width="50%" valign="top"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/apps/database-dark.png"><img src="docs/readme/apps/database.png" alt="The Database app in Mobius"></picture><br><b>Database</b> · SQLite tables to browse, sort and filter, or query with SQL.<br><sub>Ask questions of your data in words; Mobius writes the query, read-only.</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/apps/knowledge-dark.png"><img src="docs/readme/apps/knowledge.png" alt="The Knowledge app in Mobius"></picture><br><b>Knowledge</b> · What Mobius knows, on pages you can read and edit, in Notes.<br><sub>No hidden memory: what it remembers about you is listed in Settings, and each space's memory is a page.</sub></td>
</tr>
</table>

### Browse and find

<table>
<tr>
<td width="50%" valign="top"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/apps/browser-dark.png"><img src="docs/readme/apps/browser.png" alt="The Browser app in Mobius"></picture><br><b>Browser</b> · A full web browser on Chromium, with extensions and private tabs.<br><sub>Bring your bookmarks and history over from Chrome, Edge or Brave. Mobius can read pages, compare and pull facts out for you.</sub></td>
<td width="50%" valign="top"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/apps/mail-dark.png"><img src="docs/readme/apps/mail.png" alt="The Mail app in Mobius"></picture><br><b>Mail</b> · Your mail on this computer, sorted, with drafts in your tone.<br><sub>Get to inbox zero faster. Mobius writes drafts; it never sends, you press Send.</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/apps/research-dark.png"><img src="docs/readme/apps/research.png" alt="The Research app in Mobius"></picture><br><b>Research</b> · Now a Mobius mode: ask in Research mode and Mobius searches, reads and writes a cited Doc. Earlier reports still open from Ctrl+K.<br><sub>Get a sourced answer to a real question; follow-ups add to the same report.</sub></td>
<td width="50%" valign="top"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/apps/reader-dark.png"><img src="docs/readme/apps/reader.png" alt="The Reader app in Mobius"></picture><br><b>Reader</b> · The Browser's reader mode: pages kept in Read later, as clean readable text.<br><sub>Read without clutter, and ask Mobius about the article you're reading.</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/apps/files-dark.png"><img src="docs/readme/apps/files.png" alt="The Files app in Mobius"></picture><br><b>Files</b> · Your whole workspace as a drive, with Made by Mobius.<br><sub>Every note, sheet and doc is a real file you own, in one place.</sub></td>
<td width="50%" valign="top"><b>Find anything</b> · Ctrl+K finds apps, notes, tasks, docs, mail, words inside them, and pages you visited or bookmarked.<br><sub>Search folded into it: there is no separate Search app.</sub></td>
</tr>
</table>

### Create

<table>
<tr>
<td width="50%" valign="top"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/apps/slides-dark.png"><img src="docs/readme/apps/slides.png" alt="The Slides app in Mobius"></picture><br><b>Slides</b> · Presentations with layouts, pictures, presenter notes and a player.<br><sub>Opens and exports PowerPoint files. Mobius makes slides from a document and writes speaker notes.</sub></td>
<td width="50%" valign="top"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/apps/design-dark.png"><img src="docs/readme/apps/design.png" alt="The Design app in Mobius"></picture><br><b>Design</b> · Frames on a canvas, with layers, styles and smart guides.<br><sub>Sketch screens and layouts; reuse parts as components with editable copies; borders and PNG export; lock, hide and drag layers. Mobius's changes come dashed, to keep or discard.</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/apps/photo-dark.png"><img src="docs/readme/apps/photo.png" alt="The Photo app in Mobius"></picture><br><b>Photo</b> · Your pictures, with crops, adjustments and filters you can undo.<br><sub>Edit without losing the original. Mobius can make pictures with your image model.</sub></td>
<td width="50%" valign="top"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/apps/music-dark.png"><img src="docs/readme/apps/music.png" alt="The Music app in Mobius"></picture><br><b>Music</b> · A small studio for writing songs as notes: tracks, piano roll, step drums, and a sound and effects for each track.<br><sub>Write a tune or a sting. Mobius reads and writes notes, so it can add a bassline.</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/apps/video-dark.png"><img src="docs/readme/apps/video.png" alt="The Video app in Mobius"></picture><br><b>Video</b> · Cut footage into a short film on a timeline.<br><sub>Trim, split and order shots in a filmstrip timeline, export the film, and ask Mobius about the cut.</sub></td>
<td width="50%" valign="top"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/apps/code-dark.png"><img src="docs/readme/apps/code.png" alt="The Code app in Mobius"></picture><br><b>Code</b> · A code editor for projects in your workspace, with git.<br><sub>Edit, find, run tests and commit. Mobius proposes changes you review line by line.</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/apps/terminal-dark.png"><img src="docs/readme/apps/terminal.png" alt="The Terminal in Mobius"></picture><br><b>Terminal</b> · Code's Terminal panel, or opened alone from Ctrl+K: run commands in a folder of your workspace.<br><sub>For the jobs that need a command line. Mobius always asks before running one.</sub></td>
<td width="50%" valign="top"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/apps/canvas-dark.png"><img src="docs/readme/apps/canvas.png" alt="The Whiteboard app in Mobius"></picture><br><b>Whiteboard</b> · A board of stickies, shapes, arrows and pen lines.<br><sub>Think out loud on a board. Send a sticky to Mobius to turn it into a plan.</sub></td>
</tr>
</table>

### And more

These have no picture here yet.

| App | What it's for |
|---|---|
| [**Messages**](docs/apps/browse-and-find.md#messages) | Slack, Matrix, Teams chats and Telegram in one place, and chat and calls with your team |
| [**Contacts**](docs/apps/browse-and-find.md#contacts) | One address book for Mail and Calendar, kept in step with iCloud, Fastmail or Nextcloud |
| [**Passwords**](docs/apps/browse-and-find.md#passwords) | Logins and one-time codes in a KeePass vault, filled in for you in the Browser |
| [**Media**](docs/apps/browse-and-find.md#media) | Films, shows, music, podcasts and audiobooks in one player |
| [**PDF**](docs/apps/write-and-plan.md#pdf) | Read, mark up, fill in and sign PDFs, and put their pages in order |
| [**Notebook**](docs/apps/write-and-plan.md#notebook) | Notes, code and charts on one page, in Jupyter's own format |
| [**Finance**](docs/apps/write-and-plan.md#finance) | Accounts, spending, budgets, subscriptions and shares, from the files your bank and broker give you |
| [**Health**](docs/apps/write-and-plan.md#health) | Food, vitamins, workouts, sleep and weight, kept in files on your own computer |
| [**Maps**](docs/apps/browse-and-find.md#maps) | Streets, the whole Earth, the planets and tonight’s sky, with your places and a sheet’s rows on them |
| [**Forms**](docs/apps/write-and-plan.md#forms) | Surveys, sign-ups, quizzes and checklists |
| [**Cards**](docs/apps/write-and-plan.md#cards) | Flashcards that come back just before you would forget them |
| [**Paint**](docs/apps/create.md#paint) | Painting and drawing in layers |
| [**Page layout**](docs/apps/create.md#page-layout) | Flyers, brochures and newsletters laid out for print and PDF |
| [**Recorder**](docs/apps/create.md#recorder) | Screen, camera and voice recordings that finish themselves, and screenshots you can mark up |
| [**Motion**](docs/apps/create.md#motion) | Titles and short animations on a keyframe timeline |
| [**CAD**](docs/apps/create.md#cad) | 3D parts for printing and making |
| [**3D**](docs/apps/create.md#3d) | 3D scenes with materials, lights and cameras |
| [**Circuits**](docs/apps/create.md#circuits) | Circuits drawn, checked and tried out |
| [**Play**](docs/apps/create.md#play) | Games made by describing them, changed while they run, shared as a web page |
| [**Lab**](docs/apps/create.md#lab) | See how a small AI model picks each word, and change its mind |
| [**Rooms**](docs/apps/create.md#rooms) | A home drawn as a plan and seen in 3D |
| [**Type**](docs/apps/create.md#type) | Draw a typeface and export a font that installs |

### Dashboards and Activity

What Mobius did, at a glance, and what is waiting for you. Everything Mobius changed is in **Changes**, in Home beside
Agents and Activity (Ctrl+K, then type "Changes").

<table>
<tr>
<td width="50%" valign="top"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/apps/views-dark.png"><img src="docs/readme/apps/views.png" alt="Dashboards in Mobius"></picture><br><b>Dashboards</b> · Live tiles from your other apps, kept in Database.<br><sub>Tasks due, today's events, unread mail, recent notes and what Mobius is doing, at a glance. Ask Mobius to make one.</sub></td>
<td width="50%" valign="top"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/apps/activity-dark.png"><img src="docs/readme/apps/activity.png" alt="The Activity app in Mobius"></picture><br><b>Activity</b> · What Mobius did across your apps, a day at a time, and what needs you.<br><sub>Filter by who did it, by app, or to what can't be undone. Rewind a conversation from here.</sub></td>
</tr>
</table>

<sub>Screenshots of the real app, with sample data.</sub>

## Your AI, your rules

### Bring your own AI

| Way in | How |
|---|---|
| **ChatGPT plan** | Sign in with ChatGPT, OpenAI's official sign-in for open-source apps |
| **Claude plan** | Through Claude Code on your computer; use counts against your plan's limits |
| **GitHub Copilot plan** | Through GitHub's Copilot CLI; use counts against your premium requests |
| **Google Antigravity** | Through Google's Antigravity CLI, as a second agent beside Mobius's own |
| **OpenRouter** | Sign in on OpenRouter's own page, no key to paste |
| **API keys** | OpenAI, Anthropic, Google Gemini, DeepSeek, Groq, Mistral, xAI, Together AI, Fireworks, Hugging Face, Cerebras, Perplexity and more, plus Azure OpenAI and Amazon Bedrock |
| **On your computer** | A built-in llama.cpp engine that picks a model to fit your graphics card, or Ollama and LM Studio |

Setting each one up is in [AI models and services](docs/guide/models-and-gateways.md).

### You decide how far it goes

- Choose how far Mobius goes: **Ask me first**, **Show me first** (the default), **Go ahead** or **Auto**.
- With the first three, **sending, paying, deleting and running commands always ask**. Auto works on its own: it still
  asks before deleting files and before any command that does more than look, and gives you a few seconds to stop
  anything else that sends or deletes.
- Every change is recorded, and **Rewind to here** takes your work back to any step.
- Keys are kept in the system's secret store and never shown to the interface.

More in [Working with Mobius](docs/guide/working-with-mobius.md) and [Privacy and profiles](docs/guide/privacy-and-profiles.md).

<br>

## Where it stands

Mobius is an **early preview**. The apps above run today, and the agent works across them, but expect rough edges,
missing features and changes between versions. It is not yet ready to be the only place you keep important work.

- **Windows** is the first platform. A macOS build compiles in CI but isn't released yet.
- **Releases** come often. The [latest one](https://github.com/BevActual/mobius/releases/latest) is a signed Windows
  installer, and Mobius updates itself after that.
- **Coming next:** easier setup, a calmer look, quicker answers, and the Browser as your main browser. See the
  [roadmap](docs/roadmap.md).

Found a bug or have an idea? [Open an issue](https://github.com/BevActual/mobius/issues/new/choose).

<br>

## Build from source

You need Node 22+, Rust stable (the MSVC toolchain on Windows) and git. The Chromium engine also needs CMake and Ninja,
which the Visual Studio Build Tools include.

```
git clone https://github.com/BevActual/mobius.git
cd mobius
npm ci
npm run app                 # build everything and open the app
```

`npm run dev` runs the interface alone in a browser at http://127.0.0.1:5180 with sample data, which is the quickest way
to look around. Setup, tests and the end-to-end suite are in the [developer guide](docs/developers/dev-setup.md).

### How it's put together

Everything that isn't interface is Rust: the core owns permissions, tools, the event log and the model providers, and
runs as its own process. The interface is React and TypeScript in a shell written in Rust, drawn by Chromium (CEF)
on Windows and by the system web view on macOS and Linux. The [architecture overview](docs/developers/architecture.md) walks through it, and design decisions are recorded
in [`docs/adr/`](docs/adr).

<br>

## Contributing

Mobius is young and moving quickly, so [bug reports and ideas](https://github.com/BevActual/mobius/issues/new/choose)
help most right now. If you'd like to send code, read [CONTRIBUTING.md](CONTRIBUTING.md) first. Please follow the
[code of conduct](CODE_OF_CONDUCT.md), and report security problems privately as described in [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE). Mobius builds on ideas from [Hermes Agent](https://github.com/NousResearch/hermes-agent) and other open
source projects; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

<br>

<div align="center">
<img src="docs/readme/mark.svg" width="40" alt="">
<br>
<sub>Made with care, for people who'd rather their computer worked with them.</sub>
</div>
