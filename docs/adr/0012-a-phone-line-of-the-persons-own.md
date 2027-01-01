# ADR 0012: A phone line of the person's own

Status: accepted (2027-01-01) for answering missed calls. Texts and calling out are not decided.

## Context

A phone number has to come from a phone company, and it costs money each month. Most assistants that answer the phone run on
their maker's server, which hears every call. Mobius works with no account and no server of ours.

## Decision

1. **The person brings the number.** They open an account with a phone service they choose. Mobius never buys one or resells one.
2. **Mobius signs in by SIP**, the standard desk phones use, from the person's own computer. No server of ours is in the way, and
   any service with SIP accounts will do.
3. **We wrote the small part of SIP we need** (`crates/mobius-line`): sign in, take a call, carry G.711 sound, hang up. The
   libraries looked at were far larger than one incoming call needs, and some are copyleft. The crate starts no threads
   until a line is connected.
4. **Calls are messages.** They are kept in `messages-calls.json`, words only. The password is in the computer's secret store.

## Consequences

- With the computer off, Mobius can't answer. The phone service's voicemail does.
- Calls are not sealed between the computer and the phone service, as with most desk phones. Sealing them (TLS and SRTP) comes before we
  recommend this to people on networks they don't trust.
- Every service has its own habits. Each one we name in the guide has to be tried for real first.
- Our own SIP code reads what strangers send. It takes packets only from the signed-in service, and sound only from the address the
  call names.
