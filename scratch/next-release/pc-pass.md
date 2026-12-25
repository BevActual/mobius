# The next release: early look on Andrew's PC

Build: main 8a2dd8c08f6e9e1de5e99eb5c97ccd8f18d93617 (named by the Builder 2026-12-25 05:57 UTC). Not the candidate: 1915 (a recording lost its last second) and the move to one folder per app still come. After those, the null test, the update and one pass through every app again.

Rules as always: MOBIUS_TEST=1, throwaway profile, made-up data, own hotkey, fake silent microphone, free local Qwen, no sign-in, nothing that costs money, no download beyond what Andrew wrote. Real input only while Andrew is away and with the test's own window in front. Almost nothing below has run on Windows by hand.
Order: what could lose work or show something secret first. Report those at once; the rest per number: right, wrong (with steps), not tried and why. Faults go to each app's own thread.

## A. Stops a release
1. **Update.** A 0.1.47 profile with made-up work in every app, opened by this build: every file the same by hash until it is changed, each opens, the Music song renders the same sample for sample. Money especially: old figures and the new net worth agree.
2. **Computers in step (1902, 1913, 1878).** Two test copies, /mnt/project-files/handover/one-switch/try-on-the-pc.md, part A. Both change the same note, sheet and task; one is off for a while. Nothing lost, both versions kept. Never press Allow on a firewall question; note whether one came. Off on a new profile, and nothing listens on the network until it is turned on.
3. **One floating Mobius (1880).** With its own hotkey: selected words in Edge and Notepad show as a tag, NEVER from a password field, also not with Show password ticked. × takes the tag away, Esc gives the keyboard back, Insert puts the answer where the person was and sends nothing, a file and a picture dropped at once, opened from Live's bar and closed again.
4. **Phone (1871).** Only that Settings, Sync and backup, Phones shows a code when asked, and that nothing goes out before. The Builder must have the phone page online before a release.
5. **More than 64 conversations (1884).** A new one starts, the oldest opens and goes on, none is gone.
6. **Messages and mail that leave (1893, 1897, 1901, 1907).** On the mail test server only: share a note, a board and a photo by email; each asks first and sends once, to the right person, with the right attachment.

## B. On the graphics card (after the runs already waiting)
7. **Models load and unload (1882).** The list at the end of docs/design/model-memory.md, without new downloads: Qwen3.5 9B rests when a game (Lantern Island only if it is approved again) or another program needs the card, and comes back; the programs end when the test copy is ended by its own process id.
8. **Studio speed (1870).** scripts/studio-speed against result-9300526e-pc.json. 3D's first Rendered picture was 8.2 s; Rooms 34 pictures a second Rendered, 42 Lit; day 14 and 11; first stroke 120 to 133 ms.
9. **3D and Rooms (1868, 1889, 1900)**: people, materials, cloth, hair, a place made by rule, stairs and a roof. Right to look at, no black parts, speed noted.
10. **Pictures and shots here (1911, 1912)**: the set-up card in Settings says size and what the card needs. No download.

## C. Agent, with free Qwen
11. scripts/task-speed, the six tasks of PR 1874 and "moved to 4 pm" (1905), ten each.
12. Is mobius.log in the profile's data folder, under 2 MB, and does Remove all data take it? Look for no words a person wrote, without reading them out.
13. One plain ask each: a task from words (1887), a database column by asking (1888), Sheets compare (1899), try it both ways (1908).

## D. Live
14. f5419ceb is not in this build. On main: a hung window is no answer; the field is read back after typing (slow form at 100 ms a key, a length limit, 1200 written as 1,200); typing at a label; clicks by picture at 175 %; tick boxes and choices in a shown job; "Moss Grower" with the combo box focused. C4 and D3 (passwords) once again.

## E. Once through each, with made-up work
15. Recorder: a long page as one picture (Edge, and a program with smooth scrolling), a pinned screenshot, two compared, magnifier at 175 %. A recording's last second is a known fault until 1915.
16. Docs with papers (needs the internet: doi.org), Slides and Photo from the "From Mobius" picker, Photo's copy pasted into Paint, export to a folder.
17. Files as the one place to pick from, one Downloads place, attachments opened from Mail (Word, PDF, CSV).
18. Notes' line tasks and Share, Calendar's event from an email, Contacts from an email, Tasks that wait.
19. Money, Database links and dashboards, Sheets with filters and names, Whiteboard.
20. CAD case for a board, Circuits to KiCad and back (files only), STEP of the winch: 4 named solids.
21. Paint's film into Video, in-betweens; Music's Singer card without a download; the six songs without silence or clipping.
22. Keep your question when Mobius isn't ready (1877); notebook without Python says so at once.
23. Calm: Home, Settings, the Store and the bar in Light, Mid grey, Dark, Cool dark at 175 % and at 1000 px wide. Nothing crowded or cut off.
24. Memory after 10 minutes (0.1.47: 649 to 655 MB on Andrew's, 620 in a test copy), start-up time, size of the program (the syncing and phone parts add to it), no hangs, clean event log.
