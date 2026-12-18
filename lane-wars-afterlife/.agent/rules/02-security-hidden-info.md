# Rule 02 — Hidden information and security (always on)

This game is a trust game. A single leak ruins the reveal.

## Never send to a phone
- Other players' roles (Defector, Glitched)
- The true road for any lane outside the player's window
- Other players' windows, glitch status or individual votes
- The identity of audit targets before the audit opens
- Any server secret, seed or token

## Phones may receive
- Own role and team, own window contents, own score, own chips
- Team-level aggregates (vote bars as percentages, hearts, runner position)
- Public events (audit results, ejections, deaths)

## Serializer contract
- `serializePhone(state, playerId)`, `serializeProjector(state)` and `serializeHost(state)` are the only functions allowed to build outbound state.
- Every serializer has a unit test that builds a state with a Defector and a Glitched player and asserts the forbidden fields are absent from every other player's payload. Add a test whenever a field is added.

## Input hardening
- Validate every inbound message with zod. Drop and count invalid ones.
- Rate limit: max 10 messages/s per socket, max 1 vote per beat per player (last vote wins within the beat, earlier ones are overwritten, not summed).
- Reject votes from dead teams, ejected players (for runner votes) and wrong-phase messages.
- Nicknames: 2–16 chars, trimmed, unique in room, profanity-filtered, strip control and zero-width characters, escape on render (use `textContent`, never `innerHTML` with user text).
- Host endpoints are protected by a host key printed on the laptop terminal at startup, passed in the WebSocket query string.

## Cheating
- Assume phones have devtools open. Nothing a client sends may be trusted for scoring. The server computes correctness itself.
