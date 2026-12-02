# Nurse Scheduler

A plain sheet-style pediatric nurse scheduling PWA for eight fictional staff, matching a printed work schedule: day/night sections, black grid lines, yellow worked shifts, weekend headers and a bold split between two 14-day pay periods. Roster editing, reusable periods, time-off and shift-swap approvals, PTO balances, charge assignments, validation, CSV export, offline persistence, conflict review, and a real authenticated SQLite backend.

## Start on Windows 11

1. Install Node.js **24 LTS**.
2. Double-click **Start-Littleward.cmd**. On first launch choose a manager password with at least 12 characters. The password is hashed and stored in the local database, not in source.
3. Open **http://localhost:4173**. The initial workspace is device-local. Select **Connect team**, username **manager**, and your password to use the shared backend.
4. In the account dialog, a manager can create nurse logins linked to staff. Nurses can read schedules and submit their own requests; managers approve requests and edit rosters.

No npm install is needed to run the app: the server uses Node's built-in HTTP, crypto, and SQLite libraries. Node may show an experimental SQLite warning. Keep the server window running. The server binds to this computer only by default.

## What works where

| Mode                                              | Persistent storage             | Multiple people                             | Offline                                              |
| ------------------------------------------------- | ------------------------------ | ------------------------------------------- | ---------------------------------------------------- |
| GitHub Pages frontend                             | This browser's localStorage    | Independent device workspaces               | Yes, after first load                                |
| Local Node server, shared mode                    | SQLite in data/ + device cache | Manager/nurse accounts on this server       | Queued edits; sync while app is open after reconnect |
| Hosted Node server with persistent disk and HTTPS | Hosted SQLite + device cache   | Same workspace across authenticated devices | Same queue and conflict review                       |

**GitHub Pages cannot run the backend.** Its public frontend is a fully working device-local planner. To share a live roster, deploy the included Node service and use the frontend it serves at the same HTTPS origin. The app does not send schedules to GitHub. Repository source and fictional seed data are public; your edits stay in browser storage or your backend.

## Staffing assumptions

- Default: 28-day schedule split into two 14-day pay periods, eight nurses, 80 worked hours each per pay period (160 per schedule), two full day positions and two full night positions daily.
- **1,344 required hours vs 1,280 available: 64 hours short**, using the requested 12-hour planning assumption. More staff, shorter coverage, or changed requirements are necessary. The sheet shows all 28 days together, with PP1 and PP2 hours columns and a landscape print layout. The example roster assigns two day and two night nurses daily. The example combines D/d/e4b days and N/n/n4 nights, with short supplementary shifts where needed to reach regular hours. Overtime is allowed by default. Simulation seeds are saved on each period; assignments and overtime vary across simulations. Each 14-day pay period has its own 80-hour validation; total 160 alone cannot hide an imbalance between pay periods. Period length is configurable.
- Confirmed by the user: **at least two nurses on days and two on nights, with one charge nurse on every shift**. Rules remain configurable.
- Exact case-sensitive codes: R, HO, D 07:00–19:30, d 07:00–15:30, e 11:00–19:00, e4 11:00–15:15, E4 15:00–19:15, ML, CL.
- **e4b 15:00–19:30** preserves the conflicting second lowercase e4 definition. It is labeled for confirmation.
- **N 19:00–07:30** is an added, configurable night shift and needs confirmation.
- **PTO** and **OFF** are added codes. PTO approval deducts the entered hours exactly once. Leave does not automatically credit worked hours; leave accrual and payroll integration are not included.
- D and N are 12.5 elapsed hours. Configure unpaid breaks separately; the capacity warning uses the independent 12-hour planning assumption. Coverage uses the minimum simultaneous qualified headcount across every interval of a day or night window. Short shifts combine where their times overlap or meet; uncovered gaps are flagged. The charge nurse must be present throughout the window.
- Publish is blocked until coverage, charge assignments and regular hours meet the rules. Allowed overtime does not block publishing; disabling overtime restores the upper hours limit. Changes reopen drafts. This is a scheduling aid; local labor rules, fatigue limits, skill mix, handover policy, and payroll need organization-specific review before operational rollout.

## Shared synchronization and audit

Shared clients poll every 10 seconds while visible, and sync on reconnect. The application must be open: there is no closed-app background sync guarantee. Writes use a version number and SQLite compare-and-swap. Stale writes return 409 and present explicit conflict review: download your copy, use the server version, or (manager only) replace it. Whole-document conflicts are deliberately reviewed rather than automatically merged.

