# App cards

Every app says once what it is, on a card, and the rest of Mobius reads the card. Andrew approved this on 25 December
2026 ("Yes, all the steps in order"), to be built after the code clean-up. The decision is
[ADR 0011](../adr/0011-apps-describe-themselves.md).

**Plan.** Nothing on this page is built yet.

## Why

Adding Circuits, and adding Recorder, each changed 48 files that were already there. Most of those are lists of apps kept by
hand, and a list that is forgotten says nothing. On 25 December 2026:

- A space's rules offered 18 of the 33 apps that Settings has a level for (`RULE_APPS` in `Projects.tsx`).
- Paint and Messages had no level in Settings at all (`access.rs`).
- Circuits was missing where Mobius waits for a turn to be saved before the person's own change goes in
  (`edits_files` in `bridge.rs`), so Discard could have taken that change with it.

## Three parts, by who may decide

| Part | Where | Holds |
| --- | --- | --- |
| The card | `packages/shared/apps/<id>.json` | Facts both sides need. No code |
| The window's part | The app's folder in `apps/desktop/src/apps/` | Its icon, its page and its list, loaded when first opened, and how a new thing is made |
| The engine's part | The app's folder in `crates/mobius-host` | Its calls and its tools, and how it reloads after Undo |

Both sides build the cards in: Rust with `include_str!`, the window as an import. Nothing reads a card while Mobius runs, so
nothing outside Mobius can change what an app may do. The engine alone decides from a card; the window only shows it.

The clean-up leaves each app's calls in `bridge/calls/<app>.rs`, because they use the bridge's private fields. They move into the
app's folder when the app gets its card: its part is then handed only what it needs (its own files, a way to tell the
window, the settings it reads) and not the whole bridge. Without that, any app could reach any other through it. An
app's tools in `run_host_tool`, and its files in `mobius-workspace`, follow in the same change.

An id and a workspace folder never change once an app has shipped, whatever the app is called later. They are in people's
settings, files and permission rules.

## What a card holds

```json
{
  "id": "circuits",
  "name": "Circuits",
  "group": "Engineering and architecture",
  "also": "Electronics Schematic Circuit diagram Simulator",
  "colour": "#1f8a68",
  "things": [
    { "kind": "circuit", "one": "circuit", "many": "circuits", "folder": "circuits", "ends": ".json", "undo": "text", "sync": true }
  ],
  "mobius": {
    "read": [{ "can": "files.read", "in": "circuits/*" }],
    "change": [{ "can": "files.write", "in": "circuits/*" }],
    "guide": "docs/agent/circuits.md"
  },
  "gives": ["circuit", "picture", "table"],
  "takes": []
}
```

Tasks differs where it should: its thing is a list in `tasks/` ending in `.md`, Mobius reaches it through `tasks.read` and
`tasks.write` and not through files, and it takes a `task` from any app.

- **`things`** answers which app a file belongs to, what to call it, how it opens, whether it syncs and how its undo is kept.
- **`mobius`** is what the levels in Settings and the rules of a space are made from. An app with no `mobius` part has to say
  why in `"mobiusNone"`, so that leaving it out is a choice.
- **`gives` and `takes`** are for handing work over (step 3). They stay out of the first two cards until that step.

## What reads it

| Today | Reads instead |
| --- | --- |
| `AppId`, `APPS`, `--app-<id>`, `app-tiles.css` | `id`, `name`, `group`, `also`, `colour` |
| `appOf`, `SCOPE_FOLDERS`, `NAMES`, `APP_IDS`, `APP_OF_KIND`, `describeFile`, `FOLDERS` in `work-tabs.ts`, the same maps in `useOpening.tsx` and `useSpaces.tsx` | `things` |
| `RULE_APPS`, `ACCESS_APPS`, `APP_ACCESS_APPS`, `capabilities` in `access.rs` | `mobius` |
| `FOLDERS` in `mobius-sync`, `reload_after_undo` in `steps.rs` | `things` |
| `APP_GUIDES` in `workspace_guide.rs` | `mobius.guide` |
| The app's lines in `call` and `run_host_tool`, and `edits_files` | The engine's part: each call says whether it looks or changes |

A call that says neither counts as a change. That is the safe side: at worst Mobius waits a moment before a look.

The words that explain each level in Settings stay written by hand, beside the app. They are sentences for people.

## Order

1. **Circuits and Tasks.** Circuits is one of the plainest apps and Tasks is tied to the most others, so between them they show
   whether the card is right. First a test that compares every list above with `APPS` and names what is missing, with a reason
   for each app left out on purpose. Then the gaps. Then the two cards, with the lists made from cards plus what is still
   written by hand.
2. **Every other app**, a few at a time, each by its own thread. A list written by hand goes away when its last app has a card.
3. **Handing work over**, from `gives` and `takes`.
4. **The center on its own**, with a build that fails when it names an app.

## Checks

- Starting Mobius and switching apps are measured before and after each step ([Speed](../developers/speed.md)).
- Saved settings from the last release still open with every level and rule as it was.
- The rules sent to the core for a given setting are the same, letter for letter, before and after an app gets its card,
  except where a gap is closed on purpose.
- [Adding an app](../developers/adding-an-app.md) shrinks with each step.
