# Performance log

Budgets are defined in `.agent/rules/03-performance.md`. Record every load-test run here.

| Date | Commit | Clients | Vote-to-ack p50 / p95 / p99 (ms) | Tick p95 (ms) | RSS (MB) | Dropped | Result |
|---|---|---|---|---|---|---|---|
| 2026-12-18 | f1f24e5+step3 | 100 (34 ghosts) | 0.4 / 1.0 / 1.5 | 1.89 (peak) / 0.77 | 84.9 | 0 | PASS |

## Profiling notes
Use `node --cpu-prof apps/server/dist/index.js`, open the `.cpuprofile` in DevTools. Common wins: pre-serialize shared JSON fragments, avoid per-player object spreads, disable `perMessageDeflate`.
