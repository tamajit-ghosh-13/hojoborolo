---
name: projector-view
description: Use when building or changing the shared big-screen Canvas view for Lane Wars - the three-lane road, runners, ghost hazards, vote bars, audit overlay, reveal and leaderboard. Optimized for legibility from 20 metres and 60 fps. Do not use for phone UI or server logic.
---

# Projector view skill

## When to use
Any task under `apps/projector/`.

## Layout (1920x1080 design space, scale to fit)
- **Center 60%:** the road, three lanes in perspective, runners with team shapes (Red circle, Blue square, Green triangle).
- **Left or right rail:** team panels - hearts, living and dead counts, live vote bar for current beat.
- **Bottom ticker:** top 5 players, updated at 2 Hz.
- **Top-right corner:** join QR and 4-letter code, always visible until Act I ends, then shrinks.
- **Overlays:** "SABOTAGE DETECTED", audit panel with countdown, "CHAOS MOVE" banner, "COMBO!" banners when ghosts stack hazards.

## Rendering rules
- Canvas 2D, single `requestAnimationFrame` loop. Pre-render sprites and text labels to offscreen canvases.
- Interpolate entity positions between the last two server frames using render time = server time minus 100 ms.
- Particles capped at 300. Screen shake on heart loss (decay over 300 ms) but respect a `reduceMotion` host toggle.
- Text minimum 28 px, white on dark, 6 words max per overlay. Numbers large and animated (count up).
- Colors come from CSS variables read once at startup. Teams must also be distinguishable by shape.

## Sound
- Web Audio, short synthesized or small embedded samples. Cues: jump, hit, heart lost, audit open, ejection sting, ghost combo, death, reveal drumroll.
- Add a host-visible Mute toggle. Audio can only start after a user gesture, so the host panel's Start button unlocks it.

## The reveal (most important 20 seconds of the demo)
Sequence: lights dim, drumroll, each Defector revealed one by one with name, team, hearts caused, and a roast line from `apps/projector/src/roasts.ts`. Then awards, then leaderboard, then the QR to a hosted result page.

## Do not
- Mutate DOM per frame (except the 2 Hz ticker).
- Display nicknames unfiltered; use the server's `displayName` field only.
- Connect as a player. The projector uses the `/projector` socket and receives only the public view.

## Verify
Open at 1920x1080 in the built-in browser with a 60-bot match running; check frame time stays under 16 ms in the performance panel and take screenshots of lobby, Act II, audit and reveal.
