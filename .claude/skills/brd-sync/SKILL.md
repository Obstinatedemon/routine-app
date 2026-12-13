---
name: brd-sync
description: Update the BRD and the affected Jira issues when a requirement changes. Use when the user types /brd-sync or describes a change to the requirements.
argument-hint: "[the change, in plain words]"
disable-model-invocation: true
---
Apply this requirement change: $ARGUMENTS

1. Find everything it affects:
   - in docs/brd.md: requirements (FR-xx, AI-xx), scope, release phases,
     non-functional requirements, risks
   - in Jira project RT: issues that mention those IDs
   - merged code that would no longer match
2. Show me a change plan before editing anything:
   - each requirement's current text and the proposed text
   - new requirements take the next free ID; never reuse or renumber an ID
   - Jira issues to update, create or close, with new acceptance criteria
3. Stop and wait for my approval.
4. Apply it: edit docs/brd.md; update or create the Jira issues and comment on
   each with what changed and why.
5. Commit the BRD change on `chore/<KEY>-brd-<slug>` (create a Jira task for
   it if there is none) and open a pull request as /ship does.
