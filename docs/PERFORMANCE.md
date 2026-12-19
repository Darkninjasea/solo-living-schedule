# Performance

## V2 Phase 6 (19 December 2026, session 16)

Measured with `npx tsx tests/perf/measure.ts` on 2 × Intel Xeon at 2.10 GHz, Node 22.23.5,
MariaDB 10.11 on the same machine. The script now adds V2 data for the same owner: a partner,
120 shared expenses, 60 planned meals, 200 exercise logs and 300 wellness check-ins, and measures
the V2 endpoints too. Median and 95th percentile in milliseconds, 40 calls after a warm-up. The
machine is shared and noisy: differences under about 20 ms aren't meaningful.

| Endpoint                              | Before p50 | After p50 | After p95 |
| ------------------------------------- | ---------: | --------: | --------: |
| Dashboard (with the four new widgets) |      299.4 |     221.9 |     268.4 |
| Weekly report                         |      119.4 |      70.8 |      96.7 |
| Monthly report                        |      144.8 |      99.6 |     119.0 |
| Better day (optimiser)                |       45.8 |      29.9 |      36.1 |
| Together feed                         |       11.3 |      13.5 |      20.3 |
| Together overview                     |       24.7 |      27.6 |      34.5 |
| Shared expenses                       |       12.3 |      13.2 |      19.3 |
| Wellness week                         |        9.4 |      10.8 |      16.8 |
| Meal plan (month)                     |       13.1 |      15.3 |      20.9 |
| Meal suggestions                      |       11.6 |      14.2 |      19.5 |

What changed:

1. **All tasks in one read.** Suggestions, reports and the optimiser read every task through the
   paged list, which sorts in memory and so loaded every task again for each page of 200. They
   now use `TaskService.everything()`, one query. This was most of the gain.
2. **Once per request.** `oncePerRequest()` (in `lib/request-scope.ts`) shares a read between the
   parts of one request: the dashboard's day sentence and its suggestions use the same day plan,
   and the suggestions, reports and assistant share one read of all tasks. Nothing is kept
   between requests, so there is no stale data.
3. **Counted, not listed.** The day sentence counts today's completed tasks instead of listing
   them, and the suggestions read only the shared balance, not the month's shared expenses.
4. **Indexes.** Every V2 query was checked against the indexes: the new tables have them for
   their lookups (`shared_expenses` by pair and date, `exercise_logs` and `wellness_checkins` by
   person and date, `meal_portions` by person, `transactions` by person, visibility and date).

`tests/perf/profile-dashboard.ts` times each dashboard data source on its own and the dashboard
with and without the V2 widgets (on data kept with `KEEP_DATA=1`). On this data the V2 widgets
add about 25 ms; most of the remaining time is the suggestions, which look at a year of records.

## V1 (session 10)

Measured on 16 December 2026 (session 10) in the development sandbox: 2 × Intel Xeon at
2.30 GHz, Node 22.23.5, MySQL 8 on the same machine. These are numbers from one machine with
generated test data, not from real use; a real server will differ.

## How it was measured

```bash
npx tsx tests/perf/measure.ts          # KEEP_DATA=1 keeps the generated data afterwards
```

The script creates a separate owner with a year of data: 1,800 transactions, 600 tasks,
162 schedules (12 of them daily) and 365 sleep logs. It then calls each endpoint through the
full app (sessions, CSRF, validation, permission checks) 40 times after a warm-up, and reports
the median (p50) and the 95th percentile (p95) in milliseconds.

## Results

| Endpoint             | Before p50 | Before p95 | After p50 | After p95 |
| -------------------- | ---------: | ---------: | --------: | --------: |
| Dashboard            |      233.5 |      301.3 |     134.0 |     187.3 |
| Schedule, month view |       59.3 |       85.7 |      25.4 |      40.5 |
| Tasks list           |       24.7 |            |      26.9 |           |
| Transactions list    |       12.8 |            |      13.1 |           |
| Finance summary      |        6.3 |            |       9.9 |           |
| Weekly report        |      125.6 |            |      97.8 |           |
| Monthly report       |      165.2 |            |     121.2 |           |
| Notifications        |        7.8 |            |       6.8 |           |
| Command Center       |      211.0 |      233.4 |      39.8 |      50.4 |

For the other endpoints only the median was recorded; they were already fast and changed
little.

Other measurements:

- A full encrypted backup of that data: 103 KB, made in 445 ms.
- Dashboard widgets after the change: suggestions 113 ms, weekly productivity 60 ms, task
  progress 40 ms.
- The production server used about 220 MB of memory after start-up and a few requests.

## What changed

1. **Repeating schedules start near the requested range.** Expanding a daily schedule for one
   week used to step through every day since the schedule began, a year of days for a year-old
   schedule. `expandOccurrences` in `packages/shared/src/recurrence.ts` now skips to a few days
   before the range (allowing for events that run past midnight) before converting times.
   This is what helped the Dashboard, the Schedule and the reports.
2. **The Command Center expands schedules once.** It needed occurrences for the schedule block,
   the reminders and the consistency score, and expanded them three times. It now expands one
   range (six days back to two days ahead) and shares the result.
3. **Responses are compressed.** The server gzips responses (not the live-update stream), so
   the main script goes from 486 KB to about 151 KB over the network.
4. **Faster repeat visits.** The service worker keeps the app's files, so a second visit loads
   them from the device, and the last data you saw is shown at once while fresh data loads.

## Web bundle

| Part        |   Size | Gzipped |
| ----------- | -----: | ------: |
| Main script | 486 KB |  152 KB |
| Styles      |  79 KB | 13.7 KB |

Pages load as separate chunks on demand. Most of the main script is React, React DOM and the
router. The `dist` folder is 7.1 MB in total because it includes source maps, which are not
downloaded by browsers unless developer tools are open.

## Not done

- No load test with many users at once: this is a one- or two-person app.
- The in-memory rate limiter and the live-update hub assume one server process.
