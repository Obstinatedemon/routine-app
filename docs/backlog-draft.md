# Routine app: backlog draft

Draft from [brd.md](brd.md), Dec 13, 2026. Created in Jira on Dec 13, 2026 as RT-1 to RT-48 (epics RT-1 to RT-7, one per phase in order). Jira is now the source of truth; this file is a snapshot.

- One epic per release phase (E1–E7) and one story per FR-xx and AI-xx requirement.
- FR-19 is split into two stories, one for Google (E2) and one for Apple (E6), because the two halves ship in different phases.
- Acceptance criteria come from the BRD. Lines marked *(added)* come from the BRD's non-functional requirements or from CLAUDE.md rules.
- Every story also has the definition of done from CLAUDE.md, so it isn't repeated below: tests for the change, a Jira key in the branch and commit, data access only through data/store, dates through dateKey()/monthKey(), and records with id, updatedAt and deleted.

## Summary

| Epic | Phase | Stories | Count |
| --- | --- | --- | --- |
| E1 | Personal MVP | FR-01–03, FR-05–18 | 17 |
| E2 | Accounts, sync and web app | FR-19 (Google), FR-20–26 | 8 |
| E3 | Calendars | FR-27–31 | 5 |
| E4 | AI assistant | AI-01–09 | 9 |
| E5 | Public Android release | FR-04 | 1 |
| E6 | iOS release | FR-19 (Apple) | 1 |
| E7 | Own backend (optional) | none | 0 |
| | | **Total** | **41** |

---

## E1: Personal MVP

**Goal:** an Android app for the owner, with data kept on the device, that replaces the static timetable.
**Done when:** the owner uses it every day, reminders fire within 1 minute, and the app is usable within 2 seconds of launch.

### FR-01: Create, edit, reorder and delete time blocks
*Must.* As the owner, I want to manage my time blocks (title, start, end, days, category, optional flag, detail) so that my timetable matches my real day.
- A saved change shows in Today within 1 second.
- Overlapping blocks are flagged before saving.
- *(added)* Block.key is set once at creation and never changes, even after edits or reordering.
- *(added)* Delete is a soft delete (deleted = true).

### FR-02: Versioned timetable with an effective-from date
*Must.* As the owner, I want timetable edits to take effect from a date I choose so that my past days and streaks stay accurate.
- Moving gym time from next Monday leaves past days and streaks unchanged.

### FR-03: Weekday, Saturday and Sunday blocks plus per-weekday details
*Must.* As the owner, I want separate weekend blocks and per-weekday details (gym split, 5–6 PM slot, night active, hair wash, food note) so that each day shows what's specific to it.
- Each weekday shows its own details in Today.

### FR-05: Today shows the current and next block
*Must.* As the owner, I want to see the current block with time left and progress, the next block with a live countdown, and today's details, so that I know what to do now.
- The countdown updates every second and stays correct after midnight.
- *(added)* Today is usable within 2 seconds of launch on a mid-range Android phone.

### FR-06: Today lists every block with its status
*Must.* As the owner, I want to see all of today's blocks and their status so that I can see the whole day at once.
- Done, skipped and pending blocks are visually distinct.
- *(added)* The status isn't shown by color alone (WCAG AA contrast, screen-reader labels).

### FR-07: One-tap done or skipped, with undo
*Must.* As the owner, I want to mark a block done or skipped with one tap so that tracking takes no effort.
- One tap records the status, and a second tap changes or clears it.
- *(added)* The screen updates immediately and the save happens in the background.
- *(added)* Tap targets are at least 44 px.

### FR-08: Optional blocks never break a streak
*Must.* As the owner, I want optional blocks such as temple time to be skippable without penalty.
- Skipping an optional block leaves the streak intact.

### FR-09: Streaks per block and per day
*Should.* As the owner, I want streaks per block and per day, with a day counting as complete when a set share of required blocks is done (80% by default).
- The threshold is adjustable.
- Streaks recalculate immediately.
- *(open question)* The BRD hasn't confirmed whether the default stays at 80%.

### FR-10: History view with a 5-week heatmap
*Should.* As the owner, I want a 5-week heatmap so that I can see my consistency at a glance.
- Tapping a day opens that day's blocks.

### FR-11: Daily, monthly and long-term goals
*Must.* As the owner, I want goals with a target, a unit and progress so that my blocks connect to outcomes.
- The progress bar reflects the current value against the target.

