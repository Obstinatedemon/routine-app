---
name: story-start
description: Start work on a Jira story - read it, branch from main, plan, and wait for approval. Use when the user types /story-start RT-12 or asks to start a story.
argument-hint: "[jira-key, e.g. RT-12]"
arguments: [key]
disable-model-invocation: true
---
Start work on Jira story $key.

1. Read issue $key through the Atlassian MCP server: summary, description,
   acceptance criteria, linked issues. If it can't be read, stop and tell me.
2. Find the BRD ID in the issue (FR-xx or AI-xx) and read that requirement in
   docs/brd.md. Point out any difference between the story and the BRD.
3. Run `git status`. If the working tree is not clean, stop and ask me what to
   do with the changes.
4. Update main and create the branch:
   - `git switch main` then `git pull`
   - type: `feat` for stories, `fix` for bugs, `chore` for tooling or docs
   - name: `<type>/$key-<3 to 5 word kebab-case slug of the summary>`
   - `git switch -c <branch>` then `git push -u origin <branch>`
5. Propose a plan:
   - the acceptance criteria as a checklist
   - files to create or change, following CLAUDE.md (UI never calls Firebase
     directly; data goes through data/store)
   - tests to add, one per acceptance criterion where possible
   - risks and open questions
6. Stop and wait for my approval before writing any code.
7. Once I approve, move $key to In Progress in Jira, then build the plan.
