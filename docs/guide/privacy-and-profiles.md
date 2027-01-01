# Privacy, safety and profiles

Mobius is a local app. Your notes, documents, tasks, mail and settings are files on your computer, and the only things
that leave it are the requests you send to the model services you chose.

## Where your data goes

| What | Where it goes |
| --- | --- |
| Your files, conversations, memory | Stay in the [data folder](../getting-started/install.md#where-your-things-are-kept) on this computer |
| What you ask, and what Mobius reads to answer | To the model service you chose. With a [local model](models-and-gateways.md#models-on-this-computer), nowhere |
| API keys | The Windows credential store. Each key is only ever sent to its own service |
| Synced files | Only if you turn on [sync](sync-and-teams.md): straight to your other computers on the same network, or to the Mobius server you chose, sealed so it can't read them |
| What you do on a [connected phone](sync-and-teams.md#connect-a-phone) | Between the phone and this computer, sealed, through a relay that can't read it. The relay sees when, how much and from which addresses. The phone keeps a small copy of what you opened there, until you disconnect it |
| Notifications on that phone, if you turn them on | An empty message through Apple, Google, Mozilla or Microsoft, whichever made the phone's browser. It never says what waits |
| What email sorting and finding by meaning read, if you turn them on | Nowhere: small models on this computer read it. An email the sorter is unsure of, or one about money, goes to the model you chose for sorting mail, which is a service if you chose one |
| Mail | Mirrored from your mail account to this computer. Email is shown without scripts or remote images, so no tracking pixels load |

## The privacy report

**Settings › Privacy › Privacy report** shows what Mobius read and changed in the last seven days, by app, and where
your requests were answered.

**Key storage** says whether your keys are stored encrypted by Windows or, where that isn't possible, kept only until
you quit.

## Lock Mobius when you are away

**Settings › Privacy › Lock Mobius when I am away** covers Mobius after 5, 15, 30 or 60 minutes without anyone at the
keyboard or mouse. **Lock now** covers it at once. Press **Open** and say who you are to Windows Hello, with your PIN, face or
finger, and everything is as you left it.

- What Mobius is working on goes on while it is locked. If it needs an answer from you, it waits.
- Notices say only that there is something new, not who wrote or what.
- It does not lock while a film or a call keeps the screen on.
- Closing Mobius and opening it again leaves it locked.
- It keeps people from looking. It does not encrypt your files: someone who can use your Windows account can still find them in
  its folders, so lock Windows too when you leave.
- It needs Windows Hello. If you turn Windows Hello off while Mobius is locked, Mobius opens without asking.

## The activity log

**Settings › What Mobius can do › Activity** is a record of what was asked, allowed and run. It never contains what
was typed or read. The [Activity app](../apps/assistant.md#activity) shows the same log as plain sentences, a day at a time.

## Safety rules

The rules that decide what Mobius may do are enforced by its core, not by the window, so a bug or a hostile page in the
interface cannot get around them. See [Working with Mobius](working-with-mobius.md) for Mode and Permission, and these settings:

- **Settings › Apps › Browser › Sites**: sites the agent may open without asking.
- **Settings › Apps › Browser › Network › Local addresses**: off by default, so a web page cannot steer Mobius at your router
  or a service on your network.
- **Settings › Apps › Browser › Privacy › Block ads and trackers**: off by default. While it is on, Mobius fetches two public lists
  of what to block from easylist.to every few days. It sends nothing about the pages you open.
- **Citing papers in Docs** looks a paper up at doi.org and Crossref when you ask for it, or when you press **Look them up**
  before sharing or **Check it's a real paper** on a citation (it is sent each paper's DOI, or its title and first author when it has none), and downloads a reference style from
  the Citation Style Language project on GitHub the first time you use it. Neither is sent your document.
- **What has been studied**, in Research, looks for papers at OpenAlex when you press **Look them up** or **Search wider**. It is sent
  the words you gave, with no account, and nothing else of yours.
- **Maps** fetches streets from OpenFreeMap for the part you look at, from a city's size down; it can tell from that which part it was. The
  words you look up go to OpenStreetMap, only when you choose **Look up**, press Enter or **Find on the map**, or say where you are with an address. Neither needs an account or is
  told who or where you are: where you are is what you typed, and it stays on this computer. Ways on foot, the planets and the sky are worked out here.
- **Prices and practice money in Finance** come from Alpaca, only after you connect a practice account of your own. It is asked
  about the companies you hold, watch or look up, never how much you hold or paid. The practice account and its orders are kept by
  Alpaca. Your key stays in this computer's key store; **Disconnect Alpaca** in Investing removes it.
- **What people expect in Finance** (off until Polymarket agrees to it) comes from Polymarket US, with no account or key. It is sent
  the words you look for and which questions you follow, only once you look for or follow one, and nothing about your money.
- **Steps per request** (search Settings for it): the most model calls one request may use before it is stopped. It
  applies as soon as you press Enter or leave the field.
- **Before a new version first opens your things**, Mobius copies your settings, accounts, lists and conversations into
  `backups` in the [data folder](../getting-started/install.md#where-your-things-are-kept), and keeps the last three
  copies. A note in each says how to go back to it. Your documents get a checkpoint instead. What you delete later, such
  as a conversation, stays in those copies until three newer versions have come, or until you delete them. The list of
  pages you visited is never copied. When the copy can't be made, because the disk is full, Mobius says so at the top of
  the window and tries again the next time it starts.
- **Settings › Privacy › Remove my data** deletes everything Mobius keeps on this computer, then closes. It asks twice.

## Profiles

**Settings › General › Advanced › Profiles** keeps parts of your life apart, such as work and personal. Each profile has its own
conversations, notes, tasks, memory, schedules and settings. Downloaded local models are shared between profiles.

## Notifications

**Settings › Notifications** chooses when Mobius may tell you something while you are in another window: when it needs
you, and when a request finishes. **Quiet hours** holds all of them back between times you choose.

**By app** sets each app to **With sound**, **Without sound** or **Off**:

| App | When |
| --- | --- |
| **Calendar** | An event's alert comes |
| **Mail** | New mail comes, from people in your contacts or from everyone |
| **Messages** | A message comes, in every conversation that isn't muted or only to you. Services are asked once a minute while Mobius is in the background |
| **Tasks** | A task with a time is due |
| **Browser** | A download finishes |
| **Finance** | Something you asked to be told about happens |

A notice names who wrote, never what they wrote. On Windows, clicking one opens what it is about: the email, the
conversation, the task or the event.

**Keep the computer awake while working** (Settings ›
General) stops the computer sleeping while Mobius is working on a request: while it is plugged in, always, or never. It
starts as while plugged in.

## Reporting a security problem

Please don't report security problems in public issues. Use
[GitHub's private vulnerability reporting](https://github.com/BevActual/mobius/security/advisories/new).
