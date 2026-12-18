# GEMINI.md — Lane Wars: Afterlife

Antigravity-specific instructions. `AGENTS.md` holds the shared project context; read it first. This file only adds agent-behavior guidance.

## How to behave in Antigravity
- Use **Planning mode** for anything touching more than two files, the protocol, or scoring. Use **Fast mode** for single-file fixes, copy changes and CSS.
- Produce an **implementation plan artifact** before multi-file work, and a short **walkthrough** after it: what changed, what you ran, what you did not verify.
- Run the server and a bot swarm in the terminal to verify behavior. For UI work, open the phone and projector in the built-in browser at 390x844 and 1920x1080 and check them visually before saying done.
- Do not mark a task finished if `pnpm test` or `pnpm sim` fails. Report the failure instead.
- Keep terminal commands non-destructive. Never run `rm -rf` outside `dist/` or `node_modules/`, and never force-push.

## Where things live
- Hard constraints: `.agent/rules/`
- Domain knowledge: `.agent/skills/` (load the one matching your task)
- Repeatable procedures: `.agent/workflows/` (invoke by name, for example `/build-vertical-slice`)

## Preferred task order for a fresh repo
1. `/build-vertical-slice`
2. `/add-act-and-audit`
3. `/add-ghost-legion`
4. `/load-test`
5. `/rehearsal`

## Communication
- Be brief. Lead with the result, then the evidence (test output, screenshot).
- If a rule in `.agent/rules` blocks the obvious solution, say so and propose an alternative. Do not bypass the rule.
