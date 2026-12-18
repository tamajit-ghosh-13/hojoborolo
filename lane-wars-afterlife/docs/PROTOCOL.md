# Protocol

All messages are JSON over WebSocket. Every message has `t` (type). Schemas live in `packages/shared/src/protocol.ts` and are validated with zod on both ends. If you add a message, add it here first.

## Endpoints
- `/play` - players
- `/projector` - public spectator view
- `/host?key=...` - admin

## Client to server (`/play`)
| `t` | Fields | Notes |
|---|---|---|
| `join` | `code`, `nick`, `token?`, `isBot?` | token present means reconnect |
| `vote` | `beat`, `action` (`jump`,`slide`,`hold`,`dash`,`collect`), `double?` | one per beat, last wins |
| `accuse` | `audit`, `target` or `skip` | only during audit (Act II) |
| `haunt` | `lane`, `hazard` | ghosts only (Ghost Legion) |
| `ping` | `ts` | heartbeat |

## Server to client (`/play`)
| `t` | Fields | Notes |
|---|---|---|
| `welcome` | `playerId`, `token`, `team`, `displayName`, `roomCode` | role is not included |
| `snapshot` | `phase`, `beat`, `beatEndsAt`, `serverTime`, `paused`, `team`, `hearts`, `maxHearts`, `dashCharges`, `alive`, `playerCount`, `teamVotes`, `myVote`, `myDouble`, `window` (typed by window kind), `chips`, `score`, `role?` | `role: 'defector'` only for self if Defector; never sent for Crew/Glitched |
| `beat_result` | `beat`, `action`, `safeAction`, `damage`, `scoreDelta`, `chaos?` | team-level + own score delta |
| `audit_open` | `audit`, `candidates[]`, `endsAt` | candidates are teammates, names only (Act II) |
| `audit_result` | `ejected?`, `wasDefector?` | revealed after the audit (Act II) |
| `ghost_state` | `energy`, `cooldowns`, `lanes[]`, `comboHint?` | ghosts only (Ghost Legion) |
| `notice` | `kind` (`info`,`warn`,`chaos`), `text` | toasts |
| `end` | `score`, `role`, `wasGlitched`, `rank`, `totalPlayers`, `winningTeam`, `awards[]`, `leaderboard[]` | full reveal for self |
| `pong` | `ts`, `serverTime` | heartbeat reply |
| `error` | `code`, `msg` | |

## Server to projector (`/projector`)
`frame` (15 Hz): `t`, `serverTime`, `phase`, `beat`, `beatProgress`, `elapsedMs`, `paused`, `roomCode`, `joinUrl`, `playerCount`, `teamCounts`, `mute`, `reduceMotion`, `runners[]` (`team`, `laneIndex`, `hearts`, `maxHearts`, `dashCharges`, `alive`, `state`, `distance`, `lastAction`), `obstacles[]` (`id`, `team`, `beat`, `kind`, `progress`), `votes` per team as percentages, `ticker[]`, `overlay?`. Public information only.

Other: `audit_panel`, `death`, `combo`, `reveal` (`winningTeam`, `defectors[]`, `awards[]`, `leaderboard[]`), `awards`.

## Host (`/host`)
Inbound `host_cmd`: `cmd` (`start`, `pause`, `resume`, `end`, `add_bots`, `kick`, `mute`, `reduce_motion`, plus `skip_act`/`force_audit` in Act II), optional `count`, optional `playerId`. Replies with `host_state` (admin view).

## Timing
- Heartbeat 5 s, disconnect mark 12 s.
- Beat 1200 ms. Audit 15 s. Window rotation 45 s.
