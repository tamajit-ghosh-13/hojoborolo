# Rule 00 — Project context (always on)

You are building **Lane Wars: Afterlife**, a party game that must work live in front of a room of ~60 students on their own phones, on a network we do not control.

Priorities, in order:
1. **It must not break on stage.** Reliability beats features.
2. **It must be funny and legible from the back of the hall.**
3. **Hidden information must stay hidden.**
4. **Everyone, including the dead, always has something to do.**
5. Code elegance comes last. Readable and working is enough.

Scope guard: no accounts, no database, no persistence between events, no text chat, no multiple rooms. One room, in memory, with an optional JSON snapshot for crash recovery.

Tone of copy (button labels, toasts, roast lines): short, Kolkata-flavored, self-aware, never cruel about real people. Nicknames are shown on a projector, so filter them.
