---
description: Add Defectors, the Drop, audits, ejections and the Distrust debuff on top of the vertical slice.
---

# /add-act-and-audit

Prerequisite: `/build-vertical-slice` is merged and green.

1. Extend `roles.ts`: Defectors (`DEFECTORS_PER_TEAM`), Glitched flag, never assign to late joiners.
2. Add Defector scoring in `scoring.ts`: influence plus hearts lost, minus ejection penalty. Add tests.
3. Add phases `TheDrop`, `ActII`, `ActIII` to `phases.ts` with timings from `balance.ts`.
4. Implement `audit.ts`: open every `AUDIT_EVERY_S`, collect accusations per team, eject plurality target, apply shield or Distrust, create Free Ghost marker (ghost powers come in the next workflow).
5. Protocol: add `audit_open`, `audit_vote`, `audit_result`. Update schemas and `docs/PROTOCOL.md`.
6. Phone: Audit screen with 15 s ring. Projector: SABOTAGE DETECTED overlay and audit panel.
7. Add leak test: no phone payload before reveal contains another player's role.
8. Add Defector and Auditor bots. Run `pnpm sim` over 20 seeds and report Defector survival and audit accuracy against targets in the `balance-and-bots` skill.
9. Commit and summarize.
