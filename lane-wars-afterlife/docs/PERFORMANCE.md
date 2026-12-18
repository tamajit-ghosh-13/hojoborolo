# Performance log

Budgets are defined in `.agent/rules/03-performance.md`. Record every load-test run here.

| Date | Commit | Clients | Vote-to-ack p50 / p95 / p99 (ms) | Tick p95 (ms) | RSS (MB) | Dropped | Result |
|---|---|---|---|---|---|---|---|
| | | | | | | | |

## Profiling notes
Use `node --cpu-prof apps/server/dist/index.js`, open the `.cpuprofile` in DevTools. Common wins: pre-serialize shared JSON fragments, avoid per-player object spreads, disable `perMessageDeflate`.
