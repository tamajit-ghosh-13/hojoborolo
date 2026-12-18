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
| `audit_vote` | `auditId`, `targetId` (string or `null` to skip) | only during active audit |
| `haunt` | `lane`, `hazard` (`pothole`,`banana`,`fake_coin`,`dhaka`,`jhumka`,`tram`) | ghosts only |
| `ping` | `ts` | heartbeat |

## Server to client (`/play`)
| `t` | Fields | Notes |
|---|---|---|
| `welcome` | `playerId`, `token`, `team`, `displayName`, `roomCode` | role is not included |
| `snapshot` | `phase`, `beat`, `beatEndsAt`, `serverTime`, `paused`, `team`, `hearts`, `maxHearts`, `shield`, `dashCharges`, `alive`, `distrustRemainingMs`, `isFreeGhost`, `playerCount`, `teamVotes`, `myVote`, `myDouble`, `window` (typed by window kind), `chips`, `score`, `role?`, `activeAudit` | `role: 'defector'` only for self if Defector; never sent for Crew/Glitched |
| `beat_result` | `beat`, `action`, `safeAction`, `damage`, `scoreDelta`, `chaos?` | team-level + own score delta |
| `audit_open` | `auditId`, `endsAt`, `serverTime`, `candidates[]` | candidates are living non-ejected teammates (`playerId`, `displayName` only) |
| `audit_result` | `auditId`, `team`, `ejectedId`, `ejectedName`, `wasDefector`, `shieldGranted`, `distrusted` | revealed after the audit resolves |
| `ghost_state` | `energy`, `maxEnergy`, `cooldowns`, `livingLanes`, `hauntPoints`, `legionPoints`, `revivalCost`, `canRevive`, `comboHint?` | ghosts only |
| `haunt_ack` | `ok`, `lane`, `hazard`, `energy`, `reason?` | confirms or rejects a haunt |
| `combo` | `lane`, `contributors`, `bonusPoints` | emitted on 5+ ghost Tram Rush merge |
| `revival` | `team`, `hearts` | emitted when Legion pools `REVIVAL_COST` |
| `notice` | `kind` (`info`,`warn`,`chaos`), `text` | toasts |
| `end` | `score`, `role`, `wasGlitched`, `rank`, `totalPlayers`, `winningTeam`, `awards[]`, `leaderboard[]` | full reveal for self |
| `pong` | `ts`, `serverTime` | heartbeat reply |
| `error` | `code`, `msg` | |

## Server to projector (`/projector`)
`frame` (15 Hz): `t`, `serverTime`, `phase`, `beat`, `beatProgress`, `elapsedMs`, `paused`, `roomCode`, `joinUrl`, `playerCount`, `teamCounts`, `ghostCounts`, `mute`, `reduceMotion`, `runners[]` (`team`, `laneIndex`, `hearts`, `maxHearts`, `shield`, `dashCharges`, `alive`, `distrusted`, `state`, `distance`, `lastAction`), `obstacles[]` (`id`, `team`, `beat`, `kind`, `progress`), `hauntHazards[]` (`id`, `lane`, `hazard`, `telegraphRemainingMs`, `isCombo`), `votes` per team as percentages, `ticker[]`, `auditPanel`, `overlay?`. Public information only.

Other: `hazard_spawned`, `combo`, `revival`, `reveal` (`winningTeam`, `defectors[]`, `awards[]`, `leaderboard[]`).

## Host (`/host`)
Inbound `host_cmd`: `cmd` (`start`, `pause`, `resume`, `end`, `add_bots`, `kick`, `mute`, `reduce_motion`, plus `skip_act`/`force_audit` in Act II), optional `count`, optional `playerId`. Replies with `host_state` (admin view).

## Timing
- Heartbeat 5 s, disconnect mark 12 s.
- Beat 1200 ms. Audit 15 s. Window rotation 45 s.