Server-controlled audit records include authenticated actor, time, version and before/after snapshots. The UI shows the latest 500 events. Local history is device data, not tamper-resistant audit. Back up the complete SQLite database using SQLite's online backup tool or stop the server and copy data/ (including WAL files). Export browser backups before clearing site storage. Restore them from Settings using Restore backup. Sign-out preserves device caches, so use trusted devices.

## Deploy the real multi-user service

Use a Node 24 host or the included Dockerfile. `render.yaml` supplies a persistent-disk hosting blueprint; importing it can incur hosting charges and must be done in your own hosting account. Set:

```text
HOST=0.0.0.0
PORT=4173
DATA_DIR=/app/data
ADMIN_PASSWORD=<at least 12 characters, only used to initialize manager>
PUBLIC_ORIGIN=https://your-service.example
```

Use one server instance attached to durable storage, an HTTPS reverse proxy, and automated database backups. PUBLIC_ORIGIN must exactly match the public URL, without a trailing slash; it enables Secure session cookies and origin validation. Do not deploy SQLite onto an ephemeral disk or multiple independent replicas. Keep secrets in the host's secret settings. Password reset, account removal, SSO, team tenancy, server-side fatigue rules and compliance certification are not provided in this version.

## GitHub and updates

The included workflow publishes only public/ to GitHub Pages and runs the domain/API tests first. To use another repository:

```powershell
git init -b main
git add .
git commit -m "Build Littleward pediatric scheduling app"
gh repo create YOUR-REPO --public --source . --remote origin --push
gh api --method POST repos/YOUR-USER/YOUR-REPO/pages -f build_type=workflow
```

Later updates: commit and push to main. The service worker checks for new app files online. A new worker waits for existing windows to close before activation, preserving local data. App updates do not replace saved rosters. Offline install requires visiting once online. Chrome/Edge can install through the browser menu; the app also shows Install when the browser offers it. 192px and 512px PNG manifest icons are supplied.

## Verification

```powershell
npm ci
npm test
npx playwright install chromium
npx playwright test
```

Tests cover staffing arithmetic, charge qualification, once-only PTO deduction, stale swaps, period reuse, auth, nurse permissions, CSRF, optimistic conflicts, browser editing, mobile layout, and offline persistence. Keep all patient identifiers, clinical notes and medical details out of this app.

The staffing update migrates existing default rosters. Removed ninth-staff records are retained in archivedStaff in JSON backups; unchanged old example schedules are retained in previousSchedules. Edited assignments for the remaining staff are preserved. The migration runs once and leaves later rule edits alone.

## Short shifts and holiday rotation

- `n`: 19:00–03:30 (8.5h), `n4`: 03:00–07:30 (4.5h, the following morning of the night shown in the date column). Both are configurable. Existing case-sensitive day codes are preserved.
- Fill schedule creates a mixed roster, preserves approved leave, selects qualified charge nurses, balances worked hours within each pay period, and retains the previous assignments in previousSchedules in backups. Managers must review the result; time-off conflicts and insufficient staffing remain validation failures.
- The fictional example records Thanksgiving off for Maya, Oliver, Zoe and Liam. Amelia/Noah have Christmas Day requested off; Isla/Ethan have Christmas Eve requested off. These sample requests are approved so R appears on the sheet. Maya/Oliver have HO on December 26. The remaining staff cover Christmas.
- Edit Thanksgiving history under Requests → Holiday rotation. This changes the displayed Christmas priority; it does not approve real requests automatically. Filling later schedules uses their approved requests. New periods are filled by default; copying existing shifts is optional.

## Generate the next schedule

The prepared periods are December 3–30, 2026 and December 31, 2026–January 27, 2027. Each contains two 14-day pay periods. Select a saved period from Schedule. Simulate next 28 days opens its prepared successor or generates a new one immediately after the selected period, preserving prior schedules. Fill schedule generates a different randomized roster for the selected dates, preserving approved leave and cells explicitly marked off. Prior assignments remain in backup history. `/` is OFF internally: zero worked hours, no coverage, no charge assignment. A manual `/` remains off when filling that same period. Click any cell to edit; Requests supports manager-approved swaps. Approved leave is carried by calendar date when a newly simulated period overlaps an earlier one, without deducting PTO again.
