# Claude edition

SOLO LIVING SCHEDULE can run inside Claude as a private artifact, with no server, database or
password to manage. It is the same React app as the web client, built in a different mode.

**Published artifact:** "SOLO LIVING SCHEDULE" in the owner's Claude account (slug
`c9217517-e0c3-4911-81b0-c3479840c049`). It is private to its owner until they share it.

## What it is, and what it isn't

|                                                                 | Self-hosted (Express + MySQL)                                                             | Claude edition                                                                                                         |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Where data lives                                                | Your MySQL database                                                                       | Claude's storage, in the viewer's private `data/users/<id>/` space                                                     |
| Sign-in                                                         | Owner email and password                                                                  | Your Claude account                                                                                                    |
| Calendar, routines, tasks, notifications, dashboard             | Yes                                                                                       | Yes, same rules and messages                                                                                           |
| Finance (Phase 3), kitchen, household, habits, goals (Phase 4)  | Yes                                                                                       | Yes, same rules and messages                                                                                           |
| Reminders                                                       | Background job every minute, even with the app closed                                     | Checked when the app opens and every minute while it's open; catches up 24 hours on opening                            |
| Sleep and health (Phase 5), reports, automations (Phase 6)      | Yes                                                                                       | Yes, same rules; automations run while the app is open (6-hour catch-up)                                               |
| AI (Health Checker, assistant, summaries, recipe ideas, photos) | Optional Anthropic provider, key on the server                                            | Claude itself, through `sample`, after the owner turns AI on                                                           |
| System (browser) alerts                                         | Optional, while the app is open                                                           | Not available (Claude's frame can't raise them); in-app alerts and the unread badge work                               |
| Password, signed-in devices, security activity, sign-out        | Yes                                                                                       | Not applicable                                                                                                         |
| Account security widget                                         | Yes                                                                                       | Left out                                                                                                               |
| Desktop app                                                     | Windows installer (Electron) that opens your server                                       | "Install as a desktop app" in Settings when the Claude desktop app offers it                                           |
| Backup & Restore                                                | Encrypted downloads, automatic daily and weekly backups, checked restore, delete all data | Not available: data stays in Claude's storage. The Backup page says so and links to the Finance and Health CSV exports |
| Offline                                                         | Opens offline, shows the last data, sends some changes made offline once back             | Not available: the app needs Claude to be reachable                                                                    |
| Address                                                         | `/schedule?view=week&date=…`                                                              | `#schedule`, `#tasks`, `#preferences` … (the view and date aren't kept in the address)                                 |

The two editions do not share data. Moving data between them is not built.

The same app also runs outside Claude as the free on-device app on GitHub Pages, with the data in
the browser's IndexedDB: see [ON_DEVICE_APP.md](ON_DEVICE_APP.md).

## How it works

```
React app (unchanged pages and features)
  └── services/api.ts ── in the Claude build, sends /api/v1 requests to ──┐
                                                                         ▼
src/local/router.ts      same paths, same Zod validation, same response bodies and error codes
src/local/services.ts    port of the server's schedule, task, notification, reminder,
                         dashboard and settings logic (rules from @sls/shared)
src/local/finance.ts     Phase 3: transactions, bills, budgets, savings
src/local/kitchen.ts     Phase 4: recipes, nutrition, meal planner
src/local/groceries.ts   Phase 4: shopping lists and inventory
src/local/household.ts   Phase 4: chores
src/local/habits.ts      Phase 4: habits and goals
src/local/sleep.ts       Phase 5: sleep nights, goal, reminders, analytics, CSV imports
src/local/health.ts      Phase 5: health records and the Health Checker (rules from @sls/shared)
src/local/claude-ai.ts   Phase 5: Claude's `sample` capability as the Health Checker's AI
src/local/store.ts       in-memory copy of the data; writes go to memory then storage, and
                         are rolled back if storage refuses; other devices' changes refresh the screen
src/local/backend.ts     Claude's `db` capability (or localStorage for local testing)
```

Storage layout, all under the viewer's private subtree:

| Path                                                                       | Holds                                                                                                                                                                                         |
| -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `data/users/<id>/profile`                                                  | Display name, week start, dashboard layout                                                                                                                                                    |
| `…/profile/schedules/<id>`                                                 | One document per event or routine, with its exceptions and steps                                                                                                                              |
| `…/profile/tasks/<id>`                                                     | One document per task                                                                                                                                                                         |
| `…/profile/notifications/<id>`                                             | One per notification; the id is derived from the dedupe key, so two open devices never create the same reminder twice. Pruned to the newest 300 (and 30 days), never touching the last 2 days |
| `…/profile/steplogs/<scheduleId>_<YYYY-MM>`                                | A routine's check-offs for one month                                                                                                                                                          |
| `…/profile/transactions/<YYYY-MM>`                                         | One document per month: `{ month, items: { <id>: transaction or null } }`. Saves merge into it, so entries from two devices don't overwrite each other; null marks a deletion                 |
| `…/profile/bills/<id>`                                                     | One per bill                                                                                                                                                                                  |
| `…/profile/budgets/<YYYY-MM>`                                              | One plan per month                                                                                                                                                                            |
| `…/profile/savings/<id>`                                                   | One per goal, with its ledger entries inside                                                                                                                                                  |
| `…/profile/recipes/<id>`                                                   | One per recipe, with ingredients and steps                                                                                                                                                    |
| `…/profile/foods/<id>`                                                     | One per food in the owner's list                                                                                                                                                              |
| `…/profile/nutritiontargets/targets`                                       | The daily targets                                                                                                                                                                             |
| `…/profile/foodlogs/<YYYY-MM>`                                             | Month document of nutrition snapshots (merged like transactions)                                                                                                                              |
| `…/profile/waterlogs/<YYYY-MM>`                                            | Month document of water entries                                                                                                                                                               |
| `…/profile/mealplans/<YYYY-MM>`                                            | Month document of planned meals. Confirming "eaten" makes a nutrition entry whose id comes from the plan's, so two devices can't log it twice                                                 |
| `…/profile/shoppinglists/<id>`                                             | One per list, with its items. Confirming the purchase writes the expense first, with an id derived from the list's, so it can only be recorded once                                           |
| `…/profile/inventory/<id>`                                                 | One per stock item, with its latest 100 changes inside                                                                                                                                        |
| `…/profile/chores/<id>`                                                    | One per chore                                                                                                                                                                                 |
| `…/profile/chorelog/<YYYY-MM>`                                             | Month document of ticked-off due dates; each id comes from the chore and the date                                                                                                             |
| `…/profile/habits/<id>`, `…/goals/<id>`                                    | One per habit or goal                                                                                                                                                                         |
| `…/profile/habitlog/<YYYY-MM>`                                             | Month document of check-ins; one per habit and day                                                                                                                                            |
| `…/profile/goallog/<YYYY-MM>`                                              | Month document of goal progress entries                                                                                                                                                       |
| `…/profile/sleeplogs/<YYYY-MM>`                                            | Month document of nights. A night's id comes from its wake-up date, so logging the same night on two devices records it once                                                                  |
| `…/profile/sleepgoal/goal`, `…/sleepreminders/<id>`, `…/sleepimports/<id>` | The sleep goal, reminders, and import records (deleting an import removes its nights)                                                                                                         |
| `…/profile/healthrecords/<id>`                                             | One per condition, allergy, medication, symptom or appointment                                                                                                                                |
| `…/profile/healthreadings/<YYYY-MM>`                                       | Month document of readings                                                                                                                                                                    |
| `…/profile/healthprofile/profile`                                          | History, wellness goals, notes and the AI choice                                                                                                                                              |
| `…/profile/healthchecks/<id>`                                              | One per Health Checker conversation, with its dated messages (newest 40)                                                                                                                      |

Bill payments: Claude's storage has no multi-document transactions, so a payment **is** its expense,
one document whose id is derived from the bill and the due date. Paying a due date twice, from one
device or two, can only produce that one document; undoing removes it. Withdrawals are checked
against the goal's balance in the page; two devices withdrawing at the same moment could both pass
the check (the server edition locks the row instead).

Rules the store follows: nothing is written until storage has confirmed what it holds (so a slow or
offline start can't overwrite saved data); one write at a time per document; a refused write is
rolled back and its message shown ("Couldn't reach Claude's storage…", "…storage for this app is
full…"). If Claude doesn't answer within 10 seconds the loading screen says so and keeps waiting.
Opened outside Claude, or signed out, the app explains that it needs to be opened in Claude.

Capabilities declared on the artifact: `db` (default rules), `user` (with the `profile` scope, for
the viewer's id and name; names are never stored), `desktop` (install button only), `downloads`
(CSV export through Claude's save prompt), `ui` (`claims: "all"`, an app with its own header) and,
from Phase 5, `sample` (the Health Checker's AI).

**The Health Checker in Claude.** The AI is Claude itself, through `sample`. It is used only after
the person turns AI checks on in the app, and Claude asks for permission again on the first call,
which is always made from the Check button. Each call is memoryless and sends only what the server
edition would send to its provider: the check and, if ticked, record names. Emergency signs are
handled by the same rules before anything is sent. If Claude refuses (`not_granted`,
`sampling_disabled`) the result says the AI isn't available and the checker carries on with the
rules alone; it never retries in a loop.

## Build, test and publish

```bash
npm run build:claude -w @sls/web          # → apps/web/dist-claude (publish this folder)
npm run build:claude-local -w @sls/web    # → dist-claude-local, localStorage instead of Claude
npx playwright test --project claude-edition
npx vitest run tests/unit/claude-edition.test.ts
```

The Claude build loads Sora and Instrument Sans from Google Fonts instead of bundling font files,
has no source maps, and uses relative asset paths. The normal `npm run build` output is unaffected
(none of the in-page code is in it).

To republish after a change, ask Claude to publish `apps/web/dist-claude` to the existing artifact
(slug above) in `replace` mode, so files from the old build are removed. The declared capabilities
carry over.

## Known limitations

1. Reminders only fire while the app is open in some tab or device; there is no server to run them.
2. Two devices editing the same item at the same moment: the last save wins (Claude's storage has
   no transactions). Routine check-offs for one routine and month share a document.
3. The calendar's view and date aren't kept in the address, so a reload returns to the current week.
4. Data can't yet be exported from, or moved between, the two editions.
5. Each later phase must be ported here too (see "Keeping the editions in step" in ARCHITECTURE.md);
   until then its modules show their placeholders, as on the web.
6. Automations (briefings, reviews, weekly reports) run only while the app is open; on opening,
   runs missed in the last 6 hours catch up, marked late. The assistant, summaries, recipe ideas and
   photo estimates use Claude through `sample`; Claude asks for permission on first use, and photo
   estimates need image support in the viewer.
7. Confirming a shopping trip on two devices at the same moment records one expense, but could add
   the bought items to inventory twice (stock lives in separate documents).
8. A deleted chore or habit leaves its ticked-off days in their month documents, unseen.
9. Health and sleep data are private to the person in Claude's storage but are not separately
   encrypted by the app (the server edition encrypts them with its own key). The emergency guidance
   uses the built-in Philippine defaults; it can't be configured per installation here.

## The shared partner workspace

Sharing with a partner needs the self-hosted (server) edition: each person signs in with their
own account, and permissions are enforced by the server. The Claude edition is private to one
person. It keeps the new schedule fields (status, priority) and the occurrence status control, and
Settings → Partner says plainly that sharing needs the self-hosted version.
