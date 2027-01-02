# Browse and find

## Browser

A full web browser, with Mobius able to read and work on pages for you.

![The Browser app in Mobius](../readme/apps/browser.png)

- **The toolbar** has back (Alt+Left), forward (Alt+Right) and reload (Ctrl+R), the address (Ctrl+L; the site in full
  ink, the rest of the address in gray) and the star. Everything else about the page (Save to Read later, selected text,
  pin to the Tabs list) is in **⋯**. The address suggests open tabs, bookmarks and history as you type.
- **The Tabs list**, at the left, holds New tab (Ctrl+T), a search for your tabs and bookmarks, then **Tabs**, **Pinned**, **Read
  later** and **From Mobius**. Each tab is a plain row whose buttons (pin, duplicate, close)
  show when the pointer is on it, and right-clicking a tab gives the rest. Drag a tab to reorder it or across the line
  to pin it. The Mobius mark shows only on tabs Mobius opened or is using; **From Mobius › Opened for research** shows
  just those.
- **The list folds away** as in Notes, Tasks and Files: the button after the app's icon, or **Alt+L**, hides it and brings it
  back, and Mobius remembers which. While it is folded your pages stand in the bar. The open one is the address, with the site and
  the page's title; the others are small tabs beside it, and pinned ones are their icon alone. Click one to show it,
  middle-click to close it, right-click for the rest, and drag to reorder or pin. When they do not all fit, a number says
  how many pages there are and opens the list of all of them. In a small window the list opens over the page. The icon at the start of the address
  opens what you can do with the page: Reader, Find, zoom, split view, Copy link, Save as PDF, Print and more. The shield and
  Reader show in the address when the pointer is on it. A page that is not encrypted says **Not secure**.
- **A new tab** opens Mobius's start page: your favorites, other sites you visit most, and your reading list. It is drawn
  by Mobius, so none of it is shown to a web page.
- **Bookmarks** with the star beside the address, **Find** (Ctrl+F), downloads and history. To pin a page, right-click
  its tab and choose **Pin tab**. **Reopen closed tab** is in the same menu (Ctrl+Shift+T).
- **Mobius on the page.** Ask about the page, or select text and act on it. Right-click the words you selected: **Use
  in…** puts them in a new document, note or deck or one you have, quoted with a link back to the page. In a document or a note they go at the end while
  you stay on the page: the bar says **Added to** and its name, and **Open** goes there. **Save to Notes**,
  **Make it a task** and **Ask about it** are there too. Opening a site the agent hasn't been allowed
  asks first. Mobius can also [use a site for you](../guide/websites.md): it asks once for the site and the task, and
  again before anything is sent, paid or agreed to. When a page needs a sign-in, you sign in yourself.
- Pages are shown by Chromium (CEF) on Windows, or by the system web view in a build without it.
- **Your main browser**: **Settings › Apps › Browser › Default browser** makes links from other programs open in Mobius. **Bring
  over from another browser**, under Bookmarks there, copies bookmarks and history from Chrome, Edge or Brave.
- **Block ads and trackers** (off until you turn it on, in **Settings › Apps › Browser › Privacy**): pages load without adverts and
  without what follows you from site to site. The shield beside the address says how many were left out; press it to
  allow them on a site that needs them, and again to block them. What to block comes from EasyList and EasyPrivacy,
  which Mobius fetches from their makers every few days while this is on; the matching happens on your computer. The
  empty boxes adverts leave behind close too, except in a page inside the page. What a site's background worker loads is
  not blocked.
- **Extensions**: add Chrome extensions, such as Bitwarden or 1Password, from the Chrome Web Store. Their buttons sit in
  the toolbar.
- **Private tabs** (Ctrl+Shift+N, or right-click a tab) keep no history, and forget their cookies when the last one
  closes. They wear a mask, and a Private mark shows by the address.
- **The bookmarks bar** (Ctrl+Shift+B) sits under the address, and the **bookmarks manager** (Ctrl+Shift+O) sorts bookmarks
  into folders.
