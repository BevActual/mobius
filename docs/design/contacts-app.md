# Contacts app: plan

Andrew approved Contacts as a small app of its own on 2026-12-10, after the PDF app. Until now the address book had no
app: it showed only as person cards in Mail and Calendar, names offered while addressing, and Mobius's
`contacts.search` and `contacts.save` tools.

## What it is for

Keep everyone you know in one place, correct and whole: look someone up, add or fix their details, see what you have
going on with them, and bring an address book over from a phone, Google or Outlook (or send one back).

## Pieces

- **Files** stay as they are: one vCard per person in `workspace/contacts/<book>/<id>.vcf`, a book per folder, a
  CardDAV account syncing its books into folders of their own. Nothing new is stored beside them.
- **Host** (`crates/mobius-workspace/src/contacts.rs`) now reads and writes addresses (ADR), websites (URL), groups
  (CATEGORIES) and inline photos (PHOTO). A photo at a web address is never fetched. A save still rewrites only the lines
  of the fields it changes. It adds `card`/`replace` (Undo puts back a card's exact text), `add_book`, `move_to`,
  `import` (a `.vcf` of many cards; a known email, or a name already in that book, is left out) and `export`.
- **Window**: `ContactsApp.tsx` (sidebar, list, card, edit form, duplicates), `contacts-state.ts` (people, place,
  choice, the app's own Undo), `contacts-logic.ts` (birthdays, likely duplicates, merge, search; unit-tested).
- **Mobius** reads and changes contacts with the tools it already had, under `contacts.read` and `contacts.write`.

## Round 1 (this PR)

List with letter heads and search; card with Email, coming meetings and latest mail; add and edit every field, photo
included; address books (new, move between); groups; Birthdays soon; Duplicates with Merge; Bring in and Export `.vcf`;
multi-choose with Ctrl/Shift; Undo and Redo for every change.

## Later

- Anniversaries in Calendar are done too (round 2), beside birthdays ( `birthday-events.ts`, read-only, never written to a
  file, reminder on the day or the day before).
- Custom fields and phonetic names (related people, anniversaries and nicknames: round 2).
- Suggestions from Mail beyond Sent (people who write to you often); round 2 suggests people you write to.
- Mobius fills in a card from an email signature, shown dashed to keep or discard.
- vCard 4 writing where a book's server prefers it; contact photos from Gravatar only when asked.
- QR code of a card to share with a phone.
