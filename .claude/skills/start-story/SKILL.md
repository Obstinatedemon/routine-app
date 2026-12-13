---
name: start-story
description: Start work on a Jira story in the RT project. Reads the issue, drafts a plan for approval, then makes the branch and moves the issue to In Progress.
argument-hint: RT-123
disable-model-invocation: true
---

Start story $ARGUMENTS. If no key is given, ask which story.

1. Read the issue from Jira through the Atlassian connector (project RT; find the site with getAccessibleAtlassianResources): summary, description, acceptance criteria, parent epic, labels. Stop if it isn't a Story or Bug, or if it is already Done.
2. Check `git status`. If there are uncommitted changes to tracked files, list them and ask before going on.
3. Read the code the story touches, and the matching FR/AI requirement in docs/brd.md.
4. Draft a plan: files to change, tests to add, decisions with a recommendation, and anything left out of scope. Follow the rules in CLAUDE.md.
5. Stop and ask for approval. Do nothing else until it is given.
6. After approval:
   - Create the branch from an up-to-date dev (`git fetch`, then branch from `origin/dev`): `feat/<KEY>-<short-slug>`, or `fix/<KEY>-<short-slug>` for bugs.
   - Move the issue to In Progress in Jira.
   - Begin with the first step of the plan.