### FR-12: Manual goal progress
*Must.* As the owner, I want +/− counters and checkboxes so that I can update progress by hand.
- Each change saves and survives a restart.

### FR-13: Automatic goal progress from blocks
*Should.* As the owner, I want goals to update from completed blocks, for example learning hours from learning blocks.
- Marking a 2-hour learning block done adds 2 hours.
- *(added)* Undoing the block removes the progress it added.
- Depends on FR-07 and FR-11.

### FR-14: Tasks and notes at four levels
*Must.* As the owner, I want tasks and notes at the block, day, month and global levels so that each one sits where it belongs.
- Each item appears only at its own level.

### FR-15: Move unfinished day tasks to the next day
*Could.* As the owner, I want to carry over open tasks so that nothing is lost.
- One action moves all open tasks.

### FR-16: Search across notes
*Could.* As the owner, I want to search my notes.
- Results appear as I type.

### FR-17: Block reminders, also when the app is closed
*Must.* As the owner, I want a reminder 5 minutes before each block and another at its start, even when the app is closed.
- Fires within 1 minute on the owner's phone.
- Reschedules after a timetable edit.
- *(added)* Reschedules on every app open.
- *Risk:* Android battery saving may delay closely spaced alerts. If it does, fall back to one alert per block.

### FR-18: Per-block reminder toggle and quiet hours
*Should.* As the owner, I want to turn reminders off for some blocks and set quiet hours.
- No reminders fire for switched-off blocks or during quiet hours.
- Depends on FR-17.

---

## E2: Accounts, sync and web app

**Goal:** Google sign-in, Firestore sync with offline support, and the web app on the laptop with Windows notifications.
**Done when:** the same data shows on the phone and the laptop, and Firestore rules allow access only to the signed-in user's own data.

### FR-19 (Google): Sign in with Google
*Must.* As a user, I want to sign in with Google so that my data follows me across devices.
- Signing in on a second device shows the same data.
- *(added)* Data created on the device in phase 1 moves into the account on first sign-in.

### FR-20: Sync across devices and full offline use
*Must.* As a user, I want my data to sync and to work offline.
- Changes made offline sync on reconnect, and the newer change wins.
- *(added)* Firestore goes behind data/store, so components don't change.
- *(added)* Firestore rules are tested: a user can't read or write another user's path.

### FR-21: Export and import all data as JSON
*Should.* As a user, I want to export my data and import it back.
- An export re-imported into a new account restores everything.

### FR-22: Delete the account and all data
*Must; release blocker for E5.* As a user, I want to delete my account in the app or through a web link.
- Data is gone from all devices and from the backend after deletion.
- *Dependency:* the deletion web page needs the owner's domain, which is still an open question.

### FR-23: Web app with the same features and data
*Must.* As a user, I want to use Routine in a desktop browser.
- A change on the phone appears on the laptop within seconds while both are online.

### FR-24: Install the web app on Windows
*Should.* As a user, I want to install the web app from Chrome or Edge so that it opens in its own window with a taskbar icon.
- Installs from the browser's install prompt and opens in its own window.

### FR-25: Windows notifications for block reminders
*Should.* As a user, I want block reminders on the laptop, but only after I allow them.
- A reminder appears within 1 minute.
- Nothing shows if permission is denied.
- *Dependency:* needs a server that sends through Firebase Cloud Messaging, and the Spark plan has no Cloud Functions. Where that server runs is still an open question.

### FR-26: Choose which devices remind
*Should.* As a user, I want to choose phone, laptop or both for reminders.
- Turning off laptop reminders stops them on the next sync.
- Depends on FR-17 and FR-25.

---

## E3: Calendars

**Goal:** read-only meetings from several Google and Microsoft accounts appear in Today.
**Done when:** meetings show in the day's plan, never change the timetable or streaks, and each account can be disconnected.

### FR-27: Connect several Google accounts and choose calendars
*Should.* As a user, I want to connect more than one Google account and pick which calendars to include.
- Meetings from each chosen calendar appear in Today.

### FR-28: Connect several Microsoft accounts
*Should.* As a user, I want to connect work, school or personal Microsoft accounts to include Outlook and Teams meetings.
- Teams meetings show with a Join link.
- *Risk:* some work accounts need admin approval.

