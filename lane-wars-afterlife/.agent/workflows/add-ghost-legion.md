---
description: Add Ghost Legions, Free Ghosts, hazards, telegraphs, combos, scoring multipliers and optional revival.
---

# /add-ghost-legion

Prerequisite: `/add-act-and-audit` is merged and green.

1. `ghosts.ts`: Spook Energy with regen, hazard catalogue (`HAUNT_COSTS`), cooldowns, 0.8 s telegraph before a hazard becomes live, rejection of placement on dead lanes.
2. Combo detection: at least `COMBO_MIN_GHOSTS` hazards on one lane inside `COMBO_WINDOW_MS` merge into a Tram Rush with bonus points shared by contributors.
3. Scoring: damage and slowdown points, waste penalty, `GHOST_MULTIPLIER` for dead teams, `FREE_GHOST_BONUS` for ejected players.
4. Optional: Revival Bid. A Legion that pools `REVIVAL_COST` haunt points revives its runner with 1 heart once per match.
5. Protocol: `haunt`, `haunt_ack`, `hazard_spawned`, `combo`, `revival`. Schemas and docs first.
6. Phone: Ghost screen with palette, lane selector, energy bar, cooldown rings, combo hint.
7. Projector: telegraph markers on lanes, combo banner, ghost counter per team.
8. Add Ghost bots. Run `pnpm sim` and check the ghost-to-runner activity ratio and score spread.
9. Run `pnpm load` with 100 bots including 40 ghosts; confirm budgets.
10. Commit and summarize.
