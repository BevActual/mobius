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

## With the Desk on

Drawn in `123-app-redesigns/contacts.png`. With the Desk off (`useNoSide()` is false) the app is as it was: the list with
its letters, and the card under its wide color.

- **The list**: **Lately** first (at most five: written to, met, in a direct chat with, or reached from their card here
  in the last 45 days), then **Everyone** from A to Z. It is read when Contacts opens, so nobody moves while you look.
  Letters stand between people once there are more than 40. A birthday today says so under the name.
- **The card** (`PersonCard.tsx`): face, name, work and the time where they are. **Message** is the main button when there
  is a direct chat under their exact name; without one it is Email. Then Call, Email and Meet. Move, export and delete
  are under ⋯ beside the name; Edit and Share (email the card, save it as a file) are in the bar.
- **Between you** (`between.ts`): what waits first (an email a kept Get to zero plan said needs an answer, the next meeting,
  a task), then the newest. Five rows, with the rest behind Show more. Only what is certain is listed:
  - mail and meetings by an address on the card, one row for a conversation;
  - open tasks and documents that hold that address or the whole name, and tasks made from their mail, meeting or chat;
  - a first name alone, or a name two cards share, is not looked for.
  Mail is asked once for each address, and each answer is kept until its app says it changed.
- **Finding and places**: Search (Ctrl+F) opens a field over the list. Everyone, Birthdays soon, Duplicates, From Mail and
  the groups are under the name, with every address book in the list that opens from there.
- **A small window** shows the list or the card, with People to go back.

## Adding someone where you meet them

Other apps use one piece, so that nobody gets a second card:

- `ContactPanel` (`ContactPanel.tsx`): the person card. Give it `person` (a name, and an email or `''`), and a `phone` if
  they gave one. It shows their card, or **Add to contacts**. With no email it goes by the exact name and has room to
  type an address or a number. `onOpenCard` adds Open card.
- `AddPerson` with `useKnownPerson`: the button alone, for an app that shows the person its own way.
- `findPerson` and `addPerson` (`add-person.ts`): the same without a window. `addPerson` answers the card and an `undo`,
  or says in words why not. It also takes `org` and one postal `address`, as an invoice has them; a company already on
  a card stays.
- `useAddressSuggestions`: names for an address field, from Contacts and then from people you have written to in Mail.

A card with the same name but another address may be someone else, so the person is asked: Add to their card, or Someone
new. An address that is on a card already is never added to a second one.

In use: a sender's name and the number in their signature in Mail, a guest in Calendar, a writer in Messages.

## Later

- Anniversaries in Calendar are done too (round 2), beside birthdays ( `birthday-events.ts`, read-only, never written to a
  file, reminder on the day or the day before).
- Custom fields and phonetic names (related people, anniversaries and nicknames: round 2).
- Suggestions from Mail beyond Sent (people who write to you often); round 2 suggests people you write to.
- More of an email signature than its phone number: the company, the job, an address.
- vCard 4 writing where a book's server prefers it; contact photos from Gravatar only when asked.
- QR code of a card to share with a phone.
