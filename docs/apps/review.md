# Review

The Review app is now **Changes**, in Home beside Agents and Activity: see [Changes](assistant.md#changes).

## Dashboards

Live tiles from your other apps, in Database (it was called Views). Find it with Ctrl+K: "Dashboards" or "Views".

![Dashboards in Mobius](../readme/apps/views.png)

- **A dashboard** is a grid of tiles. Each tile shows something live from one app: **Mobius** (what waits for you and what
  is working), **Tasks** (due today, scheduled, flagged or all), **Calendar** (the rest of today, or the next seven
  days), **Mail** (unread in the inbox), **Notes** (the newest, or one notebook's) and **Next** (schedules that run
  next). Click a row to open it in its app.
- **Add tile** (+) in the bar adds a tile at the end, in the color of the app it reads. A tile's **…** menu (or a right-click)
  makes it wide or small, changes what it shows, moves it, or removes it. For a database tile, **Choose what it
  shows…** picks the table, the column beside each row and the number on top: how many rows, or a column's total.
  Worked-out columns can be picked like any other. **Edit**, beside it, shows a remove button
  on every tile and lets you drag tiles into a new order;
  **Alt+←/→** moves the focused tile. Removing a tile can be undone.
- **Show on the Desk**, in the bar, has its tiles on the Desk in place of your widgets. Press it again and they are back.
- **Keys on a tile:** Enter opens its app, Delete removes it, and Shift+F10 opens its menu.
- **A new dashboard** starts with the usual tiles. Dashboards are kept in folders in Database's Dashboards list, like notes.

Dashboards only point at things: the tasks, events, mail and notes stay in their own apps, and a dashboard never changes
them. Each is a JSON file in `views/<folder>/<name>.json`, so Mobius can make one ("Make a dashboard for the Kestrel build")
or add tiles to the open one. Its changes are marked at their left edge, to keep or discard.

## Comments

Comment on anything in Mobius, as you would in a design tool.

1. Press **C**, or click the speech-bubble button at the right of the tool row, to turn on comment mode. A dashed ring follows the pointer.
2. Click a thing (a cell, a mail message, a note's paragraph, a layer) to drop a pin and start a thread beside it.
3. Choose what the thread is for:
   - **Send to Mobius.** Its reply comes back into the thread, and keeping the change it made resolves the thread.
   - **Keep as a note for people.** Mobius does not read these.
   - **Delete.**

The Comments icon shows how many threads are open in the app, and the **Comments** panel lists them. Threads
are kept per document in a hidden `.comments` folder inside the document's own folder (a notebook, a
workbook's folder, a deck's folder), so they sync with it and everyone a shared folder is shared with sees
them. A document that sits straight in its app's folder keeps its threads in the workspace's own `.comments`
folder, on this computer only.
