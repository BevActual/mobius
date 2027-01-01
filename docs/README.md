# Mobius Workspace documentation

Mobius Workspace is an AI workspace: your everyday apps in one app, with an agent that works across all of them.

These pages are for two kinds of reader. If you use Mobius, start with **Getting started** and the **User guide**. If
you want to build or change Mobius, go to **Developers**.

> Mobius is an early preview. It runs on Windows today. Pages describe what is in the app now; plans are kept in the
> [roadmap](roadmap.md).

## Getting started

| Page | What it covers |
| --- | --- |
| [Install Mobius](getting-started/install.md) | Download, install, update and uninstall on Windows |
| [Your first run](getting-started/first-run.md) | Choosing how much Mobius does on its own, and connecting a model |
| [A tour of the workspace](getting-started/tour.md) | The top rows, open work, panels, Home, the Mobius panel and split view |

## User guide

| Page | What it covers |
| --- | --- |
| [The Desk](guide/the-desk.md) | Where Mobius opens: what needs you, your day, what is open, and your spaces |
| [Working with Mobius](guide/working-with-mobius.md) | Mode and permission, app modes, the Mobius panel; Keep, Discard and Try another; Rewind; what always asks |
| [Change it once](guide/change-it-once.md) | Changing a date, a price or a name everywhere it is, from the one place you changed it |
| [Check your math and your code](guide/notebook-checks.md) | Steps of math checked, fitted lines, many cases at once and known answers, in a notebook |
| [What has been studied](guide/what-is-covered.md) | Papers sorted into a grid by their own words, and the boxes nobody has filled |
| [What stands out in a table](guide/what-stands-out.md) | Pairs of columns that go together, checked in rows kept back, and a plan for testing one |
| [Numbers that keep up](guide/numbers-that-keep-up.md) | Numbers and figures in a document that follow the sheet or notebook they came from |
| [Units in a sheet](guide/units.md) | A column's unit, what formulas come to, and what can't be added |
| [Citations that show the passage](guide/citations-that-show-the-passage.md) | Where a paper's own PDF comes closest to the sentence you cite it for |
| [A folder others can repeat](guide/a-folder-others-can-repeat.md) | A paper with its data, notebooks and references in one folder, run from the start first |
| [From your street to the stars](guide/maps.md) | Finding places, when to leave on foot, a sheet on the map, the planets and the sky |
| [Second look](guide/second-look.md) | What doesn't add up in a message or a document, asked before it goes out |
| [The making of](guide/the-making-of.md) | A short film of a space's work growing from nothing to finished |
| [Mobius on any website](guide/websites.md) | Filling in, choosing and attaching on a site for you, and what it always asks first |
| [Tell me when](guide/tell-me-when.md) | Being told when an email, a file, a price or a number is what you wait for, and getting the next step ready |
| [Calls you miss](guide/phone-calls.md) | Having Mobius answer the phone when you can't, and what it keeps |
| [Try it both ways](guide/try-it-both-ways.md) | Trying a space's work another way beside the real one, and keeping one |
| [The launcher](guide/launcher.md) | Finding, opening, doing and asking anything with Ctrl+K |
| [Store](guide/abilities.md) | Adding and removing apps, skills and connectors (MCP) |
| [Models and gateways](guide/models-and-gateways.md) | Signing in to a plan, API keys, local models, and a model for each job |
| [Voice](guide/voice.md) | Dictating, and having replies read aloud |
| [Memory and Knowledge](guide/memory-and-knowledge.md) | What Mobius remembers, and how to correct it |
| [Privacy, safety and profiles](guide/privacy-and-profiles.md) | Where your data lives, the privacy report, approvals and profiles |
| [Sync and teams](guide/sync-and-teams.md) | Keeping computers in step, sharing folders and working as a team, on a server you run |
| [Keyboard shortcuts](guide/keyboard-shortcuts.md) | The default keys, and changing them |
| [Settings](guide/settings.md) | Every section of Settings, and where it is explained |

## Apps

[All apps](apps/README.md), grouped by what they are for:

