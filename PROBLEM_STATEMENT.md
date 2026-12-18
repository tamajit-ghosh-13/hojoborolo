# LANE WARS: AFTERLIFE — Problem Statement

> One shared projector. 60+ phones. Three teams racing down a haunted road. When your runner dies you don't lose, you get promoted to a ghost and start ruining everyone else's night. Somewhere in every team, a few people are secretly working against it.

---

## 1. Why this exists (the problem)

Crowd games built on "everyone votes, majority wins" collapse into **consensus**. If the obstacle is visible to all, everyone votes "jump" and nothing interesting happens. Three other failure modes follow:

1. **No disparity.** All phones show the same information, so all phones vote the same way.
2. **Losers sulk.** Being eliminated is punishing, so ~half the room goes quiet by the midpoint.
3. **No social layer.** The room does not talk, bluff, accuse or trust, so it feels like a poll, not a game.

**The problem to solve:** design and build a real-time, browser-based, 60+ player game where the crowd's collective decision-making is *hard*, because information is unevenly distributed, incentives are mixed, and being wrong or dead is still rewarding. It must run on phones scanned from a QR code, with zero installs, on a venue network we do not control.

## 2. Product vision

A Subway-Surfers-style endless runner, played by committee, on three lanes, with three teams, plus an Among-Us-style hidden-traitor layer, plus a ghost layer that turns the dead into the most active players. It must be loud, funny and legible from the back of a hall.

**Design pillars**

| Pillar | Meaning |
|---|---|
| **Nobody sees the whole road** | Every player has a different view of the future (fog windows), so honest players disagree for real reasons. |
| **Dying is a promotion** | A dead team becomes a Ghost Legion with its own scoring and powers. No one sits idle. |
| **Trust is the resource** | Defectors and glitchy feeds mean you cannot take any shout at face value. |
| **Contrarian pays** | Being right *against* the crowd pays more than being right with it. |
| **Legible from 20 metres** | Big shapes, big numbers, loud sounds, short text on the projector. |
| **Cannot fail on stage** | Server-authoritative, reconnect-friendly, bot-fillable, LAN fallback. |

## 3. Game overview

- **Players:** 30–100 (target 60). Late join allowed (assigned a low-risk role).
- **Teams:** 3 (Red, Blue, Green), auto-balanced to within ±1 player.
- **Match length:** ~8 minutes plus a 90-second reveal.
- **Screens:** one **Projector** (shared, spectator), N **Phones** (private controllers), one **Host** panel (laptop).
- **Win condition:** highest **individual score** wins the room. The best **team** is the last runner alive (ties broken by distance). Awards are given for secondary titles.

### 3.1 The road

