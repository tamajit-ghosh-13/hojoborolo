# Architecture

```
 phones (60+) --WS /play-->  +-------------------+  --WS /projector--> projector (Canvas)
                             |  Node server      |
 host (laptop) --WS /host--> |  net/  engine/    |
                             |  sim/ (bots)      |
                             +-------------------+
                                     |
                         seed + event log (memory, JSON snapshot every 10 s)
```

## Components
- **engine/** pure functions: state in, state plus events out. Deterministic from the seed.
- **net/** sockets, token auth, rate limits, the three serializers (phone, projector, host).
- **apps/phone** vanilla TS state machine, renders the latest snapshot.
- **apps/projector** Canvas 2D renderer with interpolation.
- **apps/host** minimal admin UI.
- **tools/bots** socket bots and the load test.

## Deployment (event day)
Primary: laptop runs the server, creates a phone hotspot or uses venue LAN; the QR points to `http://<laptop-ip>:3000/`. Secondary: same build on a free-tier host with a relay URL printed on the projector as a text fallback. Never depend on external APIs at runtime; fonts and sounds are bundled.

## Crash recovery
Snapshot of players, scores, phase and seed written to `./snapshot.json` every 10 s. On restart with `--resume`, the server reloads it; phones reconnect with their tokens and continue.

## Data flow per beat
1. Phones send `vote` during the beat.
2. At the beat boundary the engine tallies per team, resolves actions, applies damage, updates scores.
3. Server serializes per-player snapshots and one projector frame, and sends them.
4. Ghost hazards are processed in the same tick on their own timers.
