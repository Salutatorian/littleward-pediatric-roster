# Nurse Scheduler

A plain editable schedule sheet for eight fictional nurses. The prepared periods are December 6, 2026–January 2, 2027 and January 3–30, 2027.

## Download

- [Windows 11 (Intel/AMD)](https://github.com/Salutatorian/littleward-pediatric-roster/releases/latest/download/Scheduler-windows-x64.zip)
- [Mac with Apple Silicon](https://github.com/Salutatorian/littleward-pediatric-roster/releases/latest/download/Scheduler-macos-arm64.zip)
- [Intel Mac](https://github.com/Salutatorian/littleward-pediatric-roster/releases/latest/download/Scheduler-macos-x64.zip)

Extract the whole download. On Windows open Start-Scheduler.cmd; on Mac open Start-Scheduler.command. The included runtime means no separate Node installation is needed. A browser opens automatically. Keep the server window open. Create your manager account on first launch, then add nurse logins. Downloads are portable folders, not MSI/DMG installers. The launcher is unsigned and your operating system may ask you to approve it. Mac requires macOS 13.5 or newer. See [release instructions](ReleaseNotes.md).

Each folder saves schedules and accounts in data/. Keep that directory when replacing app files. Downloads start with fictional examples and no accounts. The [online frontend](https://salutatorian.github.io/littleward-pediatric-roster/) stores changes on each device; it does not run the shared team server.

## Hours and days off

- **40 regular hours minimum per seven-day workweek, plus overtime when coverage is short.** Workweeks run Sunday–Saturday; each 28-day period begins on Sunday and the weekly columns show their date ranges.
- The generator first allocates regular hours, then extends existing assignments only where coverage or charge gaps remain. It protects three full days off; overtime does not turn off days into extra working days.
- Maximum three consecutive working days, including between weeks and adjacent saved periods.
- `/` means no scheduled work: zero worked hours, no coverage, no charge assignment. Explicitly edited off days remain off when filling that period again.
- Approved PTO hours count toward the 40 paid hours and reduce scheduled work. Other leave codes have no assumed payroll credit.
- Overtime is enabled for staffing shortages. The default weekly maximum is 48 scheduled paid hours; regular hours, overtime, total hours and days off are shown separately. These limits are editable. A shortage that cannot be covered within hours and rest limits remains flagged.

The coverage target is two day and two night nurses, with one qualified charge nurse on each shift. Eight staff at 40 regular hours cannot cover all of that demand, so the default simulations include overtime. Coverage, charge presence, weekly hours, three days off, maximum consecutive days and the default 11-hour recovery interval are checked together. Unresolved gaps block publishing. These are configurable scheduling rules, not a compliance certification.

## Use the app

Select a saved schedule from the dropdown. Click a cell to edit a shift. Use Requests for time off and manager-approved swaps. Fill schedule generates a new randomized draft for the selected dates and retains the previous assignments in backup history. Simulate next 28 days opens an existing successor or creates one immediately after the current period.

Yellow marks charge nurse assignments only. Other working cells are white. The roster shows W1–W4 regular hours, overtime and days off, plus daily coverage counts. Weekly hours, insufficient days off and long runs are validated after edits. A draft with unresolved hours, rest, coverage or charge issues cannot be published. Managers can add relief staff, edit staff details and qualifications, change shift times, and add their own approved shift codes in Settings. All cell edits and charge toggles persist immediately.

Christmas example requests are based on fictional Thanksgiving history: Amelia/Noah request Christmas Day off, Isla/Ethan request Christmas Eve off, and Maya/Oliver have holiday off on December 26. Edit Thanksgiving history in Requests. Changing history does not approve real requests automatically.

## Shift codes and paid time

Case-sensitive original codes remain: R requested off, HO holiday off, D 07:00–19:30, d 07:00–15:30, e 11:00–19:00, e4 11:00–15:15, E4 15:00–19:15, ML maternity leave and CL compassionate leave. The conflicting lowercase e4 15:00–19:30 is retained separately as e4b; confirm its definition.

N is the configurable full night shift; confirm its clock times. D and N have 12.5 elapsed hours and default 30 unpaid minutes, giving 12 scheduled paid hours. The supplied short day codes e4/E4 have 15 unpaid minutes, giving 4 scheduled paid hours. No invented short-night codes are included. Night staff use the full night shift; a regular-hours top-up can use an existing daytime code only when recovery time permits. If night coverage is short, that top-up can become a full night with overtime. Confirm local break and payroll policy. Shift settings show paid hours and allow clock times and unpaid minutes to be edited.

Coverage is measured across every part of each day/night window. Partial shifts can combine, but uncovered gaps remain flagged. The service does not supply meal-break relief or organization-specific compliance certification.

## Start on Windows 11

1. For a source checkout, install Node.js 24 LTS. Release downloads already include it.
2. Double-click Start-Scheduler.cmd, then open http://localhost:4173. On first launch create your manager account in the browser with a password of at least 12 characters.
3. Sign in to the local team server to share the board. Nurses on the same network use this computer's local network address on port 4173 and their own nurse login. Windows may require allowing Node on your private network. Keep the computer and server running.
4. The manager account dialog can create nurse logins linked to staff. Nurses can read schedules and submit their own requests. Managers edit and approve.

No dependency install is needed to run the server. It uses built-in Node HTTP, crypto and SQLite; Node may show an experimental SQLite warning. The launcher enables local network access. Running node server.mjs directly binds to this computer only by default. First manager setup is restricted to localhost on the server computer. Plain HTTP local network access does not provide transport encryption; use HTTPS before any remote deployment. The installable offline PWA works on localhost or HTTPS.

## RO board and notice

Requests shows every nurse's RO, dates, original receipt date and status. In the local team server, signed-in nurses see one shared board; new submissions appear automatically while the board is open. Device-only drafts stay in that browser.

New RO needs at least one calendar month's notice, and dates within the next 29 days are locked. The earliest allowed date also stays beyond that locked window in shorter months. Nurses can edit or withdraw only their own pending RO outside the lock; changes must still satisfy notice. Managers approve or decline requests. Approved RO inside the lock cannot be changed into working assignments. The server records submission and modification times and rejects client backdating. Existing approved records without an original receipt date are preserved and marked Not recorded; managers must record a valid original receipt before approving an undated pending request. Seed holiday requests are fictional examples.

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

Tagged releases build and test Windows x64, Mac Apple Silicon and Mac Intel downloads on their native operating systems. The packaged runtime is downloaded from Node.js and checked against pinned SHA-256 hashes. Each ZIP includes Node's license and runtime provenance, and has a separate ZIP checksum file. Native checks extract each package and verify setup, login and roster access. Browser checks must also pass before a release publishes. To build a portable package locally, use Python 3.12: `python tools/package.py windows-x64` (or macos-arm64/macos-x64).

```powershell
npm ci
npm test
npx playwright install chromium
npx playwright test
```

Tests cover weekly hours and days off across randomized schedules, consecutive-work limits, approved leave, PTO credits, zero-work off codes, charge/coverage gaps, period preservation, swaps, persistent browser edits, offline reloads, authentication, permissions and shared conflicts. Password reset, account deletion, SSO, payroll integration and organization-specific work rules require further implementation.

Retired assistant-invented clocks are excluded from active shifts, dropdowns and new simulations. Earlier records are retained in backup history. Overtime figures are scheduling totals; organization-specific payroll treatment of paid leave and overtime is not implemented.

The Sunday alignment update preserves earlier Thursday-based periods in backup history and carries approved and pending leave by calendar date. New periods must start on Sunday; Simulate next 28 days continues Sunday–Saturday automatically.
