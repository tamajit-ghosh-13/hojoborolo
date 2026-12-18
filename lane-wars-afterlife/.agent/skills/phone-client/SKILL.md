---
name: phone-client
description: Use when building or changing the player phone controller for Lane Wars - join screen, role-aware UI, fog window views, voting buttons, audit screen, ghost haunt panel, reconnect, haptics. Mobile web only. Do not use for server logic or the projector.
---

# Phone client skill

## When to use
Any task under `apps/phone/`.

## Screens (one DOM view at a time, no router library)
1. **Join** - code (prefilled from QR), nickname, big Join button.
2. **Lobby** - team badge (color and shape), "waiting for host", fun idle animation.
3. **Runner** - the main controller. Top: team hearts and window view. Bottom half: five thumb buttons (Jump, Slide, Hold, Dash, Collect). Chips counter and a double-down toggle.
4. **Audit** - list of teammates with a large tap target each, Skip button, 15 s countdown ring.
5. **Ghost** - hazard palette (pothole, tram, banana, fake coin, jhumka-wallah), lane selector, Spook Energy bar, cooldown rings, combo hint when others target the same lane.
6. **Result** - personal score, role reveal, awards, share-card button.

## Requirements
- Single `main.ts` state machine driven by server messages; UI is a pure function of the last snapshot.
- Update DOM with `textContent` and class toggles. Never `innerHTML` with server or user strings.
- Buttons respond on `pointerdown`, not `click`. Apply pressed state instantly, then wait for ack.
- Call `navigator.wakeLock.request('screen')` on join, re-request on `visibilitychange`.
- `navigator.vibrate` for: damage taken (200 ms), audit open (short double buzz), you were ejected (long). Guard with `if ('vibrate' in navigator)`.
- Persist session token in `localStorage`. On load, if a token exists, auto-reconnect and skip Join.
- Show a thin reconnect banner when the socket drops and retry with exponential backoff (500 ms to 4 s, jittered).
- Portrait only, 360 px minimum. Test at 360x640, 390x844, 412x915.

## What the fog windows look like
| Window | Render |
|---|---|
| Eyes | Own lane strip, obstacles as icons with distance markers |
| Scout | Three lanes, obstacle silhouettes with no type label |
| Oracle | One big card: "NEXT: SLIDE in 0.9 s" |
| Blind | Dark screen, pulse ring near impact, haptic tick |

A **Glitched** player sees the same UI with no indication. Do not add any visual hint of glitching.

## Do not
- Put role names in the DOM or in `console.log`.
- Cache snapshots from other beats; always render the latest.
- Add dependencies. Bundle target is under 80 KB gzipped.

## Verify
Run `pnpm dev`, join with five browser tabs at phone size via the built-in browser, join with bots (`pnpm sim --join 55`), and play a full match checking each screen.
