---
description: Run the 100-client socket load test, record results, and fix any budget violation.
---

# /load-test

1. Start the server with `pnpm dev:server` (production build if available: `pnpm build && pnpm start`).
2. Run `pnpm load --clients 100 --ramp 10s --duration 120s`.
3. Record in `docs/PERFORMANCE.md`: date, git commit, p50/p95/p99 vote-to-ack, tick time p95, RSS, dropped and invalid messages.
4. Compare with `.agent/rules/03-performance.md`. If any budget fails, profile with `node --cpu-prof`, fix the top offender, rerun.
5. Repeat the run on the real venue-like path: laptop hotspot, five real phones plus 95 bots on the laptop.
6. Report pass or fail per budget with numbers.
