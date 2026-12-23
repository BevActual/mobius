# Trying new mail on Windows, with made-up mail only

`mail-test-server.mjs` is a small mail server for this computer alone (127.0.0.1). It needs Node and nothing else. It
never sends anything on: what Mobius sends is kept in its memory and gone when it stops. **Never use a real mail account
for these checks.**

## Start

1. In one PowerShell window: `node mail-test-server.mjs`. Commands can be typed there, or sent from another window:
   `curl.exe "http://127.0.0.1:1080/new?subject=Hello"`.
2. Start a **test copy** of Mobius with a new, empty data folder and `MOBIUS_TEST=1` set. Without that variable Mobius
   refuses to talk to this server, because it has no TLS.
3. Mail > Add a mail account > Other. Email `ana@example.com`, incoming server `127.0.0.1:1143`, outgoing server
   `127.0.0.1:1025`, app password `app-pass`. Two messages appear.
4. Type `status`. Within ten seconds it says `1 waiting for mail`.

## Checks (E9 to E11 in the 0.1.46 list)

| | Do | Should happen |
|---|---|---|
| New mail | `new Hello`, five times | Each shows by itself within about a second. `status` stays at 1 connection. |
| Cut line | `drop`, then `new After the cut` | Shows after about 5 seconds, no error stays on screen, 1 connection again. |
| Server away | `refuse`, `drop`, wait 2 minutes, `new While away`, `accept` | Shows within a minute or two (Mobius tries again less and less often, at most 5 minutes apart). |
| Dead line | `silent`, `new Dead line`, `speak` | Shows within about 6 minutes (5.5 on Linux): the usual look, as nothing tells a computer that a line went dead. |
| Sleep | Sleep the PC, wait 5 minutes, wake it, then `new After sleep` | Shows within about a minute. `status`: 1 connection, not more. Do it twice. |
| Line dead after sleep | Leave the PC awake until `status` says 1 waiting. `silent`, `new Asleep`, `speak`, then sleep the PC at once for 5 minutes and wake it | Shows within about 70 seconds of waking. This is the real case: a connection inside one PC survives sleep, one to a server elsewhere does not, so `silent` stands in for that. |
| Line dead after sleep, without sleeping the PC | `silent`, `new Asleep`, `speak`, then at once `.\pause.ps1 -Id <the test copy's main process> -Seconds 200`. Its window is frozen meanwhile. Check the path it prints is the test copy's | Shows about 70 seconds after going on (66 on Linux, with the program stopped for 200 seconds). To Mobius a pause is the same as sleep: the clock jumps by more than 3 minutes, which is what it looks for. |
| A reply | Open a message, Reply, type, tap Send (3 quick taps on 3 messages, 3 slow) | After ten seconds `sent` lists each reply once under "Handed over to send" and once under "In the server's Sent". No draft is left in Mobius. |
| At rest | Leave it 10 minutes with the account connected | Memory and processor as without an account. |

`quit` stops the server. Delete the test copy's data folder afterwards.