Three parallel lanes, one runner per team, one per lane. Runners auto-run forward at a speed that increases over time. Runners cannot change lanes (the lane is the team's identity). They can **Jump**, **Slide**, **Hold** (do nothing), **Dash** (burn a charge to skip a hazard) and **Collect** (grab coin lines by timing).

Each runner has **3 hearts**. A collision costs one heart and a short stagger. At zero hearts the runner dies and the team becomes a Ghost Legion.

### 3.2 The beat

Gameplay runs in **beats** of ~1.2 seconds. On each beat every living team's players choose one action. The server tallies per team, the plurality wins (ties broken by a seeded random roll shown on screen as "chaos move"), and the runner performs it. A small share of players vote on every beat; others skip, which is fine.

### 3.3 Fog windows (hidden information)

Each player is assigned a **Window** at join. Windows rotate every ~45 seconds so no one is permanently blind or permanently powerful.

| Window | Sees | Cannot see |
|---|---|---|
| **Eyes** | Own lane, next 1.5 s, full detail | Other lanes |
| **Scout** | All 3 lanes, next 2.5 s, shapes only (no type) | Obstacle type (jump or slide?) |
| **Oracle** | Only the very next obstacle in own lane, exact type and timing | Everything else |
| **Blind** | Nothing; only a vibration cue near impact | Everything |

About **10–12%** of players get a **Glitch** overlay: their feed shows a plausible but wrong obstacle for ~20% of beats. Glitched players are *not told*. They sincerely shout the wrong thing, which is the point.

### 3.4 Hidden roles

| Role | Share | Knows | Wants |
|---|---|---|---|
| **Runner Crew** (default) | ~85% | Only their own window | Keep the runner alive, score points |
| **Defector** | ~3 per team | They are defectors; sees *true* road | Make own team lose hearts without being caught. Earns while their team bleeds. |
| **Glitched** | ~10% | Nothing (they believe they are honest) | Same as Crew, but their data is bad |

Defectors vote their secret objective but can also vote honestly to keep cover. A defector is rewarded for *influence* (convincing others) and for hearts lost, and penalised if ejected.

### 3.5 Audits (Among-Us layer)

Every ~75 seconds, an **Audit** opens for 15 seconds. Each team votes to eject one suspect. Outcomes:

- **Correct (a Defector):** Defector ejected, team gains +1 heart-shield, accusers earn bonus points.
- **Wrong (an honest player):** Honest player ejected, team gets a short "Distrust" debuff (slower votes), the ejected player becomes a **Free Ghost** and earns from haunting *all* lanes including their old team.
- **Skip:** no ejection, no change.

Ejected Defectors also become Free Ghosts, so being caught is not the end of the fun.

### 3.6 Ghost Legions (dying is a promotion)

When a runner dies, its whole team becomes a **Ghost Legion**. Ghosts get a Haunt panel:

- Place hazards into **living** lanes (pothole, tram, banana peel, fake coin, "dhaka" crowd, jhumka-wallah blocking the lane).
- Each hazard costs **Spook Energy** (regenerates), has a cooldown, and a **telegraph** (~0.8 s warning) so it is fair.
- **Combo Haunts:** if 5+ ghosts target the same lane inside a 2-second window, the hazards merge into a bigger one (e.g. Tram Rush), worth more points and more entertaining.
- Ghosts score for damage dealt and slowdowns caused, and **lose** points for wasted hazards (placed in a lane already cleared, or onto a dead lane).
- **Revival Bid (stretch):** a Legion that collects enough Haunt Points can buy one runner revival with 1 heart. The revived team lives again, which keeps the loop going.

### 3.7 Contrarian payout (the stakes layer)

For each beat, a player's vote is "correct" if it matches the safe action. Payout scales with **inverse popularity**:

```
share = votes_for_correct_action / total_votes_in_team
payout = base × clamp(1 / share, 1, 4)
```

Players can also spend **Nerve chips** (earned each beat, max 3 held) to double-down on a vote. Correct double-downs pay 2×, wrong ones lose chips only (never score). So bold voting is rewarded and following the crowd stops being optimal.

### 3.8 Losers get paid

There is no elimination to nothing. Everyone is always doing something that scores.

| Situation | What you do | How you score |
|---|---|---|
| Alive runner crew | Vote moves | Contrarian payouts, survival bonus |
| Defector | Sabotage in secret | Influence + hearts lost, minus if ejected |
| Dead team (Ghost) | Haunt other lanes | Damage and combo points, ×1.5 comeback multiplier |
| Ejected player (Free Ghost) | Haunt everyone | Damage points, ×2 first-90-seconds bonus |

## 4. Match structure

| Time | Act | What happens |
|---|---|---|
| −2:00 | **Lobby** | QR + join code on projector, nickname entry, live roster, team auto-balance, bots fill missing seats if host wants. |
| 0:00–2:30 | **Act I: Oblivious** | Road is easy, windows teach themselves. Defectors are active but nobody knows the concept. Hearts bleed "for no reason". |
| 2:30 | **The Drop** | Projector flash: "SABOTAGE DETECTED". Audits unlock. |
| 2:30–6:30 | **Act II: The Hunt** | Audits every 75 s, fog windows rotate, first teams die, Ghost Legions spawn. |
| 6:30–8:00 | **Act III: Sudden Death** | Speed ramps, windows shrink, remaining runners fight, ghosts at maximum spook. |
| 8:00–9:30 | **Epilogue** | Reveal all Defectors with their stats, awards, final leaderboard, share-card screenshot moment. |

## 5. Awards (for the screenshot moment)

- **Most Trusted** (most correct shouts followed)
- **Biggest Betrayer** (most hearts lost by a defector never caught)
- **Ghost of the Night** (most haunt points)
- **Contrarian Genius** (best low-share correct votes)
- **Cursed Eyes** (most Glitch-misled votes)

## 6. Functional requirements

**Join and identity**
- FR-1: Scan QR or enter a 4-letter code; no app install, no account.
- FR-2: Nickname entry with profanity filter and uniqueness within room.
- FR-3: Reconnect with a stored token restores role, team, score, and state in under 3 seconds.
- FR-4: Late join allowed until Act II; late joiners are Crew (never Defector).

**Gameplay**
- FR-5: Server is the single source of truth for road generation, roles, windows, and scoring.
- FR-6: Per-beat voting with plurality resolution and seeded tie-breaks.
- FR-7: Fog windows and Glitch feeds delivered as per-player payloads (a phone never receives data it should not see).
- FR-8: Audits, ejections, Free Ghosts.
- FR-9: Ghost Legion Haunt panel with energy, cooldowns, telegraphs and combos.
- FR-10: Scoring engine implementing Sections 3.7 and 3.8 with an event log for the reveal.

**Host and operations**
- FR-11: Host panel: start, pause, skip act, force audit, kill ghost, kick player, add bots, emergency end.
- FR-12: Deterministic replays from seed plus event log (for debugging and for the highlights reel).
- FR-13: Bots that vote, haunt and shout believably (used for load tests and to fill empty seats).

**Display**
- FR-14: Projector view readable from 20 m: lane view, team hearts, vote bars per team, audit overlay, haunt telegraphs, live leaderboard ticker.
- FR-15: Phone UI one-handed, thumb-reachable, vibration cues, wake lock, works in portrait only.

## 7. Non-functional requirements

| Area | Target |
|---|---|
| Concurrency | 100 phones in one room; 60 as the design point |
| Latency | p95 vote-to-effect under 250 ms on LAN, under 500 ms on mobile data |
| Server tick | 20 Hz simulation, 1 vote per beat per player, per-player payload under 1 KB |
| Projector | 60 fps on a mid-range laptop at 1080p |
| Phones | Low-end Android (2 GB RAM), Chrome and Safari, 360 px width minimum |
| Resilience | Reconnect without loss, server restart recovers from snapshot, host fallback on a phone hotspot |
| Security | Server-authoritative; no role, window, or hidden road data ever sent to the wrong client; rate-limited messages; signed session tokens |
| Accessibility | Colour-blind-safe team palette (shape plus colour), haptic and audio cues, large tap targets |
| Cost | Zero paid services required; free-tier cloud optional as a backup |

## 8. Out of scope

Accounts, persistence between events, payments, native apps, in-game chat text (we want the room to shout out loud), more than one simultaneous room.

## 9. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Venue Wi-Fi collapses with 60 phones | Laptop hotspot plus local server, QR points to LAN IP; cloud relay as secondary |
| Too confusing to explain in 20 seconds | Act I is a normal-feeling game; rules reveal progressively; "The Drop" is the explanation |
| Dead teams get bored | Ghost Legion powers, ×1.5 multiplier, Free Ghost role, Revival Bid |
| Defectors too weak or too strong | Telemetry plus balance knobs in `config/balance.ts`, tuned with bot sims |
| Phones sleep or tab-switch | Wake Lock, visible reconnect banner, token-based rejoin |
| Cheating via devtools | Server holds all secrets; clients are dumb renderers |
| Offensive nicknames on the projector | Filter plus host kick plus nickname masking toggle |

## 10. Success criteria

1. A full 60-player match completes with zero server crashes and under 2% disconnected players at the end.
2. At least 70% of players cast votes on at least 60% of beats.
3. Disparity: in Act I, the winning action gets under 85% of team votes on at least 40% of beats (i.e. real disagreement).
4. At least 3 Defectors survive to the reveal in a typical match, and at least 1 is caught by an audit.
5. Dead players are as active as living ones (haunts per ghost per minute within 70% of votes per runner per minute).
6. The room laughs at the reveal. (Subjective, but test with real humans.)

## 11. Deliverables

Working Node.js server, phone client, projector client, host panel, bot harness, load-test script, deploy and fallback guide, rehearsal checklist, and a shareable result card.
