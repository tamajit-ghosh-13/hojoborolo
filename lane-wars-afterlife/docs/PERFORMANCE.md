# Performance log

Budgets are defined in `.agent/rules/03-performance.md`. Record every load-test run here.

| Date | Commit | Clients | Vote-to-ack p50 / p95 / p99 (ms) | Tick p95 (ms) | RSS (MB) | Dropped / Invalid | Result |
|---|---|---|---|---|---|---|---|
| 2026-12-18 | f1f24e5+step3 | 100 (34 ghosts, ~30s) | 0.4 / 1.0 / 1.5 | 1.89 (peak) / 0.77 | 84.9 | 0 / — | PASS |
| 2026-12-18 | 99d736b+step4 | 100 (0→100 ghosts, 120s) | 0.4 / 1.1 / 1.7 | 3.78 (peak) / 0.95 | 84.8 | 0 / 0 | PASS |
| 2026-12-19 | feat/first-person-pack | 100 (pack survival, 12s) | 0.3 / 1.0 / 2.0 | 1.30 (peak) / 1.22 | 77.9 | 0 / 0 | PASS |

## Budget Check (2026-12-18, 120s 100-client localhost run)
- **Tick time p95 (< 5 ms):** `3.78 ms` peak, `0.95 ms` steady — PASS
- **Per-player beat snapshot (< 1 KB):** `970 B` max (`1809 B` one-time Epilogue `end` summary) — PASS
- **Projector payload (< 8 KB, <= 15 Hz):** `3860 B` max (`1848` frames / `120 s`) — PASS
- **Memory (< 150 MB RSS):** `84.8 MB` peak — PASS
- **Vote-to-ack p95 (< 250 ms localhost):** `1.1 ms` (`haunt` p95 `1.4 ms`) — PASS
- **Phone bundle (< 80 KB gzipped):** `23.82 KB` total (`19.63 KB` JS + `2.11 KB` CSS + `2.08 KB` HTML) — PASS
- **Venue hotspot (5 physical phones + 95 bots):** Not yet run (requires physical phones & venue hotspot/router).

## Profiling notes
Use `node --cpu-prof apps/server/dist/index.js`, open the `.cpuprofile` in DevTools. Common wins: pre-serialize shared JSON fragments, avoid per-player object spreads, disable `perMessageDeflate`.
