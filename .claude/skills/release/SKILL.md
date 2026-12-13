---
name: release
description: Prepare a release - version bump, changelog, pull request, tag, and the Android build. Use when the user types /release.
argument-hint: "[patch | minor | major | x.y.z]"
disable-model-invocation: true
---
Prepare release $ARGUMENTS (default: patch).

1. `git switch dev`, `git pull`, `git status`. Stop if the tree isn't clean.
   A release takes everything merged into dev to main.
2. Run /verify.
3. Work out the new version from package.json and the argument. Show me
   old -> new and wait for my confirmation.
4. Create the branch `chore/release-<version>` from dev.
5. Changelog: list commits since the last tag (`git log <last-tag>..HEAD --oneline`;
   all commits if there is no tag yet). Group them into Features, Fixes and
   Other, keep the Jira keys, and add them to the top of CHANGELOG.md under
   `## <version> - <today's date>`.
6. Set the version:
   - `npm version <version> --no-git-tag-version`
   - android/app/build.gradle: versionName "<version>", versionCode + 1
7. Commit `chore(release): <version>` and open the pull request into dev as
   /ship does. Stop and wait until I tell you it's merged.
8. Open the release pull request from dev into main:
   `gh pr create --base main --head dev --title "release: <version>"`, with the
   new CHANGELOG section as the body. Stop and wait until I tell you it's merged.
   Merge it with a merge commit, not a squash, so dev and main keep the same history.
9. After the merge: `git switch main`, `git pull`, `git tag v<version>`,
   `git push origin v<version>`.
10. `npm run build`, then `npx cap sync android`. Tell me to build the signed
   bundle in Android Studio (Build > Generate Signed App Bundle).
   Never create, read or print signing keys or passwords.
