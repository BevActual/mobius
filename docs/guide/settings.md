# Settings

Ctrl+, opens Settings. The list on the left has fourteen sections, and it is always there, so every one stays a click
away. Settings used less often are rows at the end of the section they belong to: **Usage** is on the **AI model** page,
for example. The search box at the top finds any setting by what it does ("dark", "fallback", "dictation").

Each section opens with where it is, its name and one gray line on what it is for. Then each of its pages is a small
gray heading over a card of rows: the name and a line of help on the left, the control on the right. Settings take
effect as soon as you change them; there is no Save button.

**Back** and **Forward** in the toolbar (or Alt+Left and Alt+Right, Command-[ and Command-] on a Mac, or the mouse's back and forward buttons) step through the sections you've visited, as in
System Settings. Esc closes Settings, except while you're typing in a field: then the first Esc only leaves the field,
so a half-filled form isn't lost, and the next Esc closes Settings.

![Settings in Mobius, on the AI model section](../readme/apps/settings.png)

## Change a setting by asking

Tell Mobius what you want: "make the text bigger", "use dark mode", "no sounds after nine". It changes the setting, says
what it is now, and **Undo** puts it back.

This covers how Mobius looks, when it notifies you, how it speaks, the clock and week, and the morning brief.
Everything else you change yourself: your permission and what Mobius may do in each app, privacy, accounts,
AI models and keys. **Tell me when it needs you** also stays with you, so Mobius can't silence its own questions.

## The sections

| Section | What it holds | Explained in |
| --- | --- | --- |
| **General** | How Mobius starts, the tray, the first day of the week, the clock, keeping the computer awake while Mobius works. Leads to **Conversations** and **Advanced** | This page |
| **Appearance** | Theme, typography, layout, how conversations are shown | [Appearance](#appearance) |
| **Notifications** | When Mobius may tell you something while you're in another window, quiet hours, and sounds | [Privacy, safety and profiles](privacy-and-profiles.md#notifications) |
| **Keyboard and shortcuts** | Shortcuts, and the keys that work from any program. Leads to **Launcher** | [Keyboard shortcuts](keyboard-shortcuts.md), [The launcher](launcher.md) |
| **AI model** | Which model answers, and what to use when it can't. Leads to **AI services**, **Models on this computer** and **Usage** | [AI models and services](models-and-gateways.md) |
| **What Mobius can do** | The permission, what Mobius may do in each app, using other programs, always-allowed actions, the activity log. Leads to **Foresight** and **Schedules** | [Working with Mobius](working-with-mobius.md#permission), [Change it once](change-it-once.md), [Second look](second-look.md) |
| **Voice** | How Mobius hears you, and how it sounds | [Voice](voice.md) |
| **What Mobius remembers** | Short facts it keeps between conversations, to keep, change, share or forget | [Memory and Knowledge](memory-and-knowledge.md) |
| **Accounts** | Every account Mobius signs in to, one row each | [Accounts](#accounts) |
| **Apps** | One page for each app you added: its options, its accounts, and what Mobius may do in it. Leads to the **Store** | [Apps](../apps/README.md) |
| **Browser** | Making Mobius your default browser, bringing bookmarks and history over, privacy, downloads, sites, history | [Browser](../apps/browse-and-find.md#browser) |
| **Sync and backup** | Keep your computers in step, connecting a phone, a Mobius server, your team, shared folders, a backup file of your settings, and Reset to defaults | [Sync and teams](sync-and-teams.md) |
| **Privacy** | The privacy report, key storage, how web content is treated, Remove my data | [Privacy, safety and profiles](privacy-and-profiles.md) |
| **About** | Software update, versions (including whether the core is running), the data folder | [Install Mobius](../getting-started/install.md#updates) |

The accounts for **Mail**, **Calendar**, **Contacts** and **Messages** are on each app's page under **Apps**. Until you
add the app, they have a row of their own there.

**Advanced** holds letting other apps use Mobius over MCP ([Store](abilities.md#mobius-for-other-apps)),
and [profiles](privacy-and-profiles.md#profiles).

## Accounts

Accounts works like Internet Accounts on a Mac: one row per account, whatever apps use it. The gray line under each
says which apps it's on for, or **Sign in again** with a red dot when it needs you. Choose a row to open the account's
own page.

- **Use this account for** has a switch for each app the account can serve. Turning one off removes only that app's
  part (its mail, events and files stay with the provider). Turning the last one off keeps the account listed.
- **Add account…** lists the providers: Google, Microsoft, iCloud, Fastmail, Slack and Dropbox, then **Other
  account…** for a mail account, a CalDAV calendar, a calendar subscription, CardDAV contacts, a WebDAV or S3 drive,
  Matrix or Telegram. Google and Microsoft sign in once, in your browser, for Calendar and Files together, and the
  account's page then turns each on or off. The others open the app that adds them. Mail still takes an app password,
  added in **Mail**; Teams keeps its own sign-in in **Messages**.
- **Remove account…** asks once more, then removes every app's part of the account.

Below the accounts, **AI plans and keys** lists the plans you're signed in to and the services you keep a key for; a row
opens **AI services** at that service. **Connectors** lists the connectors Mobius runs; a row opens **Store**. Only
**Sign in again** gets a red dot.

While Mobius is in Google's testing, a Google sign-in lasts 7 days; the account then shows **Sign in again**.

## Appearance

- **Theme:** follow the system (light by day, dark by night), or always use Light, Mid gray, Dark or Cool dark. Every theme keeps the frame neutral so your own colors stand out.
- **Typography:** interface zoom, and the conversation's text size and font (system, serif or mono).
- **Layout:** [the Desk](the-desk.md) or the old Home, the apps pinned at the top of Go (Ctrl+1 to Ctrl+9 open the first nine), whether the Mobius panel is
  attached or floats over the page and its size, and list density.
- **Conversation:** whether finished tool steps are shown or hidden.

## Settings Mobius decides for you

A few technical settings are left off their pages, because Mobius picks well by itself. Type a name in Settings' search
to find one. Once you change it, it stays on its page until it is back as it came.

| Setting | What it does |
| --- | --- |
| **Panels on the frame** | Rounded panels with a gap between them, or flush |
| **Key hints** | A small bar under lists with their most useful keys |
| **Text direction** | Left to right, right to left, or decided by each message |
| **Steps per request** | The most model calls one request may use before Mobius stops |
| **Engine** and **Context size** | For [models on this computer](models-and-gateways.md): the program that runs them, and how much text they keep in view |

## Usage

**Settings › AI model › Usage** shows what your model calls used, counted on this computer:

- **Period:** the last 7, 30 or 90 days, or this month.
- **Totals:** tokens (in and out), estimated cost, and requests, with how many tokens came from the server's cache.
- **Tokens by day:** one bar per day. Point at a bar, or move to it with Tab, for that day's tokens, requests and cost.
- **Breakdown:** the period by **Model**, **Service** (the gateway) or **App** (where you were when you asked).
- **Export:** **Copy as CSV**, or **Export CSV…** for a file with one line per day, service, model, app and kind, for
  a spreadsheet.
- **Clear usage…** forgets every count so far (it asks first).

Costs are **estimates** from OpenRouter's public price list, refreshed at most once a day. Models on this computer cost
nothing and show **Free**. Calls through a plan you signed in to (Claude, ChatGPT, Copilot) count against that plan, so
they show **Plan** rather than a price; a model with no known price shows **—**. Your gateway's own bill is the final
word. Nothing on this page leaves your computer.
