# Roadmap

Mobius is an early preview. This page says where it stands and where it is going. It is a direction, not a list of
promises or dates. Changes to it land in pull requests like any other doc.

## How we choose what's next

- **Deeper before wider.** The apps that exist come first, and using them for real work shows what is missing. No new
  apps are planned for now; an idea goes into an app that exists
  ([the rule](design/shaping-mobius.md#the-rule-app-or-feature)).
- **One look.** One [design guide](design/guide.md) for every screen, in light and dark.
- **The person decides.** Every change the agent makes is reviewable and undoable.
- **Built by using it.** Agents developing Mobius use Mobius itself, through the
  [driver](developers/driving-the-app.md), to find what to fix and improve.

## Where it stands

**Built and usable today**

- **The workspace**: open work in tabs at the left, spaces that keep one piece of work together, panels, split view, the
  launcher (Ctrl+K) from anywhere, the Mobius panel beside the work, and the floating Mobius over other programs.
- **The agent**: modes and permissions, Keep, Discard and Try another in every app, Rewind, plans, memory, skills,
  connectors (MCP), schedules and background agents. On Windows it can also use other programs, when you turn that on.
- **Models**: plans you already pay for, API keys, local servers, and models that run on this computer, with a model for
  each job.
- **Over thirty apps** for writing, planning, mail, browsing, data, code, pictures, music, video and 3D. The
  [app guide](apps/README.md) lists them all.
- **Office files**: Word, Excel and PowerPoint files open and export in Docs, Sheets and Slides.
- **The Browser** on Chromium, with Chrome extensions, private tabs, and bookmarks brought over from another browser.
- **Voice**: dictating, talking with Mobius, and voices that run on this computer.
- **Sync and teams** on a [server you run](guide/sync-and-teams.md): devices in step, shared folders, team calendars and
  rooms, team chat and calls, and jobs Mobius runs there.
- **A signed Windows installer** that updates itself.

## Next

- **Easier to set up and use**: a calmer look, a shorter setup, plainer Settings and a guide inside the app.
- **Voice and Mobius Live**: better voices, quicker answers, and less on screen while you talk.
- **Speed**: opening, switching apps and answering should feel instant.
- **The Browser as your main browser**: filling the gaps people meet when they move from Chrome.
- **Office files that come back unchanged**: Word, Excel and PowerPoint files that look right after a round trip.
- **Each app, deeper**: one app at a time, against real work.

## Later

- **One live copy of an open file**, shared by every tab and window it shows in.
- **A macOS release.** The shell already compiles on macOS in CI; it needs an end-to-end suite and packaging.
- **Mobius on a phone** ([the plan](design/phone.md)), then the web, through the server.
- **Plugins** in Store.

## Ideas and feedback

Open an [issue](https://github.com/BevActual/mobius/issues) that describes the problem you'd like Mobius to solve.
See [Contributing](../CONTRIBUTING.md).
