# ADR 0011: Apps describe themselves once

Status: accepted (2026-12-25), being built: Circuits and Tasks have a card. Completes the shared contract recommended in
[Shaping Mobius](../design/shaping-mobius.md#the-three-layers-right-in-shape-but-two-layers-are-missing).

## Context

Mobius has over thirty apps in one window, with one agent and one Keep and Discard. Each app is named by hand in about 48
shared files on both sides of the bridge, and the lists have drifted apart. The engine part that holds the center also holds
most apps' code.

## Decision

1. **Each app has a card**: one file of facts that the window and the engine both build in. The lists of apps are made from
   the cards ([App cards](../design/app-cards.md)).
2. **The engine decides from the card**, never the window. A card is part of the build and is not read from disk while Mobius
   runs.
3. **Apps stay in one program.** A job gets a program of its own only when it could take Mobius down with it. Film export and
   Music's sound engine stay where they are for now.
4. **The center becomes a part of its own**, which names no app, after every app has a card.
5. **Ids and workspace folders never change** once an app has shipped.

## Consequences

- A new app changes its own folder and one line elsewhere.
- While apps move over, a list is made from cards and from what is still written by hand. A test compares the two.
- Apps by other people become possible but are not decided. They could not be built in, so they would need their own
  permissions and a wall around them.
- Leaving Tauri ([ADR 0009](0009-chromium-draws-the-window.md)) doesn't depend on this: only the shell uses Tauri.
