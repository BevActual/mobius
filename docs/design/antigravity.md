# Google Antigravity, the second agent

Andrew asked on 2026-12-01 for Google Antigravity to work in Mobius the way Claude does, through its own CLI on his
plan.

## What Google's terms allow

Clause 6 of the [Antigravity terms](https://antigravity.google/terms?hl=en) was rewritten on 2026-11-30.

**Allowed:** running the unmodified Antigravity harness through its supported interfaces. That includes:

- wrapping it in a third-party UI over the Agent Client Protocol
- calling it as a tool or subagent
- headless CLI use
- configuring it with MCP servers, skills, rules and hooks

**Not allowed:**

- using its sign-in (OAuth tokens) inside other software
- modifying or bypassing the runtime
- using the harness as a raw model proxy for another agent loop
- sharing entitlements between people

A violation suspends Antigravity access only, not the Google account.

Note that the FAQ still had the old wording on 2026-12-01.

The terms decide how this is built. The Copilot route (`crates/mobius-claude/src/copilot.rs`) uses that CLI as one model call inside Mobius's own loop, with Mobius running the tools. That is the "raw model proxy" shape, so Antigravity cannot use it.

## How it works

- **Settings.** In **Settings › Gateways**, Google Antigravity is a plan row like Claude's. Choosing it routes new messages in the Mobius panel to Antigravity.
- **The session.** Each conversation is one `agy acp` process with one ACP session, started in the Mobius workspace (`crates/mobius-claude/src/antigravity.rs`, `crates/mobius-center/src/model/antigravity.rs`). Antigravity runs its own loop with its own tools.
- **No files or terminal from Mobius.** Mobius offers no file or terminal access of its own (ACP `fs` and `terminal` are off).
- **Sign-in.** The CLI keeps the sign-in. Mobius checks it only by asking the CLI for a session.
- **What reaches the window.** Answer text, steps, plans and the end of a turn arrive the same way as from Mobius's own agent. So each turn is checkpointed and can be reviewed and undone.
- **Permissions.** A `session/request_permission` shows on Mobius's approval card ("Antigravity wants to take this step: …"). Allow once, Always allow and Decline map to Antigravity's own options.
- **The transcript.** Mobius keeps a copy at `antigravity/<conversation>.json` in the data folder, so the conversation can be read again after a restart. Antigravity starts a new session with the next message.
- **Mobius's tools.** Each session gets an MCP server of Mobius's own, on this computer only, with a token of its own. It is passed in ACP `session/new` and offers Mobius's tools: mail, tasks, calendar, notes, the browser and the rest. Each call is decided by Mobius's core as if Mobius's own agent made it, so the person's approval mode, rules and grants all count. Anything that needs the person is asked once, on Mobius's card ("Mobius wants to …"). Antigravity's own question about one of these tools is answered yes by Mobius, which asks under its own rules instead, so the person is not asked twice.
- **Mobius's own helpers.** Suggestions, summaries, the quick model and ask-each never go to Antigravity. The core refuses them in words, and they keep using a quick model when one is set.

## Next

- **Model choice.** Offer Antigravity's own models and thinking level from the session's options.
- **Resume after a restart.** Pick up the same session after a restart with `session/load`.
- **Choice per conversation.** Choose Antigravity per conversation, or as an Agent's model in the Agents app, instead of only as the plan in use.