- [Assistant](apps/assistant.md): Home (your conversations, Agents, Activity and Changes), Store
- [Browse and find](apps/browse-and-find.md): Browser (with Reader), Mail, Contacts, Messages, Research, Files, Maps, Media, Passwords
- [Write and plan](apps/write-and-plan.md): Notes, Docs, Tasks, Calendar, Sheets, Database, Knowledge, and more, with spaces (once Projects)
- [Create](apps/create.md): Slides, Design, Photo, Music, Video, Code (with Terminal), Paint, Whiteboard, CAD, 3D and more
- [Review](apps/review.md): Dashboards and comments on anything; Changes is in [Home](apps/assistant.md#changes)

## Developers

| Page | What it covers |
| --- | --- |
| [Contributing](../CONTRIBUTING.md) | How to report bugs, propose changes and open a pull request |
| [Development setup](developers/dev-setup.md) | Tools to install, building and running from source |
| [Architecture](developers/architecture.md) | The processes, the crates, and how a request flows through them |
| [Adding an app](developers/adding-an-app.md) | Every place a new app touches, from its icon to its README picture |
| [Testing and CI](developers/testing.md) | Unit tests, end-to-end tests and the GitHub workflows |
| [Accessibility](developers/accessibility.md) | Keyboard, names and contrast, and the axe check every pull request runs |
| [Saving](developers/saving.md) | The one way files are written, the copy made before a new version, and tests with older data |
| [Speed](developers/speed.md) | The speed budgets every pull request is measured against: start, switching apps, long lists, memory |
| [Shared controls](developers/shared-controls.md) | The component library every app uses, from `src/ui`, one page per group with pictures |
| [Running a Mobius server](developers/mobius-server.md) | The server for sync, teams, chat and jobs: installing, inviting and backing up |
| [Drives](developers/drives.md) | Drives of every kind (WebDAV, S3, Dropbox, OneDrive and SharePoint), and two-way sync |
| [App guides for the agent](agent/README.md) | The longer guide to each app's files that the agent reads when it needs one |
| [Driving the app from an agent](developers/driving-the-app.md) | The `mobius-drive` MCP server for Claude Code |
| [Releases and updates](developers/releasing.md) | Packaging the installer, signing, and the in-app updater |
| [Architecture decisions](adr/README.md) | Why Mobius is built the way it is (ADRs) |
| [Interface guidelines](design/guide.md) | How Mobius looks, behaves and speaks: principles, setup and help, the frame, open work, layout, panels, colour, type, controls, Mobius, words, motion, a checklist, and what changed and why |
| [Design pages](design/README.md) | Every design page, whether it is built yet, and which one wins when two disagree |
| [Settings: Accounts and Back and Forward](design/settings-accounts.md) | The look of the Accounts page, an account's own page, and Settings' Back and Forward |
| [Notes](design/notes.md) | The look of what Notes adds next: managing notebooks, the Trash, Ctrl+O, note links and Mobius citing notes |
| [Messages](design/messages.md) | The design of Messages, Mobius's own Slack or Teams on Matrix: its panels, the conversation, the composer and drafts by Mobius |
| [Voice, audio and capabilities](design/voice-and-capabilities.md) | ElevenLabs-style voice and audio on open models that run on your own computer, and Settings and the model router organised by capability |
| [Instrument](design/instrument.md) | The detailed reference behind the guide: sizes, colour, every element, pop-out, and the Mobius panel with its modes, permissions and cards |
| [Design mocks](design/mocks/README.md) | The mock-ups behind Instrument, in light and dark |
| [Archive](archive/README.md) | Earlier specs and reviews, and where each claude.ai page moved when the project came to the repo |
| [Reference notes](reference/README.md) | Comparisons with Hermes Agent, the bar for each app, market research, calendar and drive sign-in requirements, and the demo plan |

## Help

- [Troubleshooting](troubleshooting.md): problems people run into, and what to do
- [Glossary](glossary.md): Mobius's own words, defined once
- [Report a bug or suggest an idea](https://github.com/BevActual/mobius/issues/new/choose)

## Project

- [Roadmap](roadmap.md): what is built, what comes next
- [Security policy](../SECURITY.md) and [code of conduct](../CODE_OF_CONDUCT.md)
- [Code signing policy](CODE_SIGNING_POLICY.md)
- [License (MIT)](../LICENSE) and [third-party notices](../THIRD_PARTY_NOTICES.md)

## Writing these docs

[Writing the docs](writing-docs.md) is the skeleton every page follows: where a page goes, its shape, naming, style and
screenshots. Start a new page from a [template](templates/README.md). A pull request that changes what a person sees
also updates its page.