### FR-29: Automatic meeting sync into Today
*Should.* As a user, I want meetings to appear in Today as meeting blocks, with clashes against routine blocks flagged.
- A meeting added in Outlook appears in Routine within 15 minutes.
- Meetings never affect streaks.
- *Dependency:* automatic sync needs a server that holds each account's tokens. Until that server exists, meetings refresh when the app opens.

### FR-30: Read-only access and disconnect per account
*Must.* As a user, I want calendar access to be read-only and to be able to disconnect any account.
- Disconnecting removes that account's meetings from every device.
- *(added)* Only read-only scopes are requested. Tokens are encrypted on the server and never kept in the browser.

### FR-31: Show meetings as Busy, without titles
*Could.* As a user, I want an option to hide meeting titles.
- With the option on, titles are never stored.
- Depends on FR-29.

---

## E4: AI assistant

**Goal:** an optional in-app Gemini assistant (through Firebase AI Logic) that reads only the data the user allows, suggests changes, and applies them only with approval.
**Done when:** AI is off by default and consent comes first, every change is logged and can be undone, and the safety tests pass.
**Order:** read and suggest first, then changes with approval. The BRD plans the MCP server for after this but doesn't give it an ID, so no story is drafted for it.

### AI-01: Consent screen before any data is sent
*Release blocker for E5 and E6.* As a user, I want a separate consent screen that names Google Gemini and each data category.
- No AI request is made before consent is recorded.
- *(added)* Notes and calendar meetings are off by default.

### AI-02: Change or revoke AI permissions at any time
As a user, I want to change the permission level (Off, Read, Suggest, Act) or revoke access at any time.
- After revoking, the next AI request is blocked and cached AI context is deleted.

### AI-03: Approve, edit or reject every proposal
As a user, I want each proposal to show before and after, with Approve, Edit and Reject.
- Nothing in a proposal is saved until Approve.
- *(added)* An approved timetable proposal is saved as a new version from a date the user picks (FR-02).

### AI-04: AI activity log
As a user, I want a log of every AI read and change, with the date and time.
- The AI can't edit or delete log entries.

### AI-05: Undo any applied AI change
As a user, I want to undo any change the AI made.
- Undo restores the previous timetable version or removes the added item.
- Depends on FR-02 and AI-04.

### AI-06: Report an AI response in the app
*Needed for Google Play's AI-generated content policy.* As a user, I want to report an AI response without leaving the app.
- The report reaches the developer with the response and a reason.

### AI-07: Rate limits and App Check on AI calls
As the owner, I want AI calls protected so that costs stay under control.
- Requests over the limit get a clear message, not an error.

### AI-08: Only allowed categories reach the prompt
As a user, I want only the categories I allowed to be sent, and no email, name or device identifiers.
- Automated tests inspect the prompt payload.

### AI-09: Routine and habits feedback only
As a user, I want the assistant to stay within routine and habits.
- Safety test prompts for medical, diet-prescription or injury advice return a suggestion to consult a professional.

---

## E5: Public Android release

**Goal:** the app is on Google Play, first in closed testing and then in production.
**Done when:** the app passes Play closed testing (at least 12 testers for 14 days in a row) and is live in production.
**Release blockers from other epics:** FR-22 and AI-01, and AI-06 for the Play AI policy. If E3 ships publicly, Google sensitive-scope verification is also needed.

### FR-04: Start from a template or a blank timetable
*Should.* As a new user, I want to start from a template or a blank timetable.
- Onboarding creates a first timetable in under 3 minutes.
- Placed here because the BRD says public users arrive in this phase.

The BRD also names release work that has no requirement ID: tester recruitment, a privacy policy and a deletion page on the owner's domain, Google Calendar sensitive-scope verification with a demo video, and the store listing and data safety form. These could be tasks under this epic.

---

## E6: iOS release

**Goal:** the app is on the App Store.
**Done when:** the app passes App Review, including guidelines 4.8 and 5.1.2(i).
**Constraint:** iOS builds need a Mac or a paid cloud build service.

### FR-19 (Apple): Sign in with Apple on iOS
*Must; release blocker.* As an iOS user, I want to sign in with Apple.
- Signing in on a second device shows the same data.
- Meets App Store guideline 4.8.

---

## E7: Own backend (optional)

**Goal:** move to FastAPI and Postgres behind the same store interface, with no change users can see.
**Stories:** none, because the BRD has no requirements for this phase. Draft them when the phase is confirmed.
