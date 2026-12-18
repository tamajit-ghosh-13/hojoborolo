---
name: balance-and-bots
description: Use when writing or running bot players, the headless match simulator, the load test, or when tuning game balance numbers (Defector count, damage, payouts, energy, speed curve). Do not use for UI work.
---

# Balance and bots skill

## When to use
Any task under `tools/bots/`, `apps/server/src/sim/`, or edits to `packages/shared/src/balance.ts`.

## Bot behaviors
| Bot type | Behavior |
|---|---|
| Honest | Votes the true safe action for what its window shows, with 10% random error |
| Glitched | Same as Honest but uses a corrupted view 20% of beats |
| Defector | Votes a harmful action 60% of beats, honest otherwise, to simulate cover |
| Lazy | Skips 50% of beats (real students will do this) |
| Ghost | Places hazards at random living lanes, favors the lane with the most votes for combos |
| Auditor | Accuses randomly early, then weighs hearts lost per player late |

Bots connect over real WebSockets, so they exercise the full network path.

## Commands
- `pnpm sim --players 60 --seed 42` - headless match, no sockets, prints a report
- `pnpm sim --join 55` - connect 55 socket bots to a running server for manual play
- `pnpm load --clients 100 --ramp 10s` - socket swarm, prints p50/p95/p99 vote-to-ack latency, dropped messages, RSS

## The balance report must include
- Match length and who died when
- Share of beats where the winning action got under 85% of the vote (target at least 40% in Act I)
- Defector survival rate to reveal (target 50 to 80%) and audit accuracy
- Ghost activity per minute versus runner activity per minute (target ratio at least 0.7)
- Score distribution: top player share of total (target under 4%) and spread between median and top
- Fraction of players with zero score (target 0%)

## Tuning workflow
1. Run `pnpm sim` over 20 seeds.
2. Compare against targets above.
3. Change one number in `balance.ts`, rerun, record the before and after in the commit message.
4. Never tune by editing engine code; only constants.

## Knobs (all in `balance.ts`)
`BEAT_MS`, `HEARTS`, `DEFECTORS_PER_TEAM`, `GLITCH_RATE`, `GLITCH_BEAT_RATE`, `WINDOW_ROTATE_S`, `AUDIT_EVERY_S`, `AUDIT_DURATION_S`, `SPEED_CURVE`, `PAYOUT_BASE`, `PAYOUT_CAP`, `CHIPS_MAX`, `SPOOK_REGEN_PER_S`, `HAUNT_COSTS`, `COMBO_WINDOW_MS`, `COMBO_MIN_GHOSTS`, `GHOST_MULTIPLIER`, `FREE_GHOST_BONUS`, `REVIVAL_COST`.
