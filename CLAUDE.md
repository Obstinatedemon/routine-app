# Routine app
Mobile-first routine tracker. Requirements: docs/brd.md (IDs FR-xx, AI-xx).

## Stack
- UI: LWC open source, modules in src/modules/<namespace>/<name>, built with Rollup
- Mobile: Capacitor, Android first, iOS later
- Data: Firebase Auth + Firestore (asia-south1); web on Firebase Hosting

## Rules
- Components never call Firebase directly; all data goes through data/store
- Calendar dates use dateKey()/monthKey() from data/model, never toISOString()
- Every record has id (UUID), updatedAt (epoch ms) and deleted (soft delete)
- Block.key never changes once created: logs and streaks depend on it
- Every change has a test and a Jira key (RT-123) in its branch and commit
- No secrets in code, commits or prompts

## Commands
- npm run dev: browser on port 3001
- npm run build
- npm test
- npm run android

## Workflow
- For anything beyond a small fix, show a plan and wait for my approval
- One story per branch and pull request; conventional commits: feat(RT-12): ...
- Branches start from dev and pull requests target dev; main only gets dev on a release (/release). Both need the build check