- **History** (Ctrl+H, or History in the Tabs panel's ⋯) shows the pages you visited in the Tabs panel, under Today,
  Yesterday and each earlier day, with a search. A click goes there in the open tab, a middle-click opens a new tab, and
  right-click copies the address or removes the page (or Delete on the row). **Clear history…** asks first. Escape or the head goes back to
  your tabs. Searching your tabs (Ctrl+Shift+A) also finds pages you visited before, under History.
  History starts with **Recently closed**: tabs you closed, or Today cleared, open again with a click.
- **Ctrl+Shift+C** copies the page's address.
- **Folders**: right-click a tab and choose **New folder with tab** to keep pinned tabs together, as in Arc. A folder opens and closes with a click; right-click it to rename or delete it.
- **Zoom**: Ctrl+= and Ctrl+- zoom the page and Ctrl+0 resets it. Each site keeps its size; the address shows it, and a click resets it.
- **Sound**: a speaker shows on a tab playing sound. Click it, or choose **Mute tab** from the tab's menu, to mute that tab.
- **Idle tabs rest** (Windows): a page you have not looked at for two hours gives its memory back and its icon turns gray. Click the tab and it loads again, scrolled to where you were, with Back and Forward as before. Pinned and private tabs never rest, nor do pages that are playing sound, that may use your camera, microphone or notifications, or that you have typed into. Turn it off in **Settings › Apps › Browser › Rest idle tabs**.
- **Air Traffic Control**: right-click a tab and choose **Always open <site> in <space>**, and links to that site open in that space from then on. Tabs options lists them.
- **Peek**: Shift+click a link, or follow a link off a pinned tab's site, to see it in a card over the page. **Open as tab** keeps it; Escape closes it.
- **Split view**: right-click a tab and choose **Open in split view** to show it beside the page you are on, or press **Ctrl+Shift+=**. Drag the divider to resize; **End split view** (or Ctrl+Shift+= again) goes back to one page.

Settings: **Settings › Apps › Browser** (default browser, idle tabs, page zoom, spelling, cookies and other privacy choices, downloads,
allowed sites, local addresses, bookmarks and history).

## Mail

Your mail, mirrored to this computer, sorted for you, with drafts Mobius can write and you send.

![The Mail app in Mobius](../readme/apps/mail.png)

- **Accounts** are on Mail's page in **Settings › Apps**, and sign in with an app password. Ready-made settings for iCloud, Fastmail, Gmail and Yahoo, or any provider by its IMAP and SMTP servers.
- **New mail shows as it comes.** Mobius keeps a quiet connection open to each account's server, which says when a message arrives. A server that can't is read every five minutes, and **Check for mail** reads it now. What you send is put in the account's own Sent mailbox, so it is there on your phone too.
- **The Mailboxes panel** holds New message, Search, your mailboxes (Inbox, Drafts, Flagged, Sent and Archive), Labels, and From Mobius. Flagged and Archive gather your flagged and archived mail.
- **The list** shows each conversation in two lines: who it is from (with how many messages it holds) and the date, then the subject and its first words. Unread mail is in bold with a small dot. Hover a row for Done and Later. A short list ends with one line and New message.
- **Older email:** Mobius keeps about the last 45 days on this computer. For more, press **Show older email** at the end of the Inbox, Sent, Flagged or Done and go on scrolling. A search looks on your mail server too, through every word of each email, and shows what it finds under **Also on your mail server**. An older email can be read, answered and forwarded; it stays on the server as it is, unread ones too. Mobius can look there as well when you ask it to find an old email.
- **Split tabs:** the Inbox opens on Important, then your own splits, Waiting and Other (Tab and Shift+Tab move between them). **+** after the tabs makes a split of your own: a name and a search (`from:github.com`, `to:team@…`, `subject:invoice`). It gets a tab with its unread count, and what it finds leaves Important and Other; a message two splits find goes in the first. Right-click one to change or remove it. Up to eight, kept in your settings.
- **Conversations:** opening one shows its latest message, with the earlier ones folded above it; click one to read it. Done and Later act on the whole conversation. A conversation of three or more messages starts with one line from Mobius on what it is about and where it stands; it is made once by the quick model and kept, and stays away when no model is set up.
- **Invitations:** a calendar invitation shows at the top of its message with what, when, where and who sent it, and **Accept**, **Maybe** and **Decline**. Your answer goes to the organizer (an iCalendar reply, from the account it came to) and the event goes in your Calendar, or comes out of it on Decline. You can change your answer later. An invitation that was called off says so.
- **Attachments** are chips under the message with their size. Click a picture, PDF, list (CSV) or text to look at it there; the
  arrow keys go to the next. A Word, Excel or PowerPoint file opens in Docs, Sheets or Slides, as your own copy. Anything
  else is saved to Downloads. Right-click for all of these. Programs are never opened or saved. In a message you write,
  paste a picture to attach it, or choose **Attach** and then **From Mobius…** for a document, workbook or deck of yours.
- **Deadlines** such as "by Wednesday" are underlined. Click one to make a task of what is asked, due that day. For any
  email, **Make a task…** is under its ⋯.
- **Labels:** Mobius sorts the Inbox into Primary, Transactions and Updates; the Inbox shows them all. Move a message to another from its ⋯ or its right-click menu. Labels are folded at the end of the list until you open them.
- **The bar** has what you do all day, as icons: Write, Reply, Done, Later and Delete. The rest is under the **⋯** on the email itself: Reply all, Forward, Flag, Mark as unread, Print, moving it, and making a rule. Checking for mail, rules and the away reply are under the mailbox's name at the top left. Done, Later and Delete can be undone from the note that appears at the bottom. Right-click a message in the list for the same actions without opening it.
- **With nothing open**, the right side shows your day: what is on the calendar and what waits for a reply.
- **Replies quote the message** under where you write, and forwards carry who it was from and to, and its attached files (not programs, and not the pictures inside the message's text).
- **Print** (Ctrl+P, or the email's ⋯) puts the open message on paper as you see it, under its subject, sender and date.
- **Keys:** the up and down arrows (or J and K) move through the list; E archives, R replies, Shift+R replies to all, F forwards, S flags, U marks it unread and H brings the message back later. C writes a new message and / goes to Search. G then a letter goes to a place: I Inbox, S Flagged, T Sent, D Drafts, E Done, H Later, W Waiting, # Trash. X chooses a conversation (or Ctrl+click, Shift+click for a run); with some chosen, E, #, S and U act on all of them. Menus and tooltips show each key. In Mail, C writes rather than turning on comments; find Comments with Ctrl+K.
- **Email is shown safely:** no scripts, frames or style sheets from the web, and its pictures from the web wait until you press **Show pictures**, so the sender can't tell you opened it. **Always…** shows them every time for that sender, or for everyone at their domain; such a message then says so in a quiet line, with **Stop** to hide them again. Shown or not, tracking pixels (a hidden or 1×1 picture) never load. A link in a message opens in the Browser (with Ctrl, in the background), and keys like Ctrl+K still work after clicking in a message.
- **Suggested replies** sit under the message with a colored edge, marked Mobius drafted this, until you choose **Edit and send** (it opens as your draft), **Discard** or **Try another**. **From Mobius › Suggested replies** in the Mailboxes panel lists the ones waiting. A reply you kept, here or with Keep all, waits under the message it answers with **Send** and **Edit**.
- **A new number in a signature**: when someone in your contacts signs an email with a phone number that is not on their card, it shows under the email. **Add to card** adds it beside the ones already there, **Undo** takes it off, and **Not now** puts it aside on this computer. It is found here, without an AI model.
- **Take care of this** (in the Mobius panel with an email open) does the whole job in one ask: to-dos go to Tasks with their due dates, a meeting it asks for goes in Calendar (at the time the email names if you are free, otherwise at a free time it picks), and a reply is suggested. Each waits for you. What it made then shows under the email itself, with the day the meeting falls on, and **Undo** there takes it back.
- **Times and dates in an email** have a quiet line under them. Click one to see that part of your day, and add it to Calendar without leaving the email. The event keeps the email with it.
- **Get to zero** (in the Mobius panel while no email is open) proposes a plan for the whole inbox, dashed until kept.
- **Triage** (in the Mobius panel: *Triage the unread*, or *Triage this message* with one open) sends its turn in Mail's [Triage mode](../guide/working-with-mobius.md#app-modes): Mobius sorts into Reply, Later and Archive and drafts the replies, and never sends. Triage is also in the composer's Mode menu while you are in Mail.
- **Ask about your mail** in the Mobius composer: the answer lists the messages it came from, and each one opens.
- **Snippets:** text you write often (a thank-you, directions, a booking reply), put in a message at the caret from
  the Snippets button or Ctrl+; while writing. `{first name}` and `{name}` take the first person in To. Write and
  change them under Manage snippets, or save the message you are writing as one. They are kept on this computer.
- **Send later:** tomorrow at 8:00, Monday at 9:00, or when the person is usually on mail.
- **Formatting:** the message box shows what you write as it will read: bold, italic, links and lists, from the Draft
  tab's Bold, Italic, Link, Bulleted list and Numbered list or Ctrl+B, Ctrl+I, Ctrl+Shift+K (asks for the address),
  Ctrl+Shift+8 and Ctrl+Shift+7; typing `- ` or `1. ` starts a list. The buttons show pressed for what the caret is in.
  The draft is kept as Markdown. A formatted
  message goes out with an HTML part beside a plain text one (the words without marks; a link reads "text
  (address)"), so it reads well in any mail app; plain writing stays plain text. HTML you type is sent as the
  characters you typed, never as HTML. Your signature shows under the box, and a reply's quoted message or a
  forwarded one folds under it until you open it; they go out as Mail wrote them.

Mobius never sends mail itself. It writes drafts; you press Send.

**Kept in:** `workspace/mail/<account>/`, a copy of each account's recent Inbox and Sent mail, with your drafts.

## Contacts

Everyone you know in one address book: the same one Mail offers names from and Calendar invites from.

- **People**: everyone, A to Z with a letter for each, and the chosen person's card beside the list: emails, phones,
  addresses, websites, birthday, groups and a note, with their photo. At the top are **Email**, **Call**, **Meet** (a new
  event with them already invited) and **Website** (Call opens the app your computer uses for calls, such as Phone Link), the time where they are when their phone number says, their coming
  **Meetings** and latest **Mail**. Someone with no photo has their initials on a color that is theirs in every app.
- **Add** (Ctrl+N) adds someone; **Edit** changes them, with a photo cut to a square from any picture. A
  save changes only the fields you changed, so whatever else the card holds (from a phone or a server) is kept.
- **Address books**: each is a folder; **+** makes a new one. A CardDAV account (iCloud, Fastmail and others, in Settings
  › Accounts) syncs each of its books. **Move**, or a right-click, puts someone in another book.
- **Ask Mobius** about the person whose card is open, with the Mobius button at the top right: **Catch me up on** them,
  **Write an email**, **Prepare me to meet**. Their name, work, email addresses, birthday, groups and note go with what
  you ask, as a chip you can take off; phone numbers and postal addresses do not, unless Mobius looks them up.
- **Groups**: type groups on a card ("Family, Book club"); each group is listed in the sidebar.
- **More on a card**: a nickname (shown under the name), an anniversary, and related people (a spouse, a child, an
  assistant) by name. A related person who has a card of their own is a link to it. These are written the way phones
  read them (NICKNAME, X-ANNIVERSARY, RELATED), so they show there too.
- **From Mail** (shown when there is someone): people you have emailed at least twice (once is enough while you have
  fewer than 20 contacts) who are on no card, most written to first. **Add** makes a card with their name and address (Undo takes it off); **Not now** puts them aside on this
  computer.
- **Press and hold a name**, anywhere in Mobius, to see who it is: their card, next meeting and latest mail. Let go and
  it is gone. Slide onto **Email**, **Call** or **Meet** before letting go to do that. A first name works when only one
  person you know has it. From the keyboard, Ctrl+K and their name finds them.
- **Birthdays soon**: birthdays in the next 30 days, soonest first, with the age they turn when the year is known. Birthdays and anniversaries
  also show in Calendar, in its own **Birthdays** calendar.
- **Duplicates**: cards that share an email address, a phone number or a full name. **Merge** keeps the fullest card and
  adds everything the others have.
- **Bring in contacts**, under the app icon at the top left, takes a `.vcf` file from a phone, Google Contacts or Outlook: a person whose email address is already here, or
  whose name is already in that book, is left out, so the same file twice adds nobody. **Export**, in the same menu, saves the chosen
  people (Ctrl or Shift click to choose more), or everyone shown, as one `.vcf` in `Exports`.
- **Undo** puts back any change: an edit, a delete, a move, a merge or a bring in.

**Kept in:** `workspace/contacts/<book>/<id>.vcf`, one vCard per person, which phones and servers read as they are. See
the plan, [contacts-app.md](../design/contacts-app.md).

## Messages

Slack, Matrix, Teams chats and Telegram in one place, and chat and calls with your own team. Add it from **Store**.

- **Accounts** use each service's official API: Slack, Matrix (encrypted rooms and bridges included), Teams chats and Telegram. Until one is added, Messages says so. Signing in to some of them waits on Mobius being registered with the service ([what it needs](../reference/messages-sign-in.md)).
- **Conversations** has a rail down its left: **All conversations**, then **Mobius space**, then one mark for each account. The list beside it shows the chosen one's channels, then group and direct messages, most recent first. A number shows mentions, or else unread messages. **Find a conversation** narrows the list.
- **Mobius space** is your own space, run on this computer. The first time you choose it, Mobius downloads its server (about 44 MB, checked against a pinned hash) and shows the progress. After that it opens straight to its first channel.
- **Your team**: signed in to a [team](../guide/sync-and-teams.md#work-as-a-team) whose server has chat, you see its channels and people here, encrypted from end to end. **+** on the team makes a channel or starts a direct message, and a conversation can hold a call.
- **A channel** shows each person's messages together beside their face, yours on the right, with reactions. A message of one to three emoji is drawn large. **N replies** opens the thread in place, and **Back to #channel** returns.
- **Write** at the bottom. Enter sends and Shift+Enter starts a new line. Only you send: Mobius never sends a message.
- **When a message asks for your time** ("Lunch tomorrow at 12:30?"), its words are underlined. Press them to see
  whether you are free, in that day's calendar. **Reply** puts an answer in the box for you to send, and **Hold it** adds
  the time to Calendar.
- **Catch me up** (in the toolbar) attaches the open channel as someone else's words, which Mobius treats as data, as it does an email. It puts the ask in Mobius's box: at most five lines on what was said and decided, and a reply drafted to anything that waits on you, for you to send.

- **Ask Mobius about your chats** from anywhere ("anything urgent in Ops?"). It lists your chats and reads the ones it needs, as someone else's words. It has no way to send: a reply it suggests is yours to send.

**Kept in:** nothing beyond what the service gives back. Messages are read from the service as you open them.

## Research

Ask a question and Mobius searches the web from several angles, reads the best pages and writes a report with its
sources. The report is a page like any other, and follow-up questions add to it. What Mobius wrote waits for you to
keep.

![The Research app in Mobius](../readme/apps/research.png)

- **Reports** are on the left, and **Sources**, numbered as the report cites them, are on the right. Each is a panel you can hide or resize.
- **The toolbar** shows how many sources the report has and how many facts are marked as coming from the web. It also has **Edit**, which shows the report's text so you can change it.
- **While Mobius works**, the report shows each search it runs and each page it reads. When the report is written,
  they fold into one row ("Read 6 sources") that you can open again.
- **Each fact from the web** has a small number after it, the same as its place in Sources. Hover the number for the
  page's title and site, or click it to open the page.
- **Ask next** under the report suggests three follow-up questions. Choose one, or type your own below it.
- **What has been studied**, beside **A report** when you start, sorts the papers about a subject into a grid, so that you see
  which parts nobody has covered ([how it works](../guide/what-is-covered.md)).

**Kept in:** `workspace/research/`, each report a Markdown file.

**Research mode** in Message Mobius (Shift+Tab to it) does the same from anywhere and writes the report as a Doc in
Docs' Research folder. Beside the mode, **Look in** picks the web, the web and your own work (notes, docs and files),
papers, news or discussions, and **Depth** picks Quick, Thorough or Deep (rounds of searching, twenty or more
sources). Both are remembered for the next question.

## Reader

Reader is the Browser's reader mode: pages saved to read later, shown as plain readable text with where each came
from. Press **Reader mode** in the toolbar to keep the page in **Read later** and read it there; press it again to go
back to the page. Reader in Ctrl+K opens the same thing.

![The Reader app in Mobius](../readme/apps/reader.png)

- **Read later**, in the Browser's Tabs panel, lists the articles you kept, newest first: twelve, then **Show all**. The
  article you are reading shows as the current row. Ctrl+K finds any of them by name, and searching the panel also
  finds the finished ones.
- **The article** is set in a serif at reading width. Above its title, a quiet line says when you saved it and how many
  minutes are left; it opens where you stopped. The toolbar shows its title and the site it came from (click the site
  to open the original in the Browser).
- **In the toolbar:** Save a link, **Aa** (text size, sans serif or serif, and the page color: Match Mobius, Sepia,
  Gray or Night) and **Done reading** (E), which moves it to Archive, opens the next article and offers Undo.
- **Highlights:** select a passage and press Highlight (or H). They collect in the **Highlights** panel of the
  [inspector](../getting-started/tour.md#the-inspector), where each can be asked about and all copied to Notes. **Ask Mobius** on a
  selected passage starts a message with it quoted, the article attached.
- **J** and **K** move to the next and previous article in the list.
- **Feeds:** follow a site, blog or newsletter with **+** beside **Feeds** in the Tabs panel (or **Follow** in the
  toolbar) and its address. Reader finds the RSS or Atom feed the page names, or takes a feed's own address; **Follow
  this tab's site** follows the page you have open. **All feeds** and each feed show their new posts, newest first,
  with how many are new. Opening a post keeps it in the Reading list as just its words (a page that will not load is
  kept as the feed's own lines, with a link to the whole post) and marks it read; the dot beside a post marks it read
  or new. Feeds are read again when Reader opens, at most every half hour, or with **Check now**. Right-click a feed to
  check it, mark it all read or unfollow it. A newsletter that has no feed (most Substack, Ghost and Buttondown ones
  do) stays in Mail.

**Kept in:** `workspace/reading/`, each article a Markdown file; the feeds you follow and their newest posts in
`workspace/reading/feeds.json`.

## Files

Your whole workspace as a drive.

![The Files app in Mobius](../readme/apps/files.png)

- Files opens on **Lately**: the latest things from anywhere in your workspace, as they look, standing on
  one line, with when each changed and whether Mobius changed it. One click opens one. Then come the folders with how many
  things each holds, then the rest, newest first until you choose an order. **Pictures** or **List** is at the right of the bar. The field at the foot
  (Ctrl+F) finds any file or folder by the words in its name; a folder's path and Enter goes there, and inside a folder
  you can look in that folder only. The app icon at the top left holds the places: all files, Recents, Made by Mobius, the Trash, your
  drives and the tags you use, with **Go to folder** and **As columns**. The full list, with your Favorites, stands at the left; Alt+L
  folds it away and brings it back. In a small window Alt+L opens it over the files. What follows
  is the same either way, but for where these stand.
- **The drive** is a list like Finder's: Name, Kind and Size columns (click one to sort; folders stay first; the pictures view
  is sorted from **Sort** over the files), and each
  file wears the icon of the app that opens it. A file Mobius made is dashed until kept; a folder holding such files
  has a dot (hover it for how many).
- **Select, then open.** A click selects, a double-click or Enter opens: folders in place, files in their own app. The
  arrow keys move, Backspace (or Alt+Up) goes up a folder, and Back and Forward (Alt+Left, Alt+Right) walk the folders you visited.
- **The bar** has **Add** (a new folder, or files from this computer), and what you can do with what is picked. The open
  folder's name and how many items it holds come first in the menu of the app icon at the top left, and **Go to folder** is there too. Back and Forward,
  the path, **Sort** and the ways to look (list, grid, columns) are over the files. Files opens with your recent work: each
  as a picture of what is in it, under its own title.
- **The grid** shows what is inside each file: a picture or painting, a deck's first slide, a PDF's first page, the start
  of a page or a sheet, a calendar's next events, a person's card, a design, a whiteboard, a CAD part, a 3D scene, or a moment of a film in a Video project that Mobius
  can play. Anything else keeps its icon. Recents, tags and a search everywhere have the grid too. **Space** looks at one
  file over the list, a PDF by its first page.
- **Search**, at the top of the Places panel, narrows the open folder by name; type a
  folder's path ("notes/Projects") and press Enter to go there. **Right-click** a row to open (Enter), rename (F2), copy its path
  (Ctrl+Shift+C), show it in Explorer, ask Mobius about it, or move it to the Trash (Delete).
- **Into other work.** Copy a file (Ctrl+C), here or in Recents, and paste it into a slide, a document or a message.
  **Email…** in the right-click menu puts it on a new message in Mail, and nothing is sent until you press Send. A
  document or a note goes as Word, a workbook as Excel, a deck as PowerPoint and anything else as it is; no copy is left
  in Exports. A photo goes with its edits, and a locked note stays where it is.
  In a space, **From Mobius…** and **Use in…** show what the space holds first.
- **Files no app keeps**, such as one in Downloads or one opened from a drive: a Word, Excel or PowerPoint file opens
  as a copy in Docs, Sheets or Slides, and a picture, a PDF or a text shows first, with **Open in Photo** or **Open in
  PDF**. The copy goes in a folder named From Files, and the file itself stays as it is. Opened again, the same copy opens.
- **New folder** (Ctrl+Shift+N) is named in place; **F2** renames; **Delete** moves to the Trash, with Undo in a toast
  at the foot of the page. **Ctrl+Z** takes back a delete, rename, move or copy too, one step at a time. The Trash is
  `workspace/.trash/`, hidden from Files' folders and from Mobius.
- **Drag** a file or folder onto a folder row, a folder in the Places panel, or a folder in the path bar to move it there, with
  Undo in a toast. The folder it would land in is ringed while you hover. From the keyboard, **Cut** (Ctrl+X) and then
  **Paste** (Ctrl+V) in another folder; Escape lets go. Something Mobius made stays put until you keep or discard it.
- **Pick several**, as in Explorer: Ctrl+click adds or takes out one row, Shift+click (or Shift with the arrows) picks
  the rows between, and Ctrl+A picks everything in the folder. In the list and the pictures view you can also drag a box
  over them, starting on empty space; hold Ctrl to add to what is picked, and Escape stops. Delete, Cut, Copy, Duplicate and dragging act on all of
  them, with one Undo. The Info panel says how many are picked and how big the files are together.
- **Copy** (Ctrl+C) and **Paste** (Ctrl+V) make copies in the folder open; the originals stay, and you can paste again.
  **Duplicate** (Ctrl+D) copies beside the original, named as Explorer names them ("Plan - Copy.md", then
  "Plan - Copy (2).md"). Undo takes the copies away.
- **Type a name** to go to it: the first letters typed within a second; the same letter again goes on to the next
  name that starts with it.
- **Trash**, under Places, lists what you moved there, when, and where it was. **Put back** (Ctrl+Backspace, or a
  double-click) returns it to that folder; **Empty Trash** (Ctrl+Shift+Backspace) and **Delete immediately** (right-click, or Delete) delete for good, and
  always ask first. Mobius cannot empty the Trash. An app's own folder (notes/, docs/...) is never renamed or
  trashed from here.
- **Date modified** shows when each file and folder last changed. The agent's own `files.list` leaves dates out.
- **The Places panel** has Workspace and Trash under Places, the workspace's folders (Notes, Docs, Sheets...) under Folders, a dot on
  a folder holding something new from Mobius until you look in it, and Made by Mobius under From Mobius.
- **Made by Mobius** collects what Mobius created, dashed until you keep it, with a count of what is waiting.
- **Drives** are folders on storage you already use. **Add a drive**, under Drives in the Places panel, offers each kind:
  - **Server (WebDAV)**: Nextcloud, ownCloud, a Synology or QNAP, Fastmail Files, or any WebDAV server. It asks for the
    server's address, your user name and an app password (for Nextcloud and ownCloud the address alone is enough;
    Files finds your folder).
  - **Bucket (S3)**: Amazon S3, Cloudflare R2, Backblaze B2, Wasabi or your own MinIO, with the service's address, the
    bucket, a folder in it if you like, and an access key.
  - **Dropbox** and **OneDrive or SharePoint**: you sign in on Dropbox's or Microsoft's own page, so Mobius never sees
    your password. For SharePoint, paste the library's or folder's link. These show once a build of Mobius is
    registered with each service ([drive sign-in](../reference/drive-sign-in.md)).

  Passwords and sign-ins are kept in your computer's secret store and sent only to that service. A drive's folders list like the workspace's, with New
  folder, F2 to rename, and drag to move within it. Each request goes to the server; nothing is mirrored.
- **Copy between a drive and the workspace** by dragging: a drive's file onto Workspace or a folder in the Places panel
  copies it there, and a workspace file onto a drive there copies it to the drive's top. Neither ever writes
  over a file already there. Double-click a drive's file to open a copy in its app (it lands in `workspace/Drives/`).
- **Save back to <drive>**: right-click a copy of a drive's file, once you've changed it, and it goes back over the
  file it came from. Files does that only while the drive's file is still the version that was copied. If someone
  changed it there since, nothing is replaced and Files says so; copy it again to see their version.
- **Delete** on a drive deletes from the server for good, after asking. If someone changed the file on the server
  since Files listed it, the delete is refused and Files says so; the server's version stays. Right-click a drive in
  the Places panel to remove it: Files forgets its password, and everything on the server stays.
- **Share a folder** with other people through your own Mobius server: right-click it and choose **Share…**. See
  [Sync and teams](../guide/sync-and-teams.md#share-a-folder).
- **Sync a folder with a drive**: right-click a workspace folder and choose **Sync with a drive…**, then the drive and
  the folder on it. From then on changes go both ways. When both sides changed a file, both are kept: yours as a
  `(conflict, Mobius, …)` copy beside it, with **Open both**, **Keep mine** and **Keep theirs**. A round that would
  delete more than 10 files asks first. Right-click the folder for **Sync now** and **Stop syncing…**.

## Maps

One app that goes from your street to the stars. Choose **Street**, **Earth**, **Planets** or **Sky** at the foot, or go on zooming out.

- **Search** finds your own places, a position, a city, people in Contacts who have an address, what the map shows near you ("cafe") and
  planets, stars and constellations. Mobius knows 7,300 cities itself. For an address or a shop, choose **Look up** or press Enter,
  and OpenStreetMap is asked.
- **Press the map** to see what is there. **Keep** makes it a place of yours, with a name, a note and a color; drag its pin to move it.
- **Where you are** is what you say it is. Maps never looks it up by itself.
- **Your day**: the next thing in Calendar that is somewhere, with when to leave, how far it is on foot and the way there.
- **On foot**: a way to anywhere within about five miles, worked out on this computer. It knows no hills and no closed gates, so its time is a guess.
  There are no ways by car, bike or bus yet.
- **Measure** a line or a field, or how far apart two planets are. **Keep the line** puts it on your map.
- **Layers › A sheet's places…** shows the rows of a sheet as points, colored by a column of numbers. It follows the sheet.
  **Day and night** shows where it is dark.
- **Planets** has each where it is at the hour you choose. Press one for how far it is now; **Let the days run** sets them going.
- **Sky** shows the stars, planets and constellations over where you are, at any hour. Drag to look round.

The Earth, the planets and the sky need no internet. Streets are fetched for what you look at and kept, so they are there again without it.
See [how it works](../guide/maps.md).

**Kept in:** `workspace/maps/<folder>/<map>.json`, one plain file a map. See the agent guide, [docs/agent/maps.md](../agent/maps.md).

## Media

Your films, shows, music, podcasts and audiobooks in one player that remembers where you stopped. The files stay in
the folders they are in; Media only reads them.

- **Add a folder** (**Folder…** under Add, or + by Folders at the left) for each place your files are. Media
  lists every audio and video file in it and reads their own tags (title, artist, album, track, year and picture).
  Right-click a folder to stop watching it; its files stay where they are.
- **Shelves**: **Films** and **Shows** are told apart by their names (`Show S01E02`, `Film (1999)`), **Music** is in
  albums, and files ending `.m4b`, or in a folder called Audiobooks, are **Audiobooks**. **Continue** has what you
  started and what came in last.
- **Play**: a film plays above the shelf, with the subtitles beside it (`<name>.srt` or `.vtt`). Music, podcasts and
  books play from the bar along the bottom and go on while you work in other apps. Speed is in the bar; Space plays
  and pauses, Alt+Right skips 30 seconds and Alt+Left goes back 15 (books and podcasts have buttons for both). The
  system's own media keys work too, and the system's now-playing panel shows what is playing.
- **Chapters**: chapters inside one file (an `.m4b`, or an MP3 podcast's chapters) are listed on the book's page and
  under **Chapters** in the bar, and Previous and Next move a chapter at a time.
- **Sleep** in the bar stops playing after 15 to 60 minutes (fading out the last ten seconds), at the end of the
  chapter, or at the end of what is playing.
- **Where you stopped** is kept for every file; a show's **Play next episode** and a book's **Go on listening** pick
  up from there.
- **Podcasts**: **Podcast…** under Add follows a show by its feed address. An episode is downloaded when you play
  it, into Media's Podcasts folder. **Check for new episodes** reads the feeds again.
- **Ask Mobius** about your library, with the Mobius button at the top right: what to finish, something for tonight, a
  playlist. The list of your files goes with what you ask, as a chip you can take off; the files themselves never do.
- **Playlists**: right-click a song, album, film or episode to add it to a playlist. **Media with Mobius…** (under **Media**) makes playlists
  from what is in your library ("music for a long drive").

**Kept in:** `workspace/media/library.json` (podcasts, where you stopped, playlists); downloaded episodes in
`workspace/media/Podcasts/<show>/`. The folders you added are kept in Mobius's own settings, so only you can add one.
See the agent guide, [docs/agent/media.md](../agent/media.md), and the plan, [new-apps.md](../design/new-apps.md).

## Passwords

A vault of your own for logins, one-time codes and notes, in the KeePass format (`.kdbx`), so the same vault opens
in KeePassXC, KeePassDX on Android, Strongbox on iPhone and other KeePass apps.

- **Make a vault** with one main password. Nobody can get it back for you, Mobius included. **Open a KeePass
  vault…** adds one you already have, where it is.
- **Entries** have a title, user name, password, website, notes, tags and a group. **Entry**, under Add, makes one
  with a strong password already made; **Generate** makes another, as characters or as words, as long as you like.
- **Show** a password to read it (it hides again by itself); the copy button puts it on the clipboard straight from
  the vault, marked so Windows' clipboard history and Mobius's own leave it out, and it is cleared after 30 seconds.
- The logins used lately are first in the list, then the rest by name, and the chosen one is a card:
  **Open and sign in**, then its user name, password, code (with the seconds it has left) and note, each with **Copy**.
  Lock is at the right of the bar and Search beside Add. Your vaults, **Weak or used twice**, one-time codes and the
  Recycle bin are under the app icon at the top left; groups open from **Vaults** there. In a small window the list
  and the login take turns.
- **Open and sign in** opens the login's website in a new tab and fills in the user name and password once the form is
  there, by the same rules as [filling in the Browser](#passwords): only its own site, only over https. You press Sign in
  on the page. If the page asks for the password on a second page, press the key in the address bar there.
- **Used lately** means shown, copied or filled in. When that was is written inside the encrypted vault, in the fields
  KeePass has for it, and nowhere else. It is written when the vault locks, or after two minutes without use.
- **One-time codes**: paste the setup key a site gives when you turn on two-step sign-in, and the entry shows its
  six-digit code, with how long it has left. **One-time codes** in the sidebar lists every entry that has one.
- **Bring in from another app…** (under the app icon at the top left) moves you over from another password manager: export its sign-ins as CSV (Chrome or Edge,
  Firefox, Safari, Bitwarden, 1Password, LastPass, KeePassXC, Dashlane, Proton Pass or NordPass) and choose the file.
  The list is read by Mobius's own process, not the page: you see each sign-in's name, user name, site and folder,
  never a password. They come in to a new group **From <app>**, with a group for each of its folders, and ones already
  in the vault (same site, user name and password) are skipped. Afterwards Passwords offers to delete the export,
  since it holds every password in plain text.
- **Fill in the Browser**: while a vault is open, a key button shows in the Browser's address bar on a page whose
  site has a sign-in in the vault (the same site or one under it, and only over https). A click fills the user name
  and password into the page's form; with several sign-ins for the site, it asks which. It never presses Sign in for
  you, never fills a tab Mobius is using, and the password goes from the vault to the page without passing through
  Mobius's window. On a sign-in that asks for the email first, it fills that; click the key again on the password page.
- **A code from your mail**: when a site emails you a code to sign in, **Fill 482 913** shows beside the address on the
  page that asks for it. A click puts it in; you press Continue. While a page asks, Mobius reads your mail every 10
  seconds or so instead of every 5 minutes. A code is only offered on the site that sent it, over https, for 10 minutes, so a page
  pretending to be your bank never gets your bank's code. It is found on this computer, without an AI model, in the accounts
  you have in Mail.
- **Security check** (under **Keep safe** in the sidebar) lists the entries whose password is weak or used for more
  than one entry, the most serious first, and each entry's card says what was found. **Check for breaches** looks the
  passwords up in Have I Been Pwned's list of leaked passwords, only when you press it: Mobius sends just the first 5
  characters of each password's SHA-1 fingerprint and matches the answer on this computer, so neither a password nor
  its whole fingerprint leaves it. The check is worked out in Mobius's own process; the window is told only what was
  found.
- **Recycle bin**: **Delete entry** moves an entry to the vault's Recycle bin (the same bin KeePassXC shows), where
  **Restore** puts it back in its group. **Empty recycle bin** deletes them for good. Entries in the bin are not filled
  in or checked.
- **Key file**: a vault can need a key file as well as its main password, as in KeePass. When you make a vault, tick
  **Also lock it with a key file** and say where it goes (a USB stick, say); keep a copy somewhere safe, because
  without it the vault cannot be opened. For a vault made elsewhere, **It needs a key file too…** shows under the password
  when the password alone does not open it, and chooses its key file; Passwords remembers where it is.
- **Locks** when you press **Lock**, when it has not been used for a while (10 minutes unless you choose another time
  with **Lock after…** under **Passwords**), and when Mobius quits.
- If another app (KeePassXC, or a sync) changes the vault's file while it is open here, Passwords saves nothing over
  it and asks you to lock and open it again.

**Mobius never sees a password.** It has no tools for Passwords and nothing from this app is sent to it.

**Kept in:** new vaults in `Passwords/` in Mobius's own data folder (**Show the vault file** under **Passwords**), outside the
workspace; the list of vaults and the lock time in `passwords.json` beside it. See the plan,
[new-apps.md](../design/new-apps.md).
