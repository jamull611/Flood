---
description: Write HANDOFF.md, update CLAUDE.md, and commit so a fresh session can pick up cleanly
---

Wrap up this session so a brand-new session can continue with nothing lost.

1. **Rewrite `HANDOFF.md`** in the repo root. Replace the whole file; don't append. Keep it under ~80 lines and use exactly these sections:
   - `## Last updated`: today's date and a one-line summary of the session
   - `## Done this session`: what's finished and working
   - `## In progress`: anything half-done, with the exact files and functions involved
   - `## Known issues`: bugs, error messages, and fixes already tried that did NOT work
   - `## Decisions`: choices made this session and the reason for each
   - `## Next step`: the single most important thing to do next, specific enough to start on right away

2. **Update `CLAUDE.md`** only with durable facts learned this session (new commands, env vars by name, schema or table changes, deploy steps, project rules). Don't put session progress there; that belongs in HANDOFF.md. If nothing durable changed, leave it alone.

3. **Commit.** If this is a git repo, run `git status`. If the working code is in a stable state, commit HANDOFF.md, CLAUDE.md and finished work with the message `handoff: <short summary>`. If code is mid-change or broken, commit only HANDOFF.md and CLAUDE.md and tell me. Never commit `.env` files, keys or secrets.

4. **Reply** with a 3-line summary, then tell me: "Ready. Type /clear to start fresh; HANDOFF.md will load automatically."
