---
name: game-server
description: Use when implementing or changing the authoritative Node server for Lane Wars - the engine (beats, voting, roles, windows, audits, ghosts, scoring), the WebSocket layer, serializers, reconnect, and the event log. Do not use for phone or projector UI work.
---

# Game server skill

## When to use
Any task under `apps/server/` or `packages/shared/`.

## Procedure
1. Read `docs/PROBLEM_STATEMENT.md` sections 3 and 7, and `docs/PROTOCOL.md`.
2. If the task adds or changes a message, update `packages/shared` schemas and `docs/PROTOCOL.md` **first**.
3. Implement logic as pure functions in `apps/server/src/engine/`. Wire it into `net/` last.
4. Add a unit test per function, and a leak test if a serializer changed.
5. Run `pnpm test` then `pnpm sim`. Check the sim report for crashes and for balance sanity (see `balance-and-bots` skill).

## Engine modules (create as needed)
| File | Responsibility |
|---|---|
| `rng.ts` | seeded `mulberry32`, `pick`, `shuffle` |
| `road.ts` | generate obstacles per lane from seed, difficulty curve by distance |
| `roles.ts` | assign teams, Defectors (about 3 per team), Glitched (about 10%), rotate windows |
| `windows.ts` | build what each window type can see for a given beat |
| `beat.ts` | collect votes, tally per team, tie-break, resolve runner action, apply damage |
| `audit.ts` | open audit, tally accusations, eject, apply buff or debuff, create Free Ghost |
| `ghosts.ts` | Spook Energy, hazard placement, telegraph, combos, revival bid |
| `scoring.ts` | contrarian payout, Nerve chips, survival bonus, ghost multipliers, awards |
| `phases.ts` | Lobby, Act I, The Drop, Act II, Act III, Epilogue state machine |

## Rules of thumb
- Resolve everything on the beat boundary. Between beats only timers and energy regen run.
- Tie-break: seeded roll, and emit a `chaos_move` event so the projector can show it.
- Contrarian payout: `base * clamp(1 / share, 1, 4)` where `share` is the fraction of the team that voted the correct action. Cap per-beat payout so one lucky vote cannot decide the match.
- A Defector's score comes from `influence` (votes that followed their shout, tracked via the host-only `shout` tag if used) and from hearts lost by their team. Ejection subtracts a fixed penalty.
- Late joiners are Crew only.

## Gotchas
- Do not iterate `Map` while mutating it. Collect, then apply.
- A team with zero living voters must skip resolution and use the default action (Hold).
- If the host pauses, freeze timers using the monotonic clock, not `Date.now()` arithmetic.
- Keep the event log bounded (ring buffer of last 5000 events) but retain all audit and death events for the reveal.
