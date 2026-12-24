# Sync and teams

Mobius can keep your work the same on several computers, and let you share it with other people, through a Mobius server
that you or someone you know runs.

You don't need any of this to use Mobius. Without a server, everything stays on your computer. There is no Mobius server
run by us, and no Mobius account. Setting one up takes some experience with servers: see
[Running a Mobius server](../developers/mobius-server.md).

## Keep your computers in step

1. On the first computer, open **Settings › Sync and backup**, choose **Set up…** and **First computer**, then type the server's
   address and the invite code from whoever runs it.
2. Mobius shows a **recovery key** once. Write it down: it is the only way back in if you lose your computers.
3. On that computer, choose **Add a computer** to show a pairing code. It works once, for ten minutes.
4. On the other computer, choose **Set up…** and **Add this computer**, then type the same address and the code.

Your files are sealed on your computer before they leave it, so the server can't read them or their names. When two
computers change the same page, sheet or board at once, both changes are kept, and what the other person types shows up
in the page you have open about a second after it is saved. Mobius asks which version to keep only when you both changed
the very same words of a page. When two people type in the same cell or move the same shape, one of the two stays. When they change the same picture or video, both copies
are kept side by side. Code projects are left out, because git keeps those in step.

## Connect a phone

See what waits for you, ask Mobius, and send it a photo or a voice note. This needs no server and no account, only this
computer on with Mobius open.

1. On the computer, open **Settings › Sync and backup** and choose **Connect a phone…**.
2. Point the phone's camera at the code and open the link.
3. On an iPhone, choose **Share**, then **Add to Home Screen**. Open Mobius from there and scan the code again.

Press **Tell me when something waits** there to get notifications. They never say what it is about.

Photos are kept in Files, in **Phone photos**, and voice notes in Notes, in **Phone**. When the computer can't be reached,
what you add waits on the phone and goes when you next open Mobius there with the computer on. **Remove…** beside a phone
ends its connection at once: do that if you lose it.

## Share a folder

Right-click a folder inside an app's folder in **Files** (such as `docs/Trip`) and choose **Share…**. Invite people with a
link, which works once, for seven days, and choose whether they can edit or only read. A shared folder keeps **Version
History…** for its files and **Activity…** for what changed.

## Work as a team

A team is a group of people with accounts on your server. Make one, join one from an invitation, or sign in under
**Settings › Sync and backup › Team**. Then:

- **Files**: share a folder with someone by name, or with a group.
- **Messages**: if the server has chat turned on, the team gets channels and direct messages, encrypted from end to
  end. Calls work the same way when the server has them turned on.
- **Calendar**: **Team calendars** in the Calendars panel holds calendars you share, and rooms people book. A room
  refuses a time someone else has.
- **Database**: keep a database [as a list](../apps/write-and-plan.md#database), so several people can change it at once.

## Let the server do a job

If the server also has a runner, the message box's **+** menu shows **Run on my server**. Mobius works on that request
there, even with your computer shut. The result waits on Home to keep or discard, and a step that needs your OK
waits for you.

**Settings:** **Settings › Sync and backup** (the server, your team, shared folders, adding a computer, the recovery key, and
turning sync off).
