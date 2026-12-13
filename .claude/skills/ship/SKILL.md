---
name: ship
description: Commit the finished work, open a pull request linked to its Jira issue, and move the issue to In Review. Use when the user types /ship.
disable-model-invocation: true
---
Ship the work on the current branch.

1. Read the branch name. The Jira key is the part like RT-12. If the branch is
   main or dev, or has no key, stop and tell me.
2. Run /verify. Stop if anything fails.
3. Review `git diff origin/dev...HEAD` and any uncommitted changes. List anything
   that isn't part of this story and ask before including it.
4. Commit what's left with a conventional message:
   `<type>(<KEY>): <what changed, imperative, under 72 characters>`
5. `git push`
6. Open the pull request with `gh pr create --base dev`. Title:
   `<type>(<KEY>): <summary>`. Body:
   - Jira: <KEY>
   - What changed (bullets)
   - How it was tested
   - Acceptance criteria, each ticked or explained
   - Screenshots needed: yes or no
7. Move the Jira issue to In Review and comment on it with the PR link.
8. Reply with the PR URL. Never merge: I review and merge.
