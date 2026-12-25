# Try the one switch on the PC (PR 1902)

Made-up files only. Every copy runs with MOBIUS_TEST=1 and a data folder of its own. Never Andrew's own Mobius.

## A. One PC, two test copies
1. Start test copies A and B from a build that has PR 1902.
2. In A: Settings > Sync and backup > Your computers > turn on "Keep my computers in step".
3. Note whether Windows asks about the firewall, when, and the name and publisher it shows. Take a picture. Don't press Allow:
   that changes the PC's settings and is Andrew's to decide. Choose Cancel and go on.
4. In A: Add a computer > Show a code. In B: Join with a code. Expect both names within about 15 seconds.
5. Make a document in A. Expect it in B within a second or two. Change it in both. Expect both changes in both.
6. Close A, change the document in B. B's Settings should say a change waits. Open A again: it should arrive by itself.
7. In A: Remove B. B should say it was removed, and later changes should stay apart. B keeps its files.
8. Note A's memory with the switch off and on, 5 minutes after start.

9. (Added 12-25, after the first try failed.) Rest: with both copies left alone for a minute, Settings should stay on "Up to date"
   and the processor time of each copy should hardly grow. Compare with the switch off.
10. Many files: before step 2, put 1,000 small made-up notes in A's workspace. All should reach B, with no refusal.
11. The log of each copy should have "[sync] in step: ..." lines, and "[sync] a round failed: ..." only if something went wrong.

Both copies on one PC show the same computer name. In A's list the first row says "This computer" and B's says "Connected".
One PC is fine for all of A: each copy has its own key, and the server inside Mobius has no limit on requests any more.

## B. Two real computers (needs Andrew and a second computer on the same network)
Steps 2 to 7 between them. Allowing the firewall question is likely needed on the first computer. Also: put one to sleep and
wake it, and restart the router or change its network, and see that they find each other again.

Send what you find to the thread "Build teams and sync".
