# Sync and teams

Mobius can keep your work the same on several computers of yours, with one switch. To share work with other people you
need a Mobius server that you or someone you know runs.

You don't need any of this to use Mobius. Everything stays on your computer until you turn it on. There is no Mobius
server run by us, and no Mobius account.

## Keep your computers in step

1. On the computer that is on most, open **Settings › Computers and phones** and turn on **Keep my computers in step**.
2. Choose **Show a code…** there. The code works once, for ten minutes.
3. On the other computer, open the same page, choose **Join with a code…** and type it.

Good to know:

- Both computers have to be on the same network, such as your Wi-Fi at home. Windows may ask once whether Mobius may use
  it: allow private networks.
- The first computer passes the changes on while Mobius is open there. While it is off, changes wait on the others and go
  when it is back. **Settings › General** can start Mobius with the computer.
- Each computer has a key of its own, and only the ones you let in can connect. What they send each other is sealed.
- **Remove…** beside a computer shuts it out at once. Its files stay on it.
- The first computer keeps a second, sealed copy of the files for the others, so it needs that much more room. It isn't a
  backup: a file you delete goes from every computer.
- Turning the switch off, or leaving, keeps every file where it is.

## Use a server instead

With a [Mobius server](../developers/mobius-server.md), your computers stay in step from anywhere, and you can share
folders. Running one takes some experience. A computer uses the switch or a server, not both.

1. On the first computer, open **Settings › Computers and phones**, choose **Set up…** and **First computer**, then type the
   server's address and the invite code from whoever runs it.
2. Mobius shows a **recovery key** once. Write it down: it is the only way back in if you lose your computers.
3. On that computer, choose **Show pairing code…**. The code works once, for ten minutes.
4. On the other computer, choose **Set up…** and **Add this computer**, then type the same address and the code.

## When two computers change the same thing

Your files are sealed before they leave your computer, so a server can't read them or their names. When two
computers change the same page, sheet or board at once, both changes are kept, and what the other person types shows up
in the page you have open about a second after it is saved. Mobius asks which version to keep only when you both changed
the very same words of a page. When two people type in the same cell or move the same shape, one of the two stays. When they change the same picture or video, both copies
are kept side by side. Code projects are left out, because git keeps those in step.

## Connect a phone

Open your Desk, Mail, Calendar, Tasks and Notes on your phone, ask Mobius, and send it a photo or a voice note. This needs
no server and no account, only this computer on with Mobius open. Your other apps stay on the computer for now.

1. On the computer, open **Settings › Computers and phones** and choose **Connect a phone…**.
2. Point the phone's camera at the code and open the link.
3. On an iPhone, choose **Share**, then **Add to Home Screen**. Open Mobius from there and scan the code again.

Press **Tell me when something waits** there to get notifications. They never say what it is about.

Photos are kept in Files, in **Phone photos**, and voice notes in Notes, in **Phone**. 

The phone keeps a small copy of what you opened there and of today's mail, days, tasks and notes, for when the computer
can't be reached. The page then says from when it is. What you write or add waits on the phone and goes when you next open
Mobius there with the computer on. The copy has no lock of its own beside the phone's, and pages not opened for a month go.

**Remove…** beside a phone ends its connection at once: do that if you lose it. The copy on it goes the next time Mobius is
opened there and reaches the computer, or when you choose **Disconnect** on the phone. Until then the phone's own lock is
what protects it, so erase a lost phone as its maker describes.

## Share a folder

This needs a Mobius server.

Right-click a folder inside an app's folder in **Files** (such as `docs/Trip`) and choose **Share…**. Invite people with a
link, which works once, for seven days, and choose whether they can edit or only read. A shared folder keeps **Version
History…** for its files and **Activity…** for what changed.

## Work as a team

A team is a group of people with accounts on your server. Make one, join one from an invitation, or sign in under
**Settings › Computers and phones › Team**. Then:

- **Files**: share a folder with someone by name, or with a group.
- **Messages**: if the server has chat turned on, the team gets channels and direct messages, encrypted from end to
  end. Calls work the same way when the server has them turned on.
- **Calendar**: **Team calendars** in the Calendars panel holds calendars you share, and rooms people book. A room
  refuses a time someone else has.
- **Database**: keep a database [as a list](../apps/write-and-plan.md#database), so several people can change it at once.

## Let the server do a job

If the server also has a runner, the message box's **+** menu shows **Run on my server**. Mobius works on that request
there, even with your computer shut. The result waits on the Desk to keep or discard, and a step that needs your OK
waits for you.

**Settings:** **Settings › Computers and phones** (your computers, a server, your team, shared folders, the recovery key, and
turning sync off).
