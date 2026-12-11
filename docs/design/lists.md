# Lists: a database a team changes at once

Part of the work to stand beside SharePoint and Microsoft 365 (item 4 of the order: Lists). A SharePoint list is a
table a team fills in together. Mobius already has the table: the Database app, with its Data, Board, Gallery,
Calendar and Form views. What it lacked is the "together".

## Why a plain database cannot be shared well

A database is one SQLite file. Sync (docs/design/mobius-server.md) sends such a file whole, so when two people change
it at the same time, the round keeps both copies side by side. Nothing is lost, but the table has forked.

## What a list is

A list is the same database kept in another file, `databases/<name>.list.json`, in the shape sync already merges row
by row and field by field:

```json
{ "mobius": "list",
  "tables": [{ "id": "leads",
               "columns": [{ "id": "id", "type": "INTEGER", "key": true }, { "id": "name", "type": "TEXT" }],
               "rows": [{ "id": "r3f9c0a…", "cells": { "id": 1, "name": "Ana" } }] }],
  "choices": { "leads": { "stage": [{ "name": "Won", "colour": "green" }] } },
  "links": { "visits": { "lead": "leads" } } }
```

Tables, columns and rows are lists of objects that each carry a string `id`, so the round merges them item by item;
a row's `cells` is an object, so it merges cell by cell. No server work was needed, and a list in a shared folder
gets version history and activity like any other JSON file there.

| Two people at once | What happens |
| --- | --- |
| change different rows | both changes stay |
| change different cells of one row | both changes stay |
| change the same cell | the later change wins |
| one deletes a row, one edits it | the row is deleted |
| each adds a row | both rows stay; with a numbered key, the second gets the next number on every device |
| one adds a column, one edits rows | both stay |
| one renames a column or table | it reads as a new one: edits made to the old name at that moment are lost |

## How the app still speaks SQL

Database asks for everything in SQL, and so does Mobius (`db.query`, `db.execute`). So each device keeps a SQLite
copy of a list in `databases/.lists/` (a dot folder, which never syncs) and the code in
`crates/mobius-host/src/db_lists.rs` keeps the two the same:

- Before a list is read, a file that changed (sync wrote it) is brought into the copy.
- After a statement changed the copy, what that statement changed is carried into the file. If the file moved in
  between, only the statement's own changes are laid over what arrived.
- A row's rowid is each device's own number. A link column holds a rowid, so the file names the linked row by its id
  and each device turns that back into its own number.
- A table's numbered key (`INTEGER PRIMARY KEY`) is the rowid itself. It is kept in the file so every device shows
  the same numbers; two rows that were given one number on two devices are renumbered the same way everywhere (the
  file's order decides).

## What a list keeps, and what it does not

A list keeps tables with their columns (name, type, a numbered key, a plain default), rows, pick-list choices and
links. It does not keep views, triggers, indexes, `NOT NULL`, `UNIQUE` or other keys: a merge must never be refused
because a rule broke, so the rules are not there to break. A database with views or triggers cannot be made a list.
A list holds at most 20,000 rows and pictures in cells up to 256 KB each; larger data belongs in a plain database.

## In the app

- **New database** offers "A list a team can edit together". A name may start with a folder (`Team/Leads`), and
  databases and lists inside a folder of `databases/` are shown with it. A folder shared with people (Files, or
  Settings › Sync) is such a folder: a list in it is the team's.
- A database's menu has **Keep as a List for a Team**, and a list's has **Keep as a Plain Database**. Both keep
  every row, choice and link.
- A list shows a small "List" mark beside its name. Everything else is the Database app as it was.

## Not yet

- Sharing a list in one step from Database (make the folder, share it, move the list in).
- Seeing who is in a list right now, and their selection.
- Per-view settings (filters, sort, board grouping) that travel with the list: they are still each device's own.
- Forms that people outside the team can fill in.
