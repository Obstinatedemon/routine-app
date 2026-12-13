---
name: verify
description: Run lint, tests and the production build, and check for secrets. Use before every commit and whenever asked to check the project.
---
Check the project is healthy.

1. Run these in order and stop at the first failure:
   - `npm run lint --if-present`
   - `npm test --if-present`
   - `npm run build`
2. Check the staged and changed files contain no secrets: API keys or tokens,
   service account JSON, keystores (*.keystore, *.jks), .env files.
3. If everything passes, reply with one line per check: pass.
4. If something fails, show the failing command and the key lines of its
   output, explain the cause, and fix it if the fix belongs to the current
   story. Then run the checks again from step 1.
5. Never skip, weaken or delete a test to make it pass, and never commit while
   a check fails. If a fix is outside the story, stop and ask me.
