# Nurse Scheduler

A plain editable schedule sheet for eight fictional nurses. The prepared periods are December 3–30, 2026 and December 31, 2026–January 27, 2027.

## Hours and days off

- **40 paid hours per seven-day workweek, 80 per 14-day pay period.** Workweeks start on the schedule's first date; the weekly columns show the date ranges.
- A normal week contains three 12-hour shifts and one 4-hour shift: four working days and three full days off.
- Maximum three consecutive working days, including between weeks and adjacent saved periods.
- `/` means no scheduled work: zero worked hours, no coverage, no charge assignment. Explicitly edited off days remain off when filling that period again.
- Approved PTO hours count toward the 40 paid hours and reduce scheduled work. Other leave codes have no assumed payroll credit.
- No automatic overtime. If leave, edits or constraints prevent a complete roster, the planner flags the problem instead of adding working days.

**The coverage target remains two day and two night nurses. Eight nurses at 40 hours provide 320 paid hours per week; four daily 12-hour positions need 336. The initial roster therefore has coverage gaps. These remain visible and block publishing. Additional staffing or changed coverage is required.** Charge gaps are also checked. The app does not claim a roster meets requirements when it does not.

## Use the app

Select a saved schedule from the dropdown. Click a cell to edit a shift. Use Requests for time off and manager-approved swaps. Fill schedule generates a new randomized draft for the selected dates and retains the previous assignments in backup history. Simulate next 28 days opens an existing successor or creates one immediately after the current period.

The roster shows W1–W4 hours and days off, plus daily coverage counts. Weekly hours, insufficient days off and long runs are validated after edits. A draft with unresolved hours, rest, coverage or charge issues cannot be published. Managers can add relief staff and edit staff details.

Christmas example requests are based on fictional Thanksgiving history: Amelia/Noah request Christmas Day off, Isla/Ethan request Christmas Eve off, and Maya/Oliver have holiday off on December 26. Edit Thanksgiving history in Requests. Changing history does not approve real requests automatically.

## Shift codes and paid time

Case-sensitive original codes remain: R requested off, HO holiday off, D 07:00–19:30, d 07:00–15:30, e 11:00–19:00, e4 11:00–15:15, E4 15:00–19:15, ML maternity leave and CL compassionate leave. The conflicting lowercase e4 15:00–19:30 is retained separately as e4b; confirm its definition.

N 19:00–07:30 is the configurable full night. D and N have 12.5 elapsed hours and default 30 unpaid minutes, giving 12 paid hours. The short day codes e4/E4 have 15 unpaid minutes, giving 4 paid hours. N4 19:00–23:15 has 15 unpaid minutes; n4 03:00–07:30 has 30 unpaid minutes, giving 4 paid hours each. n4 is the following morning of the night shown in the date column. Confirm night times and local break policy before operational use. Shift settings show paid hours and allow unpaid minutes to be edited.

Coverage is measured across every part of each day/night window. Partial shifts can combine, but uncovered gaps remain flagged. The service does not supply meal-break relief or organization-specific compliance certification.

## Start on Windows 11

1. Install Node.js 24 LTS.
2. Double-click Start-Littleward.cmd. On first launch choose a manager password of at least 12 characters.
3. Open http://localhost:4173. Device-local mode works immediately. To use the shared backend select Connect team and sign in as manager with your password.
4. The manager account dialog can create nurse logins linked to staff. Nurses can read schedules and submit their own requests. Managers edit and approve.

No dependency install is needed to run the server. It uses built-in Node HTTP, crypto and SQLite; Node may show an experimental SQLite warning. Keep the server window open. It binds to this computer only by default.

## Offline and shared access

GitHub Pages serves the device-local frontend. It cannot run the shared backend. Browser changes persist locally and work offline after the first online visit; clearing browser storage removes local data. Export a backup first.

The included Node server provides authenticated multi-user access with SQLite storage, version-checked writes and server-controlled audit history. Shared clients poll while visible and sync pending changes after reconnection with the app open. Conflicts require explicit review; the manager may use the server version or replace it after downloading a local copy. Whole-document changes are not silently merged. Sign-out preserves cached device data.

Settings provides JSON backup export/restore. Back up the SQLite database separately using an online SQLite backup or by stopping the server and copying data/ including its WAL files. Keep all patient identifiers and clinical details out of this app.

## Hosting and GitHub

Deploy the included Dockerfile or Node 24 server on a single host with persistent storage and HTTPS. render.yaml is a hosting blueprint; importing it into your own account can incur charges. Set HOST=0.0.0.0, PORT=4173, DATA_DIR=/app/data, ADMIN_PASSWORD to initialize the manager, and PUBLIC_ORIGIN to the exact public HTTPS origin without a trailing slash. Keep secrets out of source. Do not run SQLite on ephemeral storage or independent replicas.

The included GitHub workflow publishes public/ after tests pass. Later app updates are committed and pushed to main. The service worker updates online; closing all app windows allows an installed update to activate. Saved schedules are retained. Existing generated future rosters are archived and regenerated once for the corrected weekly hours/rest policy; approved leave and explicit off days are preserved.

```powershell
git add .
git commit -m "Update scheduler"
git push origin main
```

## Checks

```powershell
npm ci
npm test
npx playwright install chromium
npx playwright test
```

Tests cover weekly hours and days off across randomized schedules, consecutive-work limits, approved leave, PTO credits, zero-work off codes, charge/coverage gaps, period preservation, swaps, persistent browser edits, offline reloads, authentication, permissions and shared conflicts. Password reset, account deletion, SSO, payroll integration and organization-specific work rules require further implementation.
