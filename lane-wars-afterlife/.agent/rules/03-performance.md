# Rule 03 — Performance budgets (always on)

These are hard budgets. If a change breaks one, fix it or revert it.

## Server
| Metric | Budget |
|---|---|
| Tick time (sim + serialize + send) at 100 sockets | under 5 ms p95 |
| Per-player outbound payload | under 1 KB per beat |
| Projector outbound payload | under 8 KB per frame message, sent at most 15 Hz |
| Memory at 100 players | under 150 MB RSS |
| Inbound messages | 1 vote per player per beat; haunts max 3 per second per ghost |

## How to stay inside them
- Send **deltas** for the projector after the first full frame; send **full small snapshots** to phones once per beat (they are tiny).
- Pre-serialize shared fragments once per tick and reuse the string. Do not `JSON.stringify` per player for shared parts.
- No allocations inside the tick hot path where avoidable: reuse arrays, avoid spreading large objects.
- Use `ws` `perMessageDeflate: false` (CPU cost outweighs savings on tiny messages).
- Never use `setInterval` for per-player timers. One global timer wheel.

## Phone client
- Bundle under 80 KB gzipped. No framework, no big libraries.
- Touch response under 50 ms: render the pressed state immediately, then confirm.
- Request Screen Wake Lock on join; re-request on `visibilitychange`.
- Vibration (`navigator.vibrate`) for impact cues, guarded by feature detection.
- Works at 360x640. Everything primary reachable by thumb at the bottom half.

## Projector client
- 60 fps on an integrated-GPU laptop at 1920x1080, Canvas 2D only.
- Pre-render sprites to offscreen canvases. Cap particles at 300. No per-frame DOM writes except the leaderboard ticker (update at 2 Hz).
- Interpolate between server frames (render time = server time minus 100 ms) so 15 Hz updates look smooth.

## Verification
- `pnpm load` must show p95 vote-to-ack under 250 ms on localhost with 100 bots and under 500 ms through a real phone hotspot.
- Record results in `docs/PERFORMANCE.md` after each significant change.
