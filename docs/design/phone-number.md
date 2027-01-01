# A phone line

Mobius answers the calls you miss, asks who is calling and why, and leaves it in Messages. This is the first of four parts;
texts, reaching Mobius from a phone, and Mobius calling for you are drawn and not built. Drawings:
`design/looks/158-phone-number` in the shared folder; what was built is in `built` beside them. Why it is made this way:
[ADR 0012](../adr/0012-a-phone-line-of-the-persons-own.md).

## How a call goes

1. The person's own carrier forwards the calls they miss to a number from a phone service. Mobius is signed in to that
   service from this computer, as a desk phone would be.
2. Mobius answers: "Hi, this is Mobius, Ana's assistant. I write down what you say for Ana. Who's calling?" It always says
   what it is and that it writes things down.
3. It listens, asks at most a few short questions, says goodbye and hangs up. Talking over Mobius stops it.
4. The call becomes one message in Messages, in a conversation with that caller, and a row under **Needs you** on the Desk.

## What shows

- **The card**: what it was about in one line, who needs what, then the buttons: **Add Sunday 6 PM** when a day and an hour were
  said, **Remind me today at 5 PM** when an answer is wanted by then. Each can be undone. What was said is under it, open
  for the newest call and folded for the others.
- **The list**: a small phone mark before the line. Calls from contacts carry the contact's name.
- **Spam and silent calls** from numbers nobody knows are one quiet row each, don't count as unread and don't reach the Desk.
  A contact's call is never put there.
- **Needs you** holds a call until it is opened.
- There is no reply box, because nothing can be sent over the line yet.

## Rules

- **No greeting, no call.** A call is taken only once the greeting has been spoken with the chosen voice and heard back with the
  chosen listening. Until then, and when two calls are already going, Mobius says it is busy and the service's own voicemail takes it.
- **The model is given nothing of the person's** but the name Mobius calls them by. It has no tools on a call, so a caller
  can't talk it into anything: no files, no calendar, no sending.
- **Answers don't wait for a slow model.** After 2.5 seconds, or without a model, Mobius follows a fixed script.
- **The one-line summary is checked** against what was said: a number, a day or a time nobody said drops it, and the caller's own
  words are shown.
- **Only words are kept**, in `messages-calls.json` in Mobius's data. The sound is never written down.
- **Nothing is added by itself.** The event and the task wait for a press.

## The parts

| Part | Where |
| --- | --- |
| Signing in, calls and sound (SIP, RTP, G.711) | `crates/mobius-line` |
| A pretend phone service, for tests | `crates/mobius-line/src/fake.rs`, and the program `fake-phone-service` |
| What is said, and the calls kept | `crates/mobius-host/src/apps/messages/phone.rs` |
| The lines that are open, voice and model | `crates/mobius-host/src/bridge/phone.rs` |
| The card, its buttons and the sign-in | `apps/desktop/src/apps/messages/PhoneCall.tsx`, `phone-call.ts`, `PhoneLine.tsx` |

To hear it with real voices, run `fake-phone-service <user> <password>`, connect Mobius to the address it prints, and type
`call +14155550117 _ one.wav two.wav`. It prints how long each answer took, and keeps what the caller heard in the folder named by
`FAKE_PHONE_KEEP`.

## Measured and not tried

On a four-core Linux computer, with Moonshine listening, Supertonic speaking and no model, an answer began 1.4 to 2.1 seconds after the
caller stopped. Names are the weak spot over a phone line: "Marta" was once written down as "Mar."; days, times and a
spoken phone number came out right.

Not tried: a real phone service or number, a carrier's forwarding, Windows and its firewall, home routers of different kinds,
and a real model on a call. Not built: sealed calls (TLS and SRTP), so words travel to the phone service unsealed; SRV
lookup; and answering while the computer is off, which the service's voicemail does.
