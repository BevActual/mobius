# Design pages

How Mobius looks and behaves, and why. This list says what each page is for and whether it is in the app yet, so that
nobody builds from a page that something newer has replaced.

## Which page wins

1. **The [design guide](guide.md)** is the one set of rules. Every other page here gives way to it. A change to a rule
   goes into the guide, in the same pull request as the change to the app.
2. **[Shaping Mobius](shaping-mobius.md#the-rule-app-or-feature)** decides whether something is an app or a feature.
3. **The page for an app or a part of Mobius**, below, adds the detail the guide leaves out.
4. **What the app does today** is in the [user guide](../README.md#user-guide) and the [app pages](../apps/README.md). A
   plan never overrides them.
5. **[The archive](../archive/README.md)** is history. Don't work from it.

When two pages disagree and this order doesn't settle it, the later decision stands. Fix the older page in the same pull
request, or move it to the archive with a line saying what replaced it.

**In** means in the app; the page explains how it works. **Partly** means some is in and the page says what is left.
**Plan** means not built.

## Rules and shared looks

| Page | What it is | State |
| --- | --- | --- |
| [Design guide](guide.md) | How everything looks and behaves | The rules |
| [Instrument](instrument.md) | Detailed reference for the Mobius panel, its composer and cards | In; the guide wins |
| [Shaping Mobius](shaping-mobius.md) | What is an app, what is a feature, agents and search across apps | The rule holds; the rest partly |
| [Layout families](layout-families.md) | Documents, triage and studio: the layout comes from the kind of work | Partly |
| [Panel layouts](panel-layouts.md) | An app with a second layout (the rest moved to the guide) | In |
| [Design mocks](mocks/README.md) | The mock-ups behind Instrument | Pictures only |

## The workspace

| Page | What it is | State |
| --- | --- | --- |
| [Spaces](spaces.md) | Grouping work across apps; replaced the Projects app | In |
| [What is open](work-tabs.md) | One list of what is open, across every app, and windows of their own | In |
| [Try it both ways](both-ways.md) | A space's work tried another way beside the real one, and one kept | Partly |
| [Live documents](live-documents.md) | One live copy of an open file in every tab and window | Partly |
| [The Desk](desk.md) | One place to start from, in place of Home, the list of open work and the launcher's window | In |
| [An app, with the Desk on](apps-and-the-desk.md) | How apps open, what they bring to the Desk, and their tools | Docs, Sheets and Slides first |
| [Ease](ease.md) | Setting Mobius up and changing it, made simpler | Partly |
| [Foresight](foresight.md) | Things ready before you ask, on the Desk | In |
| [Launcher](launcher.md) | Ctrl+K: go, open, do and ask | In |
| [Settings and launcher round](settings-launcher-round.md) | December's changes to both | Partly |
| [Settings: Accounts](settings-accounts.md) | The Accounts page, and Back and Forward | In |
| [Made for you](made-for-you.md) | Small cards Mobius makes of the person's own things, on the Desk and in answers | Partly |
| [Pieces](pieces.md) | Parts of an app shown beside other work | Partly |

## Mobius, the agent

| Page | What it is | State |
| --- | --- | --- |
| [Mobius the agent](mobius-agent.md) | How the agent and its panel grow | Partly |
| [Agent skills](agent-skills.md) | Checking its own work, reading documents, exact numbers | Partly |
| [Data analysis](data-analysis.md) | Statistics and charts on your own data | In |
| [Computer control](computer-control.md) | Mobius using other programs | In, on Windows |
| [Talk while it works](talk-while-working.md) | Steering a running turn by voice or text | In |
| [Mobius Live](mobius-live.md) | Talking with Mobius while it works, as one thing | In |
| [Floating Mobius](floating-mobius.md) | The one Mobius over other programs: the field that grows into the answer | In |
| [Instant](instant.md) | Where the time goes, and making it shorter | Partly |
| [Live game bench](live-game-bench.md) | Measuring Live by playing games | In use |
| [Task speed suite](task-speed-suite.md) | Measuring everyday tasks | In use |
| [Antigravity](antigravity.md) | Google's agent as a second one | In |
| [Models in the graphics card's memory](model-memory.md) | Which local model is loaded, and when | In; to be tried on a real card |
| [Better models](model-tuning.md) | Tuning local models | Plan; one experiment run |

## Voice and sound

| Page | What it is | State |
| --- | --- | --- |
| [Voice models](voice-models.md) | The models in use, and the numbers behind the choice | In |
| [Talking at the speed of a conversation](voice-speed.md) | Shorter waits when talking | In |
| [Voice designer](voice-designer.md) | Making and keeping voices | Partly |
| [Voice, audio and capabilities](voice-and-capabilities.md) | Voice features on your own computer | Partly; for the models, Voice models is newer |
| [Hearing sound](audio-understanding.md) | Mobius analysing music and voices | Partly |
| [Making sounds and loops](sample-generation.md) | Samples from a local model | Partly |
| [Making pictures and shots](pictures-on-this-computer.md) | Pictures and short shots from local models | Built; its program is published, and tried on one graphics card |
| [Making 3D models from pictures](models-on-this-computer.md) | A shape with its colors from a photo, a drawing or words, on your own graphics card | Built; its program is not published yet |
| [A whole film from one ask](film-from-one-ask.md) | A plan with prices, then every part made and put in the film | Built; not tried with real services |
| [Plug-ins in Music](plugins.md) | Hosting instruments and effects you own | Partly |

## Apps

| Page | What it is | State |
| --- | --- | --- |
| [Docs](docs.md), [Notes](notes.md), [Tasks](tasks.md), [Calendar](calendar.md), [Mail](mail.md), [Files](files.md) | The look of each app's November round | In |
| [Browser](browser.md) | History in the tabs panel | In |
| [Websites](websites.md) | How Mobius uses any website: what it asks once, and what it asks every time | In; tried on made-up sites |
| [Tell me when](tell-me-when.md) | Watching for what the person names: what is looked at, when it tells, what starts after | In; tried on made-up mail, pages and files |
| [Main browser](main-browser.md) | What it takes to replace Chrome | Partly |
| [Sheets and Excel](sheets-excel.md), [Slides and PowerPoint](slides-powerpoint.md) | What survives the trip in and out, item by item | Partly |
| [Lists](lists.md) | A database a team changes at once | In |
| [Knowledge as a wiki](knowledge-wiki.md) | Pages with kinds, facts, links and sources | Partly |
| [Messages](messages.md) | The look of Messages | In |
| [A phone line](phone-number.md) | Answering the calls you miss: what is said, kept and shown | Answering is in, tried on a pretend line; texts and calling out are next |
| [Contacts](contacts-app.md), [PDF](pdf-app.md), [Paint](paint.md), [Page layout (Publish before)](publish.md), [Motion](motion.md), [Recorder](recorder.md) | The plan each app was built from | In |
| [CAD: first plan](model.md) | CAD's first round, when it was called Model | In |
| [CAD and 3D (Scene before)](cad-and-3d.md) | The deeper CAD app, and the 3D scene app | Partly |
| [Circuits](circuits.md) | A circuit drawn, checked and tried out | In: drawing, Try it, the board, a case for it in CAD, and KiCad files |
| [Lab](lab.md) | Looking inside a small model, then testing and teaching one | Partly: Look; Test and Teach are next |
| [Small helpers](small-helpers.md) | Email sorted as it arrives, and documents and photos found by what they mean, by small models on this computer | In |
| [Play](play.md) | The game engine, the app over it, and the first game | Partly: making, changing and sharing small games |
| [New apps](new-apps.md) | Rooms, Notebook, Finance, Forms, Cards, Media, Passwords, Type | In: each app's first round |
| [Ideas for each app](creative-apps.md) | What to build into the apps there are | Partly; its new apps are built |
| [MP4 export](mp4-export.md) | Films through the system's own codecs | In, on Windows |

## Server and teams

| Page | What it is | State |
| --- | --- | --- |
| [Mobius Server](mobius-server.md) | Sync, sharing and how they are sealed | Partly |
| [One switch](one-switch.md) | Keeping one person's computers in step with no server to set up | Built |
| [Accounts](mobius-accounts.md) | Teams, people and sharing on a server you run | Partly |
| [Team calendars](mobius-team-calendars.md) | Calendars a team shares | In |
| [Team chat and meetings](mobius-team-chat.md) | How chat and calls sit on the server | In |
| [Our own chat and calls](own-chat-and-calls.md) | Why Mobius has its own, and what follows | Partly |
| [Jobs on a server](mobius-job-runner.md) | Work that goes on when the laptop is shut | In |
| [Mobius on a phone](phone.md) | One screen: what waits for you, and a place to ask | Partly; not tried on a real phone |

## The shell

| Page | What it is | State |
| --- | --- | --- |
| [Mobius's window on Chromium](cef-window.md) | Chromium draws the window | In, on Windows |
| [Chromium's sandbox](cef-sandbox.md) | Pages run sandboxed | In, on Windows |
| [Our Chromium build](chromium-patches.md) | The small changes we make, and which we don't | Partly |
| [App cards](app-cards.md) | Each app says once what it is, and the rest of Mobius reads it | Plan |
| [Looking at what another model made](checking-what-a-model-made.md) | How Mobius looks at a picture, shot, song or voice before it says it is done | Plan, not built |
| [Maps](maps.md) | One app from the street to the stars, and where its streets come from | Built; ways by car, bike and bus are not |
| [Handing work over](handing-over.md) | One menu, "Use in…", for every two apps that fit | Partly built: pictures, lines, formatted words |
| [Leaving Tauri](tauri-exit.md) | A thin shell of our own | Built |

## Adding a page

Add it to this list in the same pull request, and update its state here when it is built. A page that something newer has
replaced moves to the archive.
