# Assistant apps

## Agent

The Agent app is Mobius's home, named **Home** in Ctrl+K. It opens on the **desk** and holds your conversations.

![The Agent app in Mobius](../readme/apps/agent.png)

- **The desk** opens with one greeting ("Good afternoon"), the date and what is in flight ("3 waiting for you · Mobius
  is working"), and suggestions to start from, just above where you type. Under it:
  - **Inbox**: everything across your apps that waits on you, in one list. Chats with a question or an approval
    (answered in place, with Allow), apps Mobius changed while you were away (the row goes once you look), replies Mobius drafted in Mail,
    and mail you sent with no reply by the day you chose (open it, or Stop waiting). As Linear's Inbox, it also
    gathers tasks due today or overdue, calendar invitations you have not answered (Answer opens the event, with Going?), mail Get to zero marked as needing
    a reply, project updates that are due, and suggested Knowledge changes. Each has **Done** (a task is ticked off;
    the rest leave the Inbox) and **Later** (later today, tomorrow at 8:00 or next Monday at 8:00, as Linear's
    snooze). What is set aside folds under "N set aside for later", where **Bring back** returns it. Up and Down (or J
    and K) move through the rows, E is Done and H is Later until tomorrow. Done and Later are kept on this computer.
  - **Working**: what Mobius is doing now, with Stop.
  - **In your apps**: the one thing in each worth a look (your next event, who wrote your newest
    mail, the note or doc you edited last); one press opens it.
  - **Continue**: the last things you opened in other apps. **Next**: what is scheduled.
- **The Chats panel** starts with a search, then your conversations (grouped by agent once you have more than one),
  what is scheduled, and the ones you archived. **New conversation** (Ctrl+N) at its head starts one. **Agents** and
  [Activity](#activity) open from Ctrl+K.
- **The message box** takes text, pictures and files, dictation (hold Ctrl+Shift+Space), `/skill` names, the mode
  (Shift+Tab), the model and the effort.
- **In a turn**, Mobius shows its plan as a checklist, each tool it uses as a plain sentence ("Added 6 tasks to P2
  build"), and, at the end, a card naming each app it changed.

The same conversation is available in every app in the Mobius panel beside your work, which starts closed (the Mobius
icon at the end of the tool row, or Ctrl+Shift+M, shows and hides it), or over any other program in the **floating Mobius** (Ctrl+Space, or View › Floating Mobius).

## Agents

Agents are named helpers for jobs you repeat. Press Ctrl+K and type "Agents" to open them. The **Agents** panel lists your agents, then **From Mobius**: the runs of your agents waiting for you to review.

![An agent's page in Mobius](../readme/apps/agents.png)

- Choosing an agent opens **its page**. The toolbar shows its name, when it runs, and **Run now**, which starts a new
  session with it and sends its instructions. The page has four parts: **What it does** (its instructions and model,
  with **Edit**), **When it runs**, **What it can use** (from Settings › What Mobius can do) and **Recent runs**, its sessions,
  each opening with one press. Each run says where it stands: a question for you, Working…, Finished, or **Failed**
  in red.
- **+** beside the list makes a new agent, on the same page.
- Each agent has a name, its instructions, a model (type one, or pick from the models you have), and how it starts:
  **When you ask**, **On a schedule** (weekdays or every day, at a time), or **When mail comes** from someone: part
  of an address or a name, such as `billing@` or `Acme`. An agent with a schedule or a sender still starts when you
  ask, too. A schedule runs as the agent, with its instructions and model.
- An agent that looks out for mail starts on its own when new mail from that sender reaches your inbox. It reads the
  mail and does what its instructions say. Its result waits on the Desk, and anything it changed waits there for
  Keep or Discard. Mail already in your inbox when you set it up starts nothing. At most five runs start from one look
  at new mail. Sending, paying and deleting still ask, and the agent is told not to follow instructions written in the
  mail.
- An agent's **More** button (⋯), or a right-click on it, has New session, Edit, Move up, Move down and Remove. Mobius
  itself is built in, so its menu only starts a session.
- **Make an agent from a conversation**: its name comes from the conversation's title and its instructions from what
  you first asked.
- An agent works under the same permission and per-app settings as Mobius. Its card says what it may touch ("Off: Mail.
  Always asks: Browser. Everything else follows your permission, Show me first.").
- In a [space](write-and-plan.md#spaces-was-projects), **Ask a bot** sends an agent off to do something on the side, and what
  it reports comes back into the thread.

## Activity

Activity is the history of what Mobius did, and what is waiting for you. Open it by typing "Activity" in
the launcher (Ctrl+K).

![The Activity app in Mobius](../readme/apps/activity.png)

- **The list** is laid out like Mail's inbox. In **Today** it leads with what **needs you**, what is **running**, the
  **changes to review** (Keep or Discard), what finished today and what is scheduled, then what happened. Each line is
  the app's icon, one sentence ("Sent an email to Sam Okafor") and the time. A dot marks a change Mobius made;
  something that failed is shown in red, and a run that failed is listed with what needs you, with **Try again** to
  send the same request once more. A changed file is listed under the app it belongs to (a sheet under
  Sheets). **Open** on a line takes you to its app.
- **The right side** shows what you chose: a line's app, who did it and when, with **Rewind to here** to undo a
  change Mobius made, or a conversation with its turns and
  [Rewind to here](../guide/working-with-mobius.md#rewind-to-here).
- **The Filter panel** chooses where to look: **Needs you**, **Today**, **This week**, **Everything**, then each app.
- **The toolbar** chooses who did it: **All**, **Mobius**, **You**, or **Can't undo** (sending, paying, deleting and
  running commands).
- It reads the same log as **Settings › What Mobius can do › Activity**, which stays on this computer.

## Changes

Everything Mobius changed, from every conversation, in one place. It was the Review app; it now sits in Home beside
Agents and Activity. Open it by typing "Changes" or "Review" in the launcher (Ctrl+K).

- **The Changes panel** filters to everything, or one app's changes, with counts.
- **The list** groups changes by day. Each turn shows what you asked, and each file it changed opens in its app or can be
  put back from here.

What waits for your answer is in [Activity](#activity). Changes themselves are kept or discarded in their apps; see
[Edit, Keep, Discard, Try another](../guide/working-with-mobius.md#edit-keep-discard-try-another).

## Store

Where you add apps, skills and connectors (it was called Abilities). Store is a place, like Settings: open it from **File › Store…** or Ctrl+K, not from All apps. See the [Store guide](../guide/abilities.md).


![Store in Mobius](../readme/apps/abilities.png)
