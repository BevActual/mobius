# What people want from a workspace like Mobius

Read 2026-12-11 from 21 public pages: review sites, forums, news on government migrations, and vendor surveys. It is
desk research, not interviews. Vendor surveys (Notion, ClickUp, Workday, Microsoft, CoreView, ShareGate, Nextcloud) sell
something related, so their numbers show direction, not size. Nobody has been asked about Mobius itself.

## The short version

People do not ask for more apps or more features. They ask for five things, in this order of how often and how
strongly they come up:

1. **My files must survive the round trip with Word, Excel and PowerPoint.** The strongest and best-evidenced want.
2. **It must not break, and it must not need an administrator.** The top complaint about every self-hosted rival.
3. **One place, not a bundle.** Shared sign-in, sharing, search and notifications across everything.
4. **AI that does recurring work inside the tools, and that I can check.** Wanted by nearly everyone, delivered to few.
5. **My data stays mine.** Readable files, offline use, no lock-in, and for Europe, out of reach of foreign law.

Price is why people start looking. These five are why they stay or go back.

## 1. Files that survive the round trip

- Denmark's Ministry of Digitization moved 38 people from Microsoft Office to Collabora in summer 2025. They
  complained about styles and paragraph formatting, blank pages and tracked changes. The pilot was dropped in
  February 2026 (Collabora disputes that it failed on technical grounds). [Cybernews](https://cybernews.com/tech/denmark-microsoft-collabora/)
- "The formatting tax": tables move, fonts are swapped, spacing changes, tracked changes show differently, and the
  person you send to uses Word. [Logicity, June 2026](https://logicitytech.com/en/blog/why-open-source-office-suites-still-lose-to-microsoft-365)
- What blocks a switch is the same list everywhere: Excel macros and big models, shared calendars and delegates,
  Teams meetings and channels, SharePoint team folders, and mail. [Switching guide](https://hackceleration.com/labs/switch/microsoft-365), [European Purpose, 2026](https://europeanpurpose.com/news/smbs-replacing-microsoft-365)
- A Swiss study found openDesk cannot yet fully replace Microsoft 365, partly because it only runs in a browser.
  [Cybernews](https://cybernews.com/tech/switzerland-microsoft-opendesk/)

Evidence: strong. A real government pilot, and every migration guide names the same blockers.

## 2. It must not break, and must not need an administrator

- Nextcloud users: upgrades break apps, two big releases a year is too many, version history is weak, team basics
  are missing, running it is "fragile". [Nextcloud forum](https://help.nextcloud.com/t/my-main-issue-with-nextcloud/237205.md)
- G2's summary of 198 Nextcloud reviews (4.4 of 5): liked for control of data; disliked for hard setup, slow big
  libraries, sync conflicts, weak phone apps, and apps breaking on update. [G2](https://www.g2.com/products/nextcloud/reviews?page=2)
- Hacker News on self-hosting: the office suite was the hardest thing to set up and keep running. [HN](https://news.ycombinator.com/item?id=50657993)
- "The setup is too demanding for average users." [ITdaily, October 2026](https://itdaily.com/blogs/software/microsoft-office-alternatives-tested/)
- Nextcloud's own words: government and business buyers "are mostly concerned about stable, reliable and
  well-tested software". [Nextcloud](https://help.nextcloud.com/t/why-organizations-migrate-from-microsoft-365-in-2025/227911/3)

Evidence: strong, and consistent across users, reviewers and the vendor.

## 3. One place, not a bundle

- The usual open stack is five products (Nextcloud, OnlyOffice or Collabora, a mail host, Element, Jitsi). Nextcloud
  says such bundles fail on fragmented identity, sharing, search and notifications. [European Purpose](https://europeanpurpose.com/news/smbs-replacing-microsoft-365), [Nextcloud, March 2026](https://nextcloud.com/blog/how-to-successfully-replace-big-tech-platforms-with-an-open-source-collaboration-platform/)
- Microsoft has the opposite problem: sprawl. 65% of organisations have no automatic way to retire dead
  workspaces; permissions are easy to lose track of; search is weak. [ShareGate 2026, n=943](https://sharegate.com/state-of-microsoft-365/chap-4), [TechTarget, 2024](https://www.techtarget.com/enterprise-software/tip/7-SharePoint-problems-that-spur-customers-to-leave-the-platform?amp=1)
- 77.5% of workers would be indifferent or relieved if half their AI tools vanished. [ClickUp, 2025, n=1,000+](https://clickup.com/blog/ai-sprawl-survey/)

Evidence: medium. Mostly vendor-sourced, but both sides of the market say it.

## 4. AI inside the tools, that can be checked

- 93% call AI essential and 80% would switch for it; only 20% say it is deeply built into their tools. Top wishes:
  project updates that write themselves (53%), knowledge pages that stay current (45%). 40% lack review and
  approval steps. [Notion, February 2026](https://www.notion.com/blog/everyone-wants-ai-that-isnt-enough)
- Copilot: about 20 million paid seats of 450 million, and 20 to 30% of those used weekly. [Digital Trends, July 2026](https://www.digitaltrends.com/computing/microsoft-pushed-copilot-everywhere-but-barely-anyone-bought-it-and-even-fewer-use-it-report/?.tsrc=rss)
- 66% of organisations paused Copilot for fear it would surface confidential SharePoint files. [CoreView, July 2026, n=279](https://itbrief.news/story/two-thirds-of-firms-delay-copilot-over-sharepoint-risks)
- Only 24% of workers are comfortable with AI working in the background without their knowing. [Workday, 2025](https://www.techradar.com/pro/dont-call-ai-agents-boss-survey-finds-workers-welcome-ai-but-still-want-clear-boundaries)
- 79% say prompting effort is out of proportion to what comes back. [ClickUp](https://clickup.com/blog/ai-sprawl-survey/)
- 65% of AI users fear falling behind; 13% are rewarded for using it. [Microsoft Work Trend Index, May 2026](https://www.geekwire.com/2026/microsofts-new-research-finds-an-ai-paradox-holdin)

Evidence: medium. All vendor surveys, but they agree, and the Copilot seat numbers are Microsoft's own.

## 5. My data stays mine

- Schleswig-Holstein moved 40,000 public servants off Microsoft 365: 9 million euros once against 15 million a
  year in licences. Switzerland pilots openDesk on 3,000 desks in 2027. Germany's chancellery and France follow.
  The reason given is control, with cost second. [Irish Times, February 2026](https://www.irishtimes.com/world/europe/2026/02/14/a-small-german-states-quiet-revolt-against-microsoft-and-what-it-means-for-europe/), [Cybernews](https://cybernews.com/tech/switzerland-microsoft-opendesk/)
- Microsoft raised business prices in mid-2026 (Standard $12.50 to $14; with Copilot $23.50). [Switching guide](https://hackceleration.com/labs/switch/microsoft-365)
- Individuals choose Obsidian for plain files on their own disk, offline use and no lock-in; those who leave it
  want instant AI and easy starts. [remio, a rival, unverified numbers](https://www.remio.ai/post/obsidian-gains-ground-while-ai-note-apps-chase-simplicity-4)

Evidence: strong for European public bodies, weaker for small businesses in the US.

## Where Mobius stands

| Want | Mobius today | Gap |
| --- | --- | --- |
| Round trip with Office | Tracked changes, comments, alignment, cell looks, formats, rules, charts, notes, slide shapes and look all travel, in tests | **Largest.** Nothing has been opened in real Word, Excel or PowerPoint. Docs has no fonts, text colour or sizes. No macros. No merged cells. A Word file's own styles and headers are not kept on save |
| Does not break, no administrator | Desktop app, files on disk, checkpoints, one server binary with built-in TLS | **Large and unmeasured.** No upgrade test on real, old data. Sync has not run for weeks on real devices. Server setup has not been timed by someone who is not us |
| One place | 21 apps, one sharing model, one search, one agent | Small. Chat, calls and meetings are not built, and they are on every blocker list. Shared calendars are untested with a team |
| AI that can be checked | The agent lives in every app; every change is dashed until Keep; nothing is sent or acted on alone | **Our lead.** Missing: recurring jobs (updates that write themselves), and a shared review step for a team |
| Data stays mine | Markdown, CSV and JSON on disk, offline, MIT, end-to-end sealed sync, self-hosted | Small. No phone app, no web view |

## What I would do with this

1. **A real-Office pass before more fidelity rounds.** Open our exported files in real Word, Excel and PowerPoint on
   the PC, and open ten real-world files from each in Mobius. One afternoon; it turns the largest gap from unknown
   into a list.
2. **Fonts, text colour and size in Docs.** The Danish complaints were about styles and formatting first.
3. **An upgrade and soak check.** A saved workspace from each release opened by the next; sync left running for a
   week on two machines.
4. **Recurring agent jobs** ("write the weekly update from Tasks and Mail every Friday"), since it is the top wish
   and plays to what we already have.
5. Keep macros out. Nobody replaces them well; say so plainly and keep the file's macros untouched on save.

Not covered here: Google Workspace users, schools, and what people on phones need. Each would need its own pass.
