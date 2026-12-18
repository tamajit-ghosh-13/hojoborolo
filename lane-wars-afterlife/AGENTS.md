# AGENTS.md — Lane Wars: Afterlife

Cross-tool entry point for coding agents (Antigravity reads this natively). Read this first, then the files it points to.

## What we are building
A real-time browser party game for 60+ phones and one projector. Three teams share a 3-lane endless runner, vote on each move, hide traitors among themselves, and turn into hazard-placing ghosts when they die. Full spec: `docs/PROBLEM_STATEMENT.md`.

## Source of truth order
1. `docs/PROBLEM_STATEMENT.md` — what the game is
2. `docs/PROTOCOL.md` — message shapes between server and clients
3. `docs/ARCHITECTURE.md` — how the pieces fit
4. `.agent/rules/*` — hard constraints (always on)
5. `.agent/skills/*` — how to do specific kinds of work
6. `.agent/workflows/*` — step-by-step procedures you run on request

If two files disagree, the lower number loses. Flag the conflict instead of guessing.

## Stack (fixed, do not swap)
- Server: Node 20, TypeScript, `ws`, plain `http`. No framework.
- Clients: Vite, TypeScript, vanilla DOM for phone; Canvas 2D for projector. No React.
- Shared: `packages/shared` (types, constants, balance config, zod schemas).
- Tests: Vitest. Load test: custom `ws` bot swarm.
- Package manager: pnpm workspaces.

## Repo layout
```
apps/server      authoritative game server
apps/phone       player controller (mobile web)
apps/projector   shared big-screen view (Canvas 2D)
apps/host        host control panel (laptop)
packages/shared  types, protocol schemas, balance config
tools/bots       bot swarm + load test
docs/            specs
.agent/          Antigravity rules, skills, workflows
```

## Commands
- `pnpm i` — install
- `pnpm dev` — server + all clients with hot reload
- `pnpm test` — unit tests
- `pnpm sim` — headless 60-bot match, prints balance report
- `pnpm load` — ramp 100 bot sockets, prints latency percentiles
- `pnpm build` — production bundles into `dist/`
- `pnpm lan` — serve on LAN IP and print QR for phones

## Definition of done (every change)
- Typechecks, tests pass, `pnpm sim` completes without errors.
- No hidden-information leaks (see `.agent/rules/02-security-hidden-info.md`).
- Per-player payload stays under 1 KB, tick budget under 5 ms (see `.agent/rules/03-performance.md`).
- Small commit with a clear message.

## Working style
- Plan before multi-file changes: list the files you will touch, then proceed.
- Prefer the smallest change that works. No speculative abstractions.
- Never invent protocol messages; add them to `docs/PROTOCOL.md` and `packages/shared` first.
- When unsure about a game rule, ask. Do not silently pick one.
