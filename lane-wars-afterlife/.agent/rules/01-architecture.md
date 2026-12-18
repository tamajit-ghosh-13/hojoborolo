# Rule 01 — Architecture (always on)

## Authority
- The **server is the only source of truth** for roles, windows, the road, votes, hearts, scores and timers.
- Clients are renderers and input devices. A client never decides an outcome.

## Loop
- Simulation tick: **20 Hz** fixed timestep, `setInterval` driven by a monotonic clock correction (no drift accumulation).
- Game **beat**: every 1200 ms (configurable). Votes are collected, tallied per team, resolved, then broadcast.
- The road is generated from a **seeded PRNG** (`mulberry32`) so a match can be replayed from `seed + event log`.

## State shape
- One `Room` object in memory. Players, teams, runners, ghosts, audits are plain data in typed maps.
- All mutations go through pure functions in `apps/server/src/engine/*` that take `(state, event) -> state'` plus emitted events. The network layer must not mutate state directly.
- Every state-changing event is appended to an in-memory event log (for replay and the reveal screen).

## Transport
- WebSocket via `ws`. JSON messages validated with zod schemas from `packages/shared`. Message types are listed in `docs/PROTOCOL.md`.
- Phones get **per-player payloads**. The projector gets the **public view**. The host gets the **admin view**. Three distinct serializers, no shared "full state" object ever leaves the server.
- Heartbeat ping every 5 s; mark `disconnected` after 12 s; keep the seat for the whole match.

## Reconnect
- On join the server issues a signed session token (HMAC with an in-memory secret). Client stores it in `localStorage`. Reconnect with the token restores role, team, window and score and resends the current per-player snapshot.

## Folder discipline
- `engine/` pure game logic, no I/O
- `net/` sockets, auth, rate limiting, serializers
- `sim/` bots and headless match runner
- Do not import `net/` from `engine/`.
