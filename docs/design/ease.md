# Ease: setting Mobius up and changing it

Andrew, 22 December 2026: make Mobius more Apple-like in presentation and ease of use, with a way to show people how to set up and change things, and make everything more modern and intuitive.

Status: agreed. Andrew chose the new look (coloured app icons and one left panel) on 22 December 2026. The drawings are in the project's shared folder under `design/ease/`. They are drawings, not working screens.

This was ranked from screenshots of the dev preview, the 18 December settings audit, and what the Builder and Apps lead know from the code. Nobody new to Mobius has been watched using it yet.

## Rules

1. One question per screen, with a good answer already picked where there is one.
2. Say what a thing does, not what we call it. Our own words (gateway, fallback, connector) live under Advanced.
3. Show the work first. Help, notices and rarely used controls wait until asked for.
4. One way to do each main thing on screen; other ways can stay as keys and menus.
5. Anything set up once can be changed in the same words, in Settings, in Guide, or by asking Mobius.

## What to fix, in order

| # | Problem | Change | Builds it |
| --- | --- | --- | --- |
| 1 | First run asks for approval level and a model on one page, before anything works. Mail, calendar, look and Chrome import are never offered. | Setup in six screens: welcome, look, bring your things, AI, how Mobius works with you, ready. Every step after the welcome can be passed over, and setup can be opened again from Guide. | Builder |
| 2 | Nothing shows how to change things after setup. | Guide: short tasks, each opening the real place. It grows out of Learn, so there is one help, not two, and it sits beside the page rather than being one, so the steps stay next to what they change. | Built |
| 3 | Settings has over 20 sections, several named in our words. Choosing an AI is spread over Accounts, Models and Gateways. | Fewer sections in plain words; one AI model page, with gateways and per-task models under Advanced. | Builder |
| 4 | Most apps open empty. | A real example or a few templates on first open, marked as an example and removable in one step. | Apps lead |
| 5 | Home leads with notices, and shows running work twice. | Needs you, then Today, then one message box. Notices show once, below. | Builder |
| 6 | The left side stacks two framed panels, each with its own heading and search. | One panel: open tabs, then the current app's own list. | Builder, then Apps lead per app |
| 7 | Every app icon is the same grey line drawing, so finding one means reading. | A colour tile per app, in the launcher, tabs and Settings. | The launcher and tabs are built (`app-tiles.css`); Settings is the Builder's |
| 8 | Features live in different places from app to app, and some icon buttons have no words. | Main tools get words; switches in status lines move to Settings. | Apps lead |
| 9 | Mobius can't be told to change every setting. | "Make the text bigger" works for any safe setting, shown as a change to keep or discard. Approval level, privacy and accounts are never changed this way. | Builder |

## Voice and Mobius Live

Andrew, the same morning: the voice and Mobius Live take the same approach.

**Voice** (built by the thread "Improve Mobius's voice model"):

- Its own page in Settings, opening on voices: six to press and hear, the person's own first, and All voices for the rest.
- One button sets it up. A voice that still needs a download says so on its card.
- New voice is one box: say how it should sound, or use a recording.
- Sliders and effects are under Fine-tune. Engines, servers and what to try next are under Advanced. Both start closed.
- Speed and Read replies aloud stay in view. Listening gets the same treatment.

**Live** (built; drawn in `5-live-before-after.png` and `6-live-first-start.png`):

- The bar is only as wide as what it says, and says one thing: Listening, the step it is on, or the words it is speaking.
- Its name and the tip leave the bar. They are said once, the first time Live starts, with three things to try.
- What you said shows while Mobius hears you, so you can see it heard right, then gives way to the step.
- Take over and Stop show the whole time Mobius works, as before (the drawing had hidden Take over; it is a safety
  control, so it stays). Esc twice still stops it at any time.
- An ask is a question with two answers named for what they do ("Send", "Don't send"). Always allow moves behind the three dots. What will be sent, and why it asks, always stay in view.
- Muted, asking for the mouse, and Auto's countdown keep their own plain line. None of the safety steps change.
- If listening or a voice isn't set up, the first start offers to set it up there.

## Plain words

| Today | Proposed |
| --- | --- |
| Models, Gateways, Model Plans | AI model |
| Approvals and safety | What Mobius can do |
| Memory | What Mobius remembers |
| Ask each time | Ask me first |
| Review changes | Show me, then I decide |
| Auto | Work on its own |

Settings search keeps finding the old words.

## What stays

Tabs on the left, Word-style tabs for document apps, the three layout families, neutral colours for controls, the uncoloured Mobius mark, and the dashed edge on what Mobius suggests. The drawings leave out the tool rows on Home and Mail to show the idea; whether those apps lose theirs is a separate choice.

## Before building setup

- The AI step may only say a plan was found when Mobius has checked it is signed in, and must give the real download size for a local model.
- Mail, calendar and Chrome import use the existing account and import screens; setup only opens them.
- Chrome gives bookmarks and history directly. Passwords need a file exported from Chrome first, so they are a Guide task.
- Files already has Desktop, Documents and Downloads on a first run, so setup only offers to add other folders.
- Existing users never see setup by surprise.

## When Mobius speaks

Andrew asked for the voice to go on and off without a trip to Settings, and for Mobius to judge by itself.

- One choice, three words: **Automatic**, **Always speak**, **Stay quiet**. The speaker in the message box shows and
  changes it; the Live bar's speaker is one press, off or on; "be quiet" and "talk to me" work said or typed.
- Automatic answers the way it was asked: aloud when you spoke, in writing when you typed. It never speaks over a
  meeting being recorded, and in quiet hours only in Live. Always and Stay quiet are your word: nothing overrides them.
- Turning it off stops it mid-sentence, and in Live its words still show on the bar.
- It replaces the Read replies aloud switch, which was off for most people. Anyone who had it on keeps Always.
- Later: knowing you are on a call in another program, or that others can hear (no headphones). Mobius can't tell yet.
