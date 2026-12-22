# Knowledge as Mobius's Wikipedia

Andrew, 2 December 2026: "what if we make knowledge more like mobiuses wikipedia", and "it can be for general
knowledge as well". This page sets out what that means for the Knowledge app. Much of it is in
the app: pages with kinds and an infobox, links, sources and Check against sources.

## The idea in one paragraph

Knowledge becomes an encyclopedia that Mobius writes and keeps true, with a page for every thing that matters. There
are two kinds of page in one wiki: **your world** (people, projects, places, accounts, written from your own mail,
notes and files) and **general knowledge** (any topic you ask about or keep meeting, written from the web and
Wikipedia). Every fact cites where it came from, every page links to the others, and nothing Mobius writes lands until
you keep it. Mobius reads these pages before it works, so the wiki is also its memory, and one you can see and edit.

## What Knowledge is today

From [Memory and Knowledge](../guide/memory-and-knowledge.md): **How I work** (Mobius's memory, from `memory.md`,
with what it learned dashed under Waiting for you), each project's memory page, and your own pages. Pages are
Markdown in `workspace/wiki/` under Pages, Projects and Shared, with Versions from the checkpoints and Suggested
changes for shared pages. The local index and cited answers already search Knowledge pages
([shaping-mobius.md](shaping-mobius.md#rag-in-mobius-one-index-answers-that-cite)).

So the store, the index, versions and dashed changes exist. What is missing is a page for each thing, links between
them, citations on every fact, and Mobius writing pages on its own.

## Reference products

- [Wikipedia](https://en.wikipedia.org/wiki/Wikipedia:About): one article per subject, lead summary, infobox,
  references, internal links, "What links here", Talk and History.
- [Obsidian](https://obsidian.md/) and [Logseq](https://logseq.com/): local Markdown, `[[links]]`, backlinks, graph.
- [Notion](https://www.notion.com/) wikis: verified pages with an owner and an expiry.
- [NotebookLM](https://notebooklm.google/): answers grounded only in sources you gave it, with citations.

Mobius's difference: the pages write and check themselves from your own apps, and every change is dashed until kept.

## The page

Each page is still one Markdown file, with a small header Mobius and the app both read:

```markdown
---
kind: person            # person, project, organisation, place, topic, thing, me
about: world            # world (yours) or general
aliases: [Sam, S. Okafor]
facts:                  # the infobox
  role: Supplier contact
  email: sam@example.com
  last contact: 2026-11-28
checked: 2026-12-02     # last checked against sources
---

**Sam Okafor** runs supply at Veltro and is your contact for battery cells.[1]

## Work with you
...

## Sources
1. Mail · "Cell quote" · 2026-11-28
```

- **Lead, infobox, sections, Sources**, as a Wikipedia article. The infobox fields depend on the kind.
- **Links** are `[[Page name]]`. A link to a page that does not exist yet shows as a red link; Mobius can offer to
  write it.
- **Every fact Mobius wrote carries a numbered source**: a mail, note, doc, event, file, web page or Wikipedia
  article. A fact you typed yourself needs none.
- **How I work becomes the page about you** (`kind: me`), so memory and the wiki are one thing.

## The two kinds of page

| | Your world | General knowledge |
|---|---|---|
| **Examples** | Sam Okafor, Veltro, Kestrel project, your bank, your flat | Waveguide synthesis, Rust lifetimes, Japan rail passes |
| **Written from** | Your mail, notes, docs, events, files, messages, projects | The web (as Research does now) and Wikipedia |
| **Starts when** | A name keeps coming up across your apps, or you ask | You ask "explain…" or "make a page on…", or a topic keeps coming up in your work |
| **Leaves this computer** | Never, unless you share it | Only the search words, and only for topics, never your private facts |
| **Marked** | A quiet "Yours" mark | A quiet "General" mark and its sources |

The two kinds link to each other: "Waveguide synthesis" links to Music's String instrument page and the songs that use
it; "Veltro" links to "Lithium-ion cells".

## Where general knowledge comes from

- **The web, cited**, through the same search and reading Research uses; facts carry numbered sources.
- **Wikipedia, on demand.** Mobius fetches an article through Wikimedia's public API when you ask and writes your page
  from it, crediting Wikipedia. Wikipedia's text is CC BY-SA ([Wikipedia:Copyrights](https://en.wikipedia.org/wiki/Wikipedia:Copyrights)),
  so a page that copies from it keeps the credit and the licence note, and Mobius follows the
  [Wikimedia terms](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use) (an honest User-Agent, polite rates).
- **Offline Wikipedia, optional.** The person can download a Wikipedia ZIM file (the offline format Kiwix uses) and
  Mobius reads it with the `zim` crate (Apache-2.0 or MIT, checked on crates.io 2 December 2026). Kiwix and libzim
  are GPL ([libzim's licence](https://github.com/openzim/libzim)), so neither is embedded. Wikipedia is never bundled
  with Mobius.
- **Your models' own knowledge** is never a source on its own: a general fact without a citation is marked
  "unsourced" until Mobius finds one or you vouch for it.

## What Mobius does in Knowledge

- **Drafts pages**, dashed in the panel under **From Mobius**: a person you have mailed five times, a project's
  company, a topic you asked about twice. Keep, Edit first or Discard, as everywhere.
- **Keeps pages true.** "Check against sources" re-reads a page's sources and newer mail and notes, and offers fixes
  as dashed lines with the new source. A page shows "Checked 2 Dec" or "3 facts may be stale".
- **Answers from the wiki first**, then your apps, then the web, and says which ("from your wiki · Sam Okafor").
- **Links your apps to it.** Names in Mail, Calendar, Notes and Docs show as chips that open their page; hovering one
  shows the lead and infobox.
- **Never writes straight in.** Every page and edit waits dashed until kept, and History shows who changed what, you
  or Mobius, with Restore.

## Pages and views in the app

- **Panel:** Search, **From Mobius** (waiting), **You** (How I work), **People**, **Projects**, **Organisations**,
  **Places**, **Topics**, then your folders.
- **A page:** lead, infobox on the right, sections, Sources, and at the foot **What links here**. Toolbar: Read and
  Edit, History, Talk (your notes to Mobius about the page, such as "keep this short"), Check against sources.
- **Random page** and **Recently changed**, as Wikipedia, so the wiki is pleasant to wander.
- Later, a **graph** of links, as Obsidian.

## A team's wiki

A section of Knowledge is a folder, so it is shared like any folder (its "…" menu: Share…, Invite People…, People…,
Activity…), and a shared section is a team's wiki. In one, Recent changes names who changed each page last ("Team ·
Ann · 10:06 AM"), and a page says it under its text ("Last changed by Ann · Yesterday, 9:12 AM"), both read from the
folder's activity on its server (the last 30 days). A page's Version History… lists every kept version by who made it.
Later: a watch list (tell me when this page changes), a section's own front page, and who is reading a page now.

## Rounds

One app at a time, after the round in progress. Each round is one branch and one PR.

1. **Pages with kinds:** the header, infobox, `[[links]]` with red links, What links here, the panel by kind, How I
   work as the page about you. Existing pages keep working with no header.
2. **Citations and checking:** numbered sources on Mobius's facts, Check against sources, Checked and Stale marks.
3. **Mobius drafts pages:** from your apps (people, organisations, projects) and on request; chips in Mail, Calendar,
   Notes and Docs.
4. **General knowledge:** web and Wikipedia pages with credit, and the optional offline Wikipedia file.

Roughly L in all (four rounds).

## Questions for Andrew

- Should Mobius draft "your world" pages on its own when a name keeps coming up, or only when asked? The
  recommendation is on its own, dashed under From Mobius, at most a few a day.
- Is the offline Wikipedia download wanted? English Wikipedia without pictures is a large download, so it stays
  optional.
