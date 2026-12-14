# Routine app — business requirements

Dec 13, 2026 · @Kshitij · updated Dec 13, 2026 from the UI design

Routine is a mobile-first app, with a matching web app for laptops, that turns a personal timetable into a live plan for the day, pulls in meetings from the user's Google and Microsoft calendars, records which blocks were done or skipped, and tracks goals, tasks and notes. An optional AI assistant (Gemini by default, or Claude or ChatGPT) can review that data, including photos and documents the user uploads, and suggest changes, and applies them only with the user's approval. On Android, an optional focus mode holds notifications and blocks distracting apps during chosen blocks.

## UI design

The screens are designed on the [Routine design canvas](https://claude.ai/artifact/Fqb786knMiXxwU8cJzP2Y5) (App screens page). Each Jira story links to its screens. The accent colour is `#c2410c`. The table maps each screen to its requirements.

| Screen | Requirements |
| --- | --- |
| ClockToday | FR-05, FR-06, FR-07, FR-14, AI-15 |
| NavDrawer, Notifications | FR-38 |
| BlockRepeat | FR-01, FR-32, FR-33, FR-34, FR-35, FR-40, FR-41 |
| BlockChecklist | FR-32 |
| DaySwap | FR-36 |
| TaskLists, TaskEditor | FR-14, FR-37 |
| Settings, ClockZones | FR-39 |
| CalendarAccounts, Meetings | FR-27, FR-28, FR-29, FR-40 |
| FocusMode, FocusSettings, AppUsage | FR-41 to FR-45 |
| AIAccounts | AI-01, AI-02, AI-10 |
| Assistant, VoiceAssistant | AI-03, AI-11 |
| UploadAnalyze, Insights | AI-12, AI-13 |
| GymUpload | AI-14 |
| ScheduleMeeting | Parked (out of scope) |

## Purpose and objectives

Routine replaces a static timetable document with an app that shows what to do now, records what actually happened, and helps the user improve the routine over time.

1. **Follow the day without planning effort.** The current and next block are visible at a glance.
2. **Track honestly.** Each block is marked done or skipped, with streaks per block and per day.
3. **Connect blocks to goals.** Daily, monthly and long-term goals show progress, some of it filled in automatically from completed blocks.
4. **Improve the routine.** An optional AI assistant reviews patterns and suggests changes, always under the user's control.
5. **Ship a real product.** Launch first for the owner, then publish on Google Play and the App Store.
6. **Learn by building.** Develop it with an AI-assisted workflow (Claude Code, Git, CI and Jira).

The targets below are proposals for the owner to confirm.

| Measure | Proposed target | How it is measured |
| --- | --- | --- |
| Days tracked | 6 of 7 days a week in the first month | Days with at least one block marked |
| Block coverage | 80% of required blocks marked each day | Block logs |
| Reminder accuracy | Within 1 minute of the scheduled time | Manual test log on the owner's phone |
| Store readiness | Passes Play closed testing and App Review | Console status |

## Scope

Version 1 is a personal Android app for the owner; the AI assistant, public release and iOS follow in later phases.

**In scope**

- Editable, versioned timetable with weekday, Saturday and Sunday templates
- Today view: current block, next block with countdown, today's details
- Done and skipped tracking, streaks and history
- Daily, monthly and long-term goals
- Tasks and notes at four levels: block, day, month and global
- Reminders before and at the start of each block
- Google sign-in, cloud sync across devices, offline use
- Web app for laptops with the same data, installable on Windows, with Windows notifications when the user allows them
- Meetings from several Google, Outlook and Microsoft Teams accounts, shown in the day's plan (read-only)
- Block objectives, before and after checklists, remarks, and repeat date ranges
- One-day swaps and skips that leave the weekly timetable unchanged
- Extra clocks for other time zones, and week-start and day-start settings
- Optional AI assistant (Gemini by default; Claude or ChatGPT) with consent, suggestions, approved changes, voice, uploads and insights
- Focus and ultra-focus modes on Android: hold notifications, block chosen apps, screen time and daily limits
- Google Play and App Store release

**Out of scope for now**

- Sharing routines with other people, or teams
- Writing to calendars: Routine never creates, edits or deletes meetings. Scheduling meetings and calls from the app was designed (ScheduleMeeting) and is parked.
- Focus mode and app blocking on iOS, which does not let apps block other apps in the same way
- Home-screen widgets and wearables
- Payments and subscriptions
- Health or fitness data from other apps

**Release phases**

1. **Personal MVP:** Android app for the owner, with data on the device.
2. **Accounts, sync and web app:** Google sign-in, Firestore sync, offline support, and the web app on the laptop with Windows notifications.
3. **Calendars:** connect Google and Microsoft accounts; meetings appear in Today.
4. **AI assistant:** read and suggest first, then changes with approval.
5. **Public Android release:** Play closed test, then production.
6. **iOS release:** App Store, with Sign in with Apple.
7. **Own backend (optional):** FastAPI and Postgres, behind the same store interface; no user-facing change.
8. **Focus and app limits (Android):** focus and ultra-focus modes, held notifications, app blocking and screen time. It comes after the public release because it needs special Android permissions that Google Play reviews closely.

## Users and stakeholders

The owner is both product owner and first user; public users follow from phase 4.

| Role | Who | What they need |
| --- | --- | --- |
| Product owner and first user | Kshitij | Decides scope and priorities; uses the app daily |
| Primary user (public) | People who follow a fixed daily routine, such as learners and working professionals with gym and study blocks | A glanceable day, one-tap tracking, reminders that fire on time |
| Developer | Kshitij, working with Claude Code | Clear requirements with testable acceptance criteria |
| AI providers | Google (Gemini, the default), Anthropic (Claude), OpenAI (ChatGPT) | Receive user data only after consent, for the stated purpose, and only the provider the user picked |
| Store reviewers | Google Play and Apple App Review | Policy compliance before release |

## Functional requirements

Forty-six requirements cover the core app, the web app, calendars and focus mode; the AI assistant has its own requirements in the next section. Priorities use MoSCoW and can be changed in the table.

| ID | Requirement | Priority | Acceptance criteria |
| --- | --- | --- | --- |
| FR-01 | Create, edit, reorder and delete time blocks: title, start, end, days, category, optional flag, detail (BlockRepeat screen, core fields) | Must | A saved change shows in Today within 1 second; overlapping blocks are flagged before saving |
| FR-02 | Timetable edits are versioned with an effective-from date | Must | Moving gym time from next Monday leaves past days and streaks unchanged |
| FR-03 | Separate weekday, Saturday and Sunday blocks, plus per-weekday details (gym split, 5–6 PM slot, night active, hair wash, food note) | Must | Each weekday shows its own details in Today |
| FR-04 | New users start from a template or a blank timetable | Should | Onboarding creates a first timetable in under 3 minutes |
| FR-05 | Today shows a clock with the current block, time left and progress, an "After that" card with the next block and a live countdown, today's details, and whether focus is on (ClockToday) | Must | Countdown updates every second and stays correct after midnight |
| FR-06 | Today lists every block of the day with its status, and can be filtered by category | Must | Done, skipped and pending blocks are visually distinct |
| FR-07 | Mark a block done or skipped with one tap, and undo | Must | One tap records the status; Undo restores the previous status |
| FR-08 | Optional blocks (such as temple time) never break a streak | Must | Skipping an optional block leaves the streak intact |
| FR-09 | Streaks per block and per day; a day counts as complete at a set share of required blocks done (default 80%) | Should | Threshold is adjustable; streaks recalculate immediately |
| FR-10 | History view with a 5-week heatmap | Should | Tapping a day opens that day's blocks |
| FR-11 | Daily, monthly and long-term goals with target, unit and progress; daily and monthly goals start again at 0 each day or month | Must | Progress bar reflects current value against target |
| FR-12 | Manual goal progress with +/− counters (steps of 1), checkboxes for yes/no goals (target 1, no unit) and a typed value | Must | Each change saves and survives restart |
| FR-13 | Automatic goal progress from blocks, such as learning hours from completed learning blocks: a goal linked to a category counts the planned hours, or number, of its blocks marked done in the period, worked out from the marks so an undo takes it back | Should | Marking a 2-hour learning block done adds 2 hours |
| FR-14 | Tasks and notes at five levels: block, day, month, year and global, filterable by category (TaskLists) | Must | Each item appears only at its own level; the category filter hides other categories |
| FR-15 | Move unfinished day tasks to the next day | Could | One action moves all open tasks |
| FR-16 | Search across notes | Could | Results appear as the user types. RT-22 searches task text, remarks and steps, timetable notes and day details, and block remarks from the last year |
| FR-17 | Reminder before each block (5 minutes by default; 10 minutes, 1 hour or only at the start can be chosen per block) and at its start, also when the app is closed | Must | Fires within 1 minute on the owner's phone; reschedules after a timetable edit |
| FR-18 | Per-block reminder on/off and quiet hours | Should | No reminders fire for switched-off blocks or in quiet hours |
| FR-19 | Sign in with Google; Sign in with Apple on iOS | Must | Signing in on a second device shows the same data |
| FR-20 | Sync across devices and full offline use | Must | Changes made offline sync on reconnect; the newer change wins |
| FR-21 | Export all data as JSON and import it back | Should | An export re-imported into a new account restores everything |
| FR-22 | Delete the account and all data, in the app and through a web link | Must | Data is gone from all devices and the backend after deletion |

### Blocks, tasks and settings (from the UI design)

| ID | Requirement | Priority | Acceptance criteria |
| --- | --- | --- | --- |
| FR-32 | Each block has objectives that come back every time it repeats; each objective can have sub-steps (BlockRepeat, BlockChecklist) | Should | Ticking objectives on one day leaves them unticked on the next; "4 of 4 objectives" shows on the block |
| FR-33 | Each block has a "Before you start" list, shown on Today when the block is next, and an "After you finish" list, shown when it is marked done | Should | The before list appears in "After that"; the after list appears after marking done |
| FR-34 | Optionally ask for a remark each time a block is marked done; remarks show on the block and in history | Could | With the option on, marking done opens a remark field; skipping the remark still saves the status |
| FR-35 | A block can repeat on chosen days between a start date and an end date, after a number of times, or forever | Should | Outside the date range the block does not show and does not count against its streak |
| FR-36 | Swipe a block (or tap ⋯) to swap it with another block, or skip it, for one day only (DaySwap). A swap trades the two blocks' times in a per-date dayPlans record; Skip is the same skipped mark as on Today | Should | The weekly timetable and other days stay unchanged; Undo restores the day |
| FR-37 | Tasks have a title, category, start and end or all day, an optional block they belong to, before and after lists, a reminder, an optional linked meeting, attachments and remarks (TaskEditor). Built in RT-55 without the linked meeting, attachments and focus (later phases); Today lists the day's tasks, all-day first | Should | A task with times shows on Today at that time; an all-day task shows at the top |
| FR-38 | A side menu reaches every main screen, and a notification history lists reminders, held notifications, meetings and AI messages by day (NavDrawer, Notifications) | Should | Every reminder that fired appears in the history with its time |
| FR-39 | Settings: profile, reminders, extra clocks in other time zones, the day the week starts, and the time a day starts (Settings, ClockZones) | Could | Extra clocks show the right local time and Yesterday or Tomorrow; a day that starts at 4 AM keeps a 1 AM block on the previous day. RT-57 built extra clocks (up to 4) and the week start; RT-75 built the day start (midnight to 6 AM) |
| FR-46 | Export the whole timetable (blocks, details, objectives, before and after lists, repeat rules and version history) to a file, and import such a file after a preview, as a new version from a chosen date. FR-21 covers all data | Should | Export then import into a new account gives the same timetable; re-importing into the same account keeps block keys, so streaks carry on; an invalid file saves nothing |
| FR-47 | A block can ring as an alarm when it starts instead of notifications: sound and vibration until dismissed or snoozed (5 minutes), full screen over the lock screen where Android allows it | Should | Rings on a locked phone with the app closed; Snooze rings again 5 minutes later; restored after a restart; done or skipped blocks never ring; quiet hours do not silence it |

### Web app and calendars

| ID | Requirement | Priority | Acceptance criteria |
| --- | --- | --- | --- |
| FR-23 | Web app in a desktop browser with the same features and data as the phone app | Must | A change on the phone appears on the laptop within seconds while both are online |
| FR-24 | Install the web app on Windows from Chrome or Edge, with its own window and taskbar icon | Should | Installs from the browser's install prompt and opens in its own window |
| FR-25 | Block reminders on the laptop as Windows notifications, only after the user allows them | Should | A reminder appears within 1 minute; nothing shows if permission is denied |
| FR-26 | Choose which devices remind: phone, laptop or both | Should | Turning off laptop reminders stops them on the next sync |
| FR-27 | Connect several Google accounts and choose which calendars to include | Should | Meetings from each chosen calendar appear in Today |
| FR-28 | Connect several Microsoft accounts (work, school or personal) to include Outlook and Teams meetings | Should | Teams meetings show with a Join link |
| FR-29 | Meetings sync automatically and appear in Today for that date, inside the block that takes them or as their own item; clashes with routine blocks are flagged (Meetings) | Should | A meeting added in Outlook appears in Routine within 15 minutes; meetings never affect streaks |
| FR-30 | Calendar access is read-only, and each account can be disconnected | Must | Disconnecting removes that account's meetings from every device |
| FR-31 | Option to show meetings as Busy, without titles | Could | With the option on, titles are never stored |
| FR-40 | Choose which blocks take meetings; meetings inside such a block become its sub-tasks with a Join button. Each meeting can be placed automatically, under a chosen block, as its own task, or hidden | Should | A meeting inside Work block 1 shows under it; changing one meeting's placement leaves the others unchanged |

Meetings are shown, not copied into the timetable: each one appears in that day's plan and leaves the weekly timetable unchanged. Automatic sync runs on a server that holds each account's access, because phones and browsers cannot sync reliably in the background; until that server exists, meetings refresh whenever the app opens.

### Focus and app limits (Android)

Focus mode runs during the blocks that have it turned on. Each feature needs a special Android permission that the user grants once (FocusSettings); without it, that feature stays off and the rest of the app works.

| ID | Requirement | Priority | Acceptance criteria |
| --- | --- | --- | --- |
| FR-41 | Turn on focus or ultra focus per block or task; focus starts and ends with the block, and the user can end it early (FocusMode) | Could | Focus starts within 1 minute of the block start; ending it early is logged |
| FR-42 | During focus, hold notifications and deliver them when focus ends; optionally turn on Do Not Disturb (needs notification access and Do Not Disturb access) | Could | Held notifications appear in the history (FR-38) at the end time; allowed contacts still ring through |
| FR-43 | Block chosen apps during focus, with an allow-list of contacts and apps that always get through (needs accessibility access) | Could | Opening a blocked app during focus closes it and counts the attempt |
| FR-44 | In ultra focus, calls go to a voice message the user records; urgent messages are flagged (needs call screening) | Could | A feasibility check comes first, because Android lets only the default phone app answer calls; if it fails, ultra focus only silences calls and lists them |
| FR-45 | Screen time for tracked apps by day and week, with a daily limit and time used during focus (AppUsage; needs usage access) | Could | Totals match Android's own screen-time figures within 5 minutes |

## AI assistant

The assistant is off by default, reads only the data categories the user allows, and changes nothing important without the user's approval.

Signing in with Google only identifies the user. Giving an AI provider access to Routine data is a separate, explicit opt-in that the user can revoke at any time.

**Providers.** Gemini is the default and the first one built. The design (AIAccounts) also lets the user connect Claude or ChatGPT, pick a default, and switch for a single chat. The user signs in on the provider's own page or pastes an API key. A pasted key is the user's secret: it must never reach Routine's code, logs or prompts, so how it is stored is an open question below.

**Two ways to connect**

| Route | How it works | Availability today | Who pays |
| --- | --- | --- | --- |
| In-app assistant | Routine sends the allowed data to Gemini through [Firebase AI Logic](https://firebase.google.com/docs/ai-logic), which offers a client SDK for web apps like this one, and shows feedback inside the app | Wherever the app is published | Routine's Firebase project; the Gemini Developer API has a free tier to start |
| User's own Gemini | Routine runs an MCP server; the user adds its URL in Gemini as a [custom connected app](https://support.google.com/gemini/answer/17209137) and signs in | US only, personal Google accounts, 18 and over, English; added from gemini.google.com; Gemini asks the user to confirm every write action | The user's own Gemini plan |

**Decision:** build the in-app assistant first, because the custom connected-app route is not available in India today. Build the MCP server second. The same server also works with Claude and other MCP-capable assistants, and becomes the "own Gemini" route when Google widens availability. Google states that it does not control or secure third-party MCP servers, so Routine is responsible for securing its own server.

**Permission levels**

| Level | What the AI can do | Default |
| --- | --- | --- |
| Off | Nothing | Yes |
| Read | Read the categories the user turns on: timetable, block history and streaks, goals, tasks, notes and remarks, calendar meetings, uploaded photos, screenshots and documents | No |
| Suggest | Read, and propose changes; nothing changes until the user approves | No |
| Act on low-risk items | Add tasks and notes directly, tagged "Added by AI", and tick off tasks when the user says so (for example "mark gym done" by voice); timetable and goal changes still need approval | No |

Notes, calendar meetings and uploads are excluded by default, because they may hold personal or work content. Body photos are never sent unless the user turns on "Analyse with AI" for them.

**What the AI may and may not change**

- It may add tasks and notes at any level.
- It may propose timetable edits, saved as a new version from a date the user picks.
- It may propose new goals or changed targets.
- It may never delete data, change account settings, export data or change its own permissions.

| ID | Requirement | Acceptance criteria |
| --- | --- | --- |
| AI-01 | A separate consent screen names the chosen provider and each data category, including uploads, before any data is sent | No AI request is made before consent for that provider is recorded |
| AI-02 | Permissions can be changed or revoked at any time | After revoking, the next AI request is blocked and cached AI context is deleted |
| AI-03 | Every proposal shows before and after, with Approve, Edit and Reject | Nothing in a proposal is saved until Approve |
| AI-04 | An activity log lists every AI read and change with date and time | The AI cannot edit or delete log entries |
| AI-05 | Any applied AI change can be undone | Undo restores the previous timetable version or removes the added item |
| AI-06 | Users can report an AI response without leaving the app | The report reaches the developer with the response and a reason |
| AI-07 | Per-user rate limits and App Check protect AI calls | Requests over the limit get a clear message, not an error |
| AI-08 | Only allowed categories are sent; no email, name or device identifiers in prompts | Automated tests inspect the prompt payload |
| AI-09 | Feedback covers routine and habits only; no medical, diet-prescription or injury advice | Safety test prompts return a suggestion to consult a professional |
| AI-10 | Connect Gemini, Claude or ChatGPT, choose the default, and switch for one chat (AIAccounts) | Each request goes only to the provider the user chose; a provider with no consent is never called |
| AI-11 | Talk to the assistant and hear replies, in English, Hindi or Hinglish; yes or no answers approve or decline a suggestion (VoiceAssistant) | A spoken "mark gym done" marks the block done when the Act level allows it; otherwise it shows an approval card |
| AI-12 | Upload a photo, screenshot or document to a block or task and get an analysis (UploadAnalyze) | The analysis names what it read; nothing is uploaded without the uploads permission |
| AI-13 | AI insights by category and period, from ticked blocks, remarks and uploads, with questions the user can ask (Insights) | Each insight links to the category it is about; the user can ask a follow-up |
| AI-14 | Gym progress photos (front, side, back), kept on the phone by default, compared over weeks only when the user turns on "Analyse with AI" (GymUpload) | With the switch off, no photo leaves the phone; the analysis states that photos cannot measure body fat |
| AI-15 | An AI friend check-in on Today and in notifications, such as a fresh-start message or asking about missed blocks | The user can turn check-ins off in Settings; a check-in never changes data by itself |

## AI change approval

&#91;embedded content: AI change approval · 2 decisions, 1 review step\]

An AI change applies directly only when it adds a task or note and the user has chosen the Act level; everything else waits for the user's review. Every applied change is logged and can be undone.

## Non-functional requirements

Each user's data stays private to that user, the app works fully offline, and the core screens respond instantly.

| Area | Requirement |
| --- | --- |
| Security | Firestore rules allow reads and writes only on the signed-in user's own data. Service account keys and API secrets never ship in the app. The MCP server uses OAuth with scopes that match the permission levels. Calendar access is read-only, and each account's access token is encrypted and kept on the server, never in the browser. |
| Privacy | Collect only what the features need. AI is off by default, notes and uploads are excluded from AI by default, and data is stored in an Indian region (asia-south1, Mumbai). Body photos stay on the phone, unsynced, unless the user changes that. Screen-time data stays on the phone. |
| Performance | Today is usable within 2 seconds of launch on a mid-range Android phone. Marking a block updates the screen immediately and saves in the background. |
| Offline | All core features work without a network. Changes sync on reconnect, and the newer change to a record wins. |
| Reliability | Phone reminders are scheduled on the device, and rescheduled on every app open and timetable edit. Laptop reminders arrive as web push notifications sent by a server through Firebase Cloud Messaging; in Chrome they need the browser running in the background, while Edge on Windows can show them with the browser closed. |
| Accessibility | Tap targets of at least 44 px, readable at large system text sizes, screen-reader labels on every control, WCAG AA contrast. |
| Maintainability | The UI talks only to the store interface. Domain logic has unit tests, and CI runs tests and a build on every pull request. |
| Scalability | Each user's data lives under their own path, with one record per block log, task, note and goal. |

## Compliance and store rules

The AI consent screen, account deletion and Sign in with Apple are release blockers for the public app.

| Rule | What it requires | How Routine meets it |
| --- | --- | --- |
| [App Store guideline 5.1.2(i)](https://techcrunch.com/2025/11/13/apples-new-app-review-guidelines-clamp-down-on-apps-sharing-personal-data-with-third-party-ai) | Clear disclosure and explicit permission before personal data is shared with third-party AI | AI-01 consent screen; privacy policy names each AI provider the user can connect |
| App Store guideline 4.8 | Apps that offer Google sign-in must also offer an equivalent privacy-focused login, such as Sign in with Apple | FR-19 adds Sign in with Apple on iOS |
| [Google Play AI-generated content policy](https://support.google.com/googleplay/android-developer/answer/13985936) | Apps that generate content with AI need in-app reporting or flagging | AI-06 report button |
| [Google Play account deletion](https://support.google.com/googleplay/android-developer/answer/13327111) | Apps with account creation need an in-app deletion path and a web link for deletion requests | FR-22, plus a deletion page on the owner's domain |
| [Google Play testing for new personal accounts](https://support.google.com/googleplay/android-developer/answer/14151465) | A closed test with at least 12 opted-in testers for 14 days in a row before production | Phase 4 recruits testers before submitting |
| Google Play restricted permissions | Accessibility, call screening, usage access and notification access are reviewed by Google Play; an app must declare why it needs each one and use it only for that | Focus is its own phase (8), after the public release; each permission is asked for once with its reason (FocusSettings) |
| [India DPDP Act and Rules 2025](https://pib.gov.in/PressReleasePage.aspx?PRID=2190655) | A clear, separate consent notice stating the specific purpose; rights to access, correct and erase data and withdraw consent; obligations phased in over 18 months | Purpose-specific consent screens, data export (FR-21), deletion (FR-22) and AI revocation (AI-02) |

Calendar access adds two more release steps:

- **Google Calendar:** reading calendar events is a [sensitive scope](https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification), so Google must verify the app before the public can grant it. Plan a few business days for review, a privacy policy on the app's domain and a demo video.
- **Microsoft 365:** read-only calendar access normally needs only the user's consent, but an [organisation's policy can require admin approval](https://learn.microsoft.com/en-us/graph/permissions-overview), so some work accounts may be blocked until their IT team approves Routine.

## Assumptions, constraints and dependencies

The stack is fixed: LWC (open source) for UI, Capacitor for Android and iOS, Firebase for data, auth, hosting and AI.

**Assumptions**

- The timetable repeats weekly; one account belongs to one person.
- Times follow the phone's time zone; the owner's is India Standard Time.
- The owner tests on an Android phone first.

**Constraints**

- Firebase starts on the free Spark plan, which has no Cloud Functions. Anything server-side, including the MCP server, calendar sync and laptop push notifications, runs elsewhere (the owner's mini PC or a paid plan).
- iOS builds need a Mac or a paid cloud build service.
- Lightning base components are not reliably available outside Salesforce, so the app needs its own small UI kit.

**Dependencies**

- Firebase: Auth, Firestore, Hosting, AI Logic and App Check
- Gemini API (through Firebase AI Logic); Claude and ChatGPT APIs if the user connects them
- Speech recognition and text-to-speech on the device, for the voice assistant
- Android usage access, notification listener, accessibility and call screening services, for focus mode
- Capacitor Local Notifications (phone) and Firebase Cloud Messaging (laptop)
- Google and Apple sign-in; Google Calendar API and Microsoft Graph for meetings
- GitHub (code, CI) and Jira (backlog and sprints)

## Risks and open questions

The biggest risks are late reminders on Android and AI changes the user did not intend; both have mitigations built into the requirements.

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Android battery saving delays closely spaced reminders | The "5 minutes before" alert arrives late | Test on the owner's phone; fall back to one alert per block if needed |
| AI proposes a change the user did not want | Timetable or goals become wrong | Proposals need approval (AI-03), versioned timetable, undo (AI-05) |
| AI gives health or diet advice | User follows unsafe advice | AI-09 scope limit and safety test prompts |
| Custom Gemini connected apps stay US-only | The "own Gemini" route is unavailable to Indian users | In-app assistant first; the MCP server also serves Claude and others |
| Gemini API costs grow with users | Running cost for the owner | Per-user rate limits (AI-07); free tier while usage is small |
| Small LWC open-source ecosystem | Slower UI work, fewer examples | Keep the UI kit small; AI-assisted development |
| Fewer than 12 Play testers | Production release blocked | Recruit testers before phase 4 |
| Google Play rejects the focus permissions | Focus and app blocking cannot ship on Play | Separate phase after the public release, so a rejection cannot block it; the rest of the app needs none of them |
| Ultra-focus voice messages are not possible without being the default phone app | FR-44 cannot be built as designed | Feasibility check before building; fall back to silencing and listing calls |
| Users paste AI API keys | A leaked key costs the user money | Keys stay on the device in secure storage, never in Firestore, logs or prompts (open question) |
| Body photos are sensitive | A leak would harm the user | On the phone only by default; AI analysis is opt-in per AI-14 and limited by AI-09 |

**Open questions**

- [x] App id: `in.leanobs.routine`, the reverse of the owner's domain leanobs.in (decided December 2026, RT-25)
- [ ] Final app name
- [x] Day-complete threshold: 80% by default, adjustable in Settings from 50% to 100% (decided December 2026, RT-15)
- [ ] Should notes ever be shared with AI, or stay excluded permanently?
- [ ] Where the MCP server, calendar sync and push sender run: the mini PC or a paid cloud plan
- [ ] Do your employers allow work calendars to sync into a personal app?
- [ ] Show meeting titles, or only Busy, by default?
- [ ] Languages for the public release: English only, or Hindi too?
- [ ] Free forever, or a paid tier later?
- [ ] Claude and ChatGPT: sign in with the provider, or a pasted API key stored only on the device? Who pays for usage?
- [ ] Can ultra focus send calls to a voice message without Routine becoming the default phone app?
- [ ] Should gym photos ever sync to the cloud, for example encrypted, or stay on the phone only?
- [ ] Scheduling meetings from the app (parked on 13 Dec): revisit after phase 3?

## Sources

- [Gemini API using Firebase AI Logic](https://firebase.google.com/docs/ai-logic)
- [Gemini Apps Help: add a custom connected app](https://support.google.com/gemini/answer/17209137)
- [TechCrunch: Apple's App Review Guidelines on third-party AI](https://techcrunch.com/2025/11/13/apples-new-app-review-guidelines-clamp-down-on-apps-sharing-personal-data-with-third-party-ai)
- [Google Play: AI-generated content policy](https://support.google.com/googleplay/android-developer/answer/13985936)
- [Google Play: account deletion requirements](https://support.google.com/googleplay/android-developer/answer/13327111)
- [Google Play: testing requirements for new personal accounts](https://support.google.com/googleplay/android-developer/answer/14151465)
- [PIB: DPDP Rules, 2025 notified](https://pib.gov.in/PressReleasePage.aspx?PRID=2190655)
- [Google: sensitive scope verification](https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification)
- [Microsoft Graph: permissions overview](https://learn.microsoft.com/en-us/graph/permissions-overview)
- [Microsoft Graph: list calendar events](https://learn.microsoft.com/en-us/graph/api/calendar-list-events)
- [web.dev: push notifications FAQ](https://web.dev/articles/push-notifications-faq)
- [Microsoft Edge: notifications while the browser is closed](https://blogs.windows.com/msedgedev/2020/11/16/improving-notifications-badging-microsoft-edge/)
