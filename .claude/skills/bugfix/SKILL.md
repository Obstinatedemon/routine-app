---
name: bugfix
description: Fix a bug test-first - reproduce it with a failing test, then make the smallest fix. Use when the user types /bugfix RT-40 or asks to fix a bug.
argument-hint: "[jira-key or bug description]"
disable-model-invocation: true
---
Fix this bug: $ARGUMENTS

1. If it's a Jira key, read the issue through the Atlassian MCP server: steps
   to reproduce, expected and actual result, device and app version.
   Otherwise use the description.
2. Branch from an updated main: `fix/<KEY>-<slug>` (as in /story-start step 4).
   If there is no Jira issue yet, ask me whether to create one first.
3. Find the root cause. Explain it in two or three sentences before changing
   anything.
4. Write a test that reproduces the bug and run it. It must fail, for the
   reason found in step 3. Show me the failure.
5. Make the smallest change that makes the test pass. No unrelated refactoring.
6. Run /verify.
7. Summarise the cause, the fix and the test added, then stop: I'll run /ship.
