# Settings

Ctrl+, opens Settings. The list on the left has fourteen sections, and it is always there, so every one stays a click
away. Settings used less often are rows at the end of the section they belong to: **Usage** is on the **Models** page,
for example. The search box at the top finds any setting by what it does ("dark", "fallback", "dictation").

Each section opens with its name and one gray line on what it is for. Then each of its pages is a heading over its
rows: the name and a line of help on the left, the control on the right. Settings take
effect as soon as you change them; there is no Save button.

**Back** and **Forward** in the toolbar (or Alt+Left and Alt+Right, Command-[ and Command-] on a Mac, or the mouse's back and forward buttons) step through the sections you've visited, as in
System Settings. Esc closes Settings, except while you're typing in a field: then the first Esc only leaves the field,
so a half-filled form isn't lost, and the next Esc closes Settings.

![Settings in Mobius, on the Models page](../readme/apps/settings.png)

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
| **Models** | A card for each job with the model that does it, how Mobius picks among them, and the models on this computer. Leads to **AI services** and **Usage** | [AI models and services](models-and-gateways.md) |
| **What Mobius can do** | The permission, where it differs (in an app, or in other programs), what you always allow, and a log of what it did. Leads to **Foresight**, **Sorting and finding** (email sorted as it arrives, and [finding by meaning](launcher.md#what-you-can-type)) and **Schedules** | [Working with Mobius](working-with-mobius.md#permission), [Change it once](change-it-once.md), [Second look](second-look.md) |
| **Voice** | How Mobius hears you, and how it sounds | [Voice](voice.md) |
| **Instructions and memory** | How you want Mobius to work, for everything or for one app, and the short facts it keeps between threads | [Memory and Knowledge](memory-and-knowledge.md) |
| **Accounts** | Every account Mobius signs in to, one row each | [Accounts](#accounts) |
| **Apps** | The icons of the apps you added. Each opens its own page: its options, its accounts, and what Mobius may do in it. Bookmarks, privacy, downloads and sites are on **Browser**'s. Leads to the **Store** | [Apps](../apps/README.md) |
| **Computers and phones** | Keep your computers in step, connecting a phone, a Mobius server, your team, shared folders | [Sync and teams](sync-and-teams.md) |
| **Storage and backup** | What takes space, a backup of everything and the way back from it, a file of your settings, and Reset to defaults | [Back up everything](#back-up-everything) |
| **Privacy** | The privacy report, key storage, how web content is treated, Remove my data | [Privacy, safety and profiles](privacy-and-profiles.md) |
| **About** | Software update, versions (including whether the core is running), the data folder | [Install Mobius](../getting-started/install.md#updates) |

The accounts for **Mail**, **Calendar**, **Contacts** and **Messages** are on each app's page under **Apps**. Until you
add the app, they have a row of their own there.

**Advanced** holds letting other apps use Mobius over MCP ([Store](abilities.md#mobius-for-other-apps)),
and [profiles](privacy-and-profiles.md#profiles).

## Your instructions

**Settings › Instructions and memory** has a place for how you want Mobius to work: "Write short", "Times in 12-hour".
It follows them in every thread and every app. Under **In some apps only** you can add more for one app, such as how to
sign off in Mail. They never loosen what Mobius must ask you about first. A space keeps its own on its page, and a code
project in its `AGENTS.md`.

## Accounts

Accounts works like Internet Accounts on a Mac: one row per account, whatever apps use it. The gray line under each
says which apps it's on for, or **Sign in again** with a red dot when it needs you. Choose a row to open the account's
own page.

- **Use this account for** has a switch for each app the account can serve. Turning one off removes only that app's
  part (its mail, events and files stay with the provider). Turning the last one off keeps the account listed.
- **Add account…** lists the providers: Google, Microsoft, iCloud, Fastmail, Slack and Dropbox, then **Other
  account…** for a mail account, a CalDAV calendar, a calendar subscription, CardDAV contacts, a WebDAV or S3 drive,
  Matrix, Telegram or a phone line ([Calls you miss](phone-calls.md)). Google and Microsoft sign in once, in your browser, for Calendar and Files together, and the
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
- **Layout:** the apps at the top when you press Ctrl+K (Ctrl+1 to Ctrl+9 open the first nine), whether the Mobius panel is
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

**Settings › Models › Usage** shows what your model calls used, counted on this computer:

- **Stop online models at:** the most they may cost in a month, or no limit. A bar shows how far this month has come. Once
  the limit is reached, no model that is paid for by what it is asked is asked again until the next month or until you
  raise it; an answer being written is finished first. Your plans, models on this computer and models on your own network go
  on, and one of them answers in place of the one you chose when there is one. What models read and write is counted.
  Pictures, film and speech made online are not counted, but they stop too. A model with no known price is counted as a
  dear one.
- **Tell me at:** how much of the limit is used before Mobius says so, in the strip at the top.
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

## What takes space

**Settings › Storage and backup › What takes space** shows how much of your disk Mobius uses and for what: models on this
computer, your files, recordings and renders, web pages, the Trash, and threads with earlier versions of files. It counts when
you open the page. It counts the profile you are in and the models all profiles share.

- **Show largest** lists the 20 largest files of a kind. Show one in its folder, or move it to the Trash.
- A file in the Trash takes space until you press **Empty…**, which deletes it for good.
- **Clear** removes copies of web pages. You stay signed in to websites, and they open a little slower the first time.
- Models are removed on their own page, which **Manage** opens.

## Back up everything

**Settings › Storage and backup › Back up everything** copies what is in Mobius to a folder or drive you choose, **every
night** or **every week**. Choose another drive than the one Mobius is on, so a copy is left if that one breaks.

- It holds your files, threads, settings, accounts' settings and what Mobius remembers. Passwords, keys and sign-ins are
  never in it, and neither are downloaded models or the pages you visited. Save a copy of your vaults from Passwords.
- It runs soon after 2 AM. When the computer is off or the drive is not connected, it runs the next time both are there. After a
  week without one, the window says so.
- Only what changed is copied. The last 30 are kept, so what you delete in Mobius is in them for about a month more.
- You can open the folder without Mobius: **Files** holds your files as they were the last time.

**Go back to a backup** lists them with the date and how much is in each. Choose one and press **Go back and restart**: your
files, threads and settings become what they were then. Files made since stay, and what is there now is backed up first, so
you can come back to it. On a new computer, press **Look in another folder…** and choose the drive; then sign in to your
accounts again. What such a backup replaces is kept in the `backups` folder of Mobius's data.
