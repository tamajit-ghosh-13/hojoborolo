# Rule 04 — Code style (always on)

- TypeScript `strict: true`. No `any` without a one-line justification comment.
- Named exports only. One concept per file, files under 300 lines.
- Constants and balance numbers live in `packages/shared/src/balance.ts`, never inline. Every number a designer might tune goes there with a short comment.
- Functions in `engine/` are pure and deterministic given `(state, event, rng)`.
- Use discriminated unions for messages and events. Exhaustive `switch` with a `never` default.
- Comments explain *why*, not *what*. No dead code, no commented-out blocks.
- CSS: one stylesheet per app, CSS variables for the team palette. Teams are distinguished by **color and shape** (Red circle, Blue square, Green triangle) for color-blind safety.
- Text on the projector: minimum 28 px, high contrast, no more than 6 words per overlay.
- Commits: small, imperative, scoped (`engine: add audit resolution`). Commit after each working step.
- Tests: Vitest, colocated `*.test.ts`. Every engine function has at least one test; every serializer has a leak test.
