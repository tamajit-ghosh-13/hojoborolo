---
description: Build the smallest playable end-to-end slice - join, teams, roles, windows, beat voting, runner damage, projector, reveal.
---

# /build-vertical-slice

Goal: a 10-bot plus 2-real-phone match that runs lobby to reveal with Act I only (no audits, no ghosts yet).

1. Scaffold the pnpm workspace per `AGENTS.md` layout. Add TypeScript, Vite, Vitest, `ws`, `zod`. Produce an implementation plan artifact and wait for no approval; proceed.
2. `packages/shared`: types, `balance.ts`, zod schemas for `join`, `vote`, `snapshot`, `projector_frame`, `host_cmd`. Update `docs/PROTOCOL.md` to match.
3. `apps/server/engine`: `rng`, `road`, `roles`, `windows`, `beat`, `phases` (Lobby, Act I, Epilogue only). Unit tests for each.
4. `apps/server/net`: HTTP static serving, `/play`, `/projector`, `/host` sockets, token auth, rate limit, three serializers with leak tests.
5. `apps/phone`: Join, Lobby, Runner, Result screens with the four windows.
6. `apps/projector`: lobby with QR and roster, road with three runners and vote bars, simple reveal.
7. `apps/host`: Start, Pause, End, Add 10 bots.
8. `tools/bots`: Honest, Glitched, Lazy bots.
9. Run `pnpm test`, `pnpm sim`, then play manually with two real phones plus bots. Screenshot phone and projector.
10. Commit with a walkthrough: what works, what is stubbed, what was not verified.

Stop and report if any budget in `.agent/rules/03-performance.md` is exceeded.
