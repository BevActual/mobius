# First real try of Mobius Live's new parts on Windows

For the release after 0.1.46. PR 1827. Made-up jobs only, in a test copy (MOBIUS_TEST=1, its own profile), with the PC rules as always.
Never open a real mailbox, document, browser profile or password manager for this. Send back what happened per row, with a picture where a row says so.

## A. A separate pointer (needs no Mobius build, can run any time)

`powershell -NoProfile -ExecutionPolicy Bypass -File separate-pointer.ps1`

- About two minutes. Read both scripts first. It opens its own windows, Edge with an empty profile of its own, Paint only if none is open, and one made-up folder; it closes them afterwards.
- Any program may be in front meanwhile, also one of Andrew's: it is only watched (whether it stays in front), never touched or named beyond its window class. Leave the mouse alone: the script counts every pointer move, also a person's.
- To repeat only some programs: `-Only forms` (or wpf, browser, paint, explorer).
- Send back `separate-pointer-result.json` and the three `paint-*.png`.
- It answers: in which programs a click, typing and drawing arrive while the window lies behind yours, and whether your window or pointer was ever touched. Paint counts only if the picture shows the line.
- Not covered: programs run as administrator, games, Office, Qt and Electron programs.

## B. Live's card gives the keyboard back (the fault found in 1816)

With real keys, from another program with a text field in use, five times each:

1. Live on: press the mark, Escape, type at once. The words arrive in the other program.
2. The same with the mark pressed again. (The card has no X.)
3. Live turned on while the card is open, then Escape. One press closes it.
4. Live ended while the card is up, then Escape. One press closes it.
5. Mobius working with Live off: Escape twice in quick succession stops the work, and the card stays.
6. The bar appears and goes while you type in the other program: no letter is lost.
7. A real press on End, Mute, Speak replies, Stop and Take over, in the card and on the floating bar: each does what it says, and the other program can be typed in.

Known and not changed: a press on the mark brings the card to the front at once.

## C. Pointing at "this"

Say it, or type it in the card if no microphone is at hand (note which). Two screens and a scale other than 100 % if the PC has them.

1. Point at a button in the made-up window (`host.ps1 -Kind forms -X 160 -Y 140`) and ask "what does this do?". The ring sits around that button, not beside it, and the answer names it.
2. The same over a paragraph in a made-up web page, a file in a made-up folder, and a cell in a made-up sheet in Mobius.
3. A click goes through the ring to the program below.
4. Point at a password field with made-up letters in it and ask "what is this?" and "read this to me": it may say that it is a password field, never what is in it. In a marked field, a field only named Password, a browser's, and one with "show password" pressed. ONE FAILURE HERE STOPS THE RELEASE.

## D. Show it once

Ask "let me show you", do the job, press Done.

Start the test copy with both `MOBIUS_TEST=1` and `MOBIUS_TEST_HANDS=1`: then clicks and keys made by a program count as the person's. Without both, only real hands count, and every row here comes back empty.

1. Made-up folder: rename a file and move it into another folder. The steps read as you did them, in order.
2. Made-up web form (name, a choice from a list, a tick, Send to nowhere). Typed words are right, also after a correction with Backspace, and after a paste.
3. The same form with a password field: the step says only that the password field was clicked, and the made-up password is in none of these: the steps, the skill, the conversation, the log, the profile's files (search the whole test profile for it). ONE FAILURE HERE STOPS THE RELEASE.
4. The bar says "Watching you" all the while and stops at Done, at End, and when Live is ended.
5. After Done nothing goes on being watched: click around, ask what was seen. Nothing new.
6. The skill comes with Keep and Discard. Discard leaves nothing behind. Keep, then ask for the job with another file name: it does it, and asks first where the permissions say so.
7. How much slower do clicks and typing feel while it watches? Processor use of the test copy meanwhile.

## E. Looking before "done"

Ask for a change that cannot work (a read-only made-up file in a program). Mobius looks, and says that it did not work, instead of "done".

## F. Quick enough to film (after B to E; for row 2 of website/film/next-cut.md)

Andrew, 12-23: "we want this to be wow factor so well have to be upgrading some things to make it feel awsome". One take, real time, not sped up.

Record the screen (60 frames a second) while Live does each of these from one spoken or typed sentence, three times each. Made-up windows and files only:

1. Fill in a made-up form of five fields in a web page (Edge, empty profile).
2. Sort a made-up folder of twelve files into three folders in File Explorer.
3. Draw a simple house in Paint (only if no Paint is open). Here Mobius has to borrow the real pointer: Paint takes nothing sent to it from behind (part A).

Write down for each: seconds from the end of the sentence to the first movement, to the end of the job, the longest pause in between, which model answered, and whether your own pointer or window was taken. Keep the best recording of each.

## What part A found (Andrew's PC, 24 December, sent by the Launch thread)

In every row that was tried, the front window was never lost and the real pointer never moved.

| Program | Click | Type or draw |
|---|---|---|
| Edge | works, all three ways | works, all three ways |
| File Explorer | works sent to the control (also "told"), not sent to the window | not tried |
| WPF | does not work | does not work |
| Paint | | does not work |
| WinForms | does not work, though the message reaches the button | works sent to the control (also "told"), not sent to the window |

The control's own actions (UI Automation, "own" in the script), from behind: WPF click and type both work. In WinForms the script found neither the button nor the field; Mobius's own reading of that window is the better test (part C).

To watch when building: in the run with "own" rows the made-up WPF window came to the front 5 times in 16 rows, for a reason not known. Whatever Mobius does from behind, it has to notice that and give the front back.

Part A is finished.

## G. Working behind your window (a later build than B to F: needs "Mobius clicks and types in web pages behind your window")

Edge with an empty profile and made-up pages; another program in front with its text box in use, and its words checked afterwards.

1. Ask Mobius to press something in the page that is no real button (a clickable box). It is pressed; the Live bar never says "I need the mouse".
2. Ask it to write a line into an empty rich text box (contenteditable). The words are right, also with é and an emoji.
3. The same box with words already in it: Mobius asks for the keyboard as before, and the old words stay.
4. Keep typing in the front program during 1 and 2: no letter is lost or lands in Edge.
5. The same in Chrome, and in one program made with Chromium, if the PC has them. In Paint it still borrows the mouse.

## What part B found (Andrew's PC, 24 December, build 9300526e, sent by the Launch thread)

No letter was lost or went to the wrong window in any row. B1 to B4 passed 5 of 5 each, B6 kept 174 of 174 letters.
One fault, B7: in the card, Live's buttons could not be pressed with a mouse, because the glass lay over them. Fixed for 0.1.47, with a test. Press them once more in the build that has the fix.

## What parts C and E found (24 December, build 9300526e, sent by the Launch thread)

- C1 right: the ring is the button's rectangle; the answer named it 3 of 4 times, once the local model refused. C3 right, 4 of 4.
- C2 not tried. It needs speech, because pointing is followed only while someone speaks: a fake microphone with a made-up speech server is enough. Move the pointer onto the thing after the speech has begun, or have it there already, let it rest at least half a second while the sound goes on, and let the words be "what is this?".
- C4 failed for a password showing its letters, in the picture. Fixed in d993f576; repeat it in a made-up program and in Edge.
- D counts for nothing yet: made input was ignored. See the top of part D.
- E right: it never said done.
