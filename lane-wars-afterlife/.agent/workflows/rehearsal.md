---
description: Final pre-event pass - build, offline fallback, QR, projector check, pitch timing.
---

# /rehearsal

1. `pnpm build` and `pnpm lan`. Confirm the QR on the projector opens the join page from a phone on the hotspot.
2. Kill Wi-Fi on the laptop, run on the hotspot only. Confirm everything still works.
3. Run a 60-bot plus 5-phone full match. Confirm Act I to reveal completes with no crash and under 2% dropped players.
4. Check each screen in the built-in browser at 390x844 (phone), 1920x1080 and 1366x768 (projector).
5. Verify mute, pause, kick, end-match and add-bots on the host panel.
6. Time the pitch: demo script from `docs/REHEARSAL_CHECKLIST.md` must finish in under 2:45.
7. Create a final tag, push the repo, and print the checklist results.
