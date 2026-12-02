import {
  seed,
  copy,
  period,
  cell,
  hours,
  validate,
  editCell,
  approveRequest,
  newPeriod,
  uid,
  checkState,
  migrateStaffing,
  fillRoster,
  simulateNextPeriod,
  localDate,
  earliestRODate,
  freezeUntil,
  roIsLocked,
  createRequest,
  editRORequest,
  withdrawRORequest,
  recordROReceivedDate,
  weeklyStats,
  paidHours,
} from "./domain.mjs";
const $ = (s) => document.querySelector(s),
  esc = (s) =>
    String(s ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
let mode = localStorage.getItem("lw-mode") || "local",
  user = null,
  view = "Roster",
  search = "",
  filter = "All",
  payWindow = 0,
  syncing = false,
  conflict = null,
  installPrompt = null;
function read(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) || fallback;
  } catch {
    return fallback;
  }
}
let cache = read("lw-" + mode, { state: seed(), version: 0, dirty: false }),
  s = cache.state;
if (mode === "local") {
  s = migrateStaffing(s);
  cache.state = s;
  persist();
}
const date = (p, d) => {
  const x = new Date(p.start + "T12:00:00Z");
  x.setUTCDate(x.getUTCDate() + d);
  return x;
};
const fmt = (d, opt = { month: "short", day: "numeric" }) =>
  new Intl.DateTimeFormat("en", { ...opt, timeZone: "UTC" }).format(d);
function toast(msg) {
  $("#toast").textContent = msg;
  $("#toast").classList.add("show");
  setTimeout(() => $("#toast").classList.remove("show"), 4500);
}
function persist() {
  localStorage.setItem("lw-" + mode, JSON.stringify(cache));
}
function commit(next, action) {
  checkState(next);
  const entry = {
    at: new Date().toISOString(),
    actor: user?.name || "Local manager",
    action,
  };
  next.history = [entry, ...s.history].slice(0, 500);
  cache = { ...cache, state: next, dirty: mode === "shared", action };
  try {
    persist();
  } catch {
    toast("Storage full: export a backup before continuing");
    return;
  }
  s = next;
  render();
  if (mode === "shared") sync();
}
async function api(path, options = {}) {
  const r = await fetch("/api/" + path, {
    ...options,
    headers: { "Content-Type": "application/json" },
  });
  if (!r.headers.get("content-type")?.includes("application/json"))
    throw Error(
      "This hosted copy works locally on your device. Shared sign-in requires the included Node server.",
    );
  const data = await r.json();
  if (!r.ok) {
    const e = Error(data.error || "Request failed");
    e.status = r.status;
    e.data = data;
    throw e;
  }
  return data;
}
async function sync() {
  if (mode !== "shared" || syncing || conflict || !navigator.onLine) return;
  const selectedPeriod = s.active;
  syncing = true;
  try {
    user = await api("me");
    if (cache.dirty) {
      const sent = s;
      const result = await api("state", {
        method: "PUT",
        body: JSON.stringify({
          state: sent,
          version: cache.version,
          action: cache.action,
        }),
      });
      cache =
        s === sent
          ? { ...result, dirty: false }
          : { ...cache, version: result.version, dirty: true };
    } else {
      cache = { ...(await api("state")), dirty: false };
    }
    s = cache.state;
    if (s.periods.some((p) => p.id === selectedPeriod)) {
      s.active = selectedPeriod;
      cache.state = s;
    }
    persist();
    render();
    startLiveUpdates();
  } catch (e) {
    if (e.status === 409) {
      conflict = e.data;
      showConflict();
    } else if (e.status === 401) {
      user = null;
      stopLiveUpdates();
      render();
    } else toast("Changes saved on this device. Sync paused: " + e.message);
  } finally {
    syncing = false;
  }
}
function showConflict() {
  openModal(
    "Resolve a sync conflict",
    `<p>Another person changed the shared roster. Your local changes are preserved. Download them before choosing the server version, or explicitly replace the server with your version.</p><div class="actions"><button type="button" data-export>Download my version</button><button name="server">Use server version</button>${user?.role === "manager" ? '<button name="mine" class="danger">Replace with my version</button>' : ""}</div>`,
  );
  $("[data-export]").onclick = exportJSON;
  $("#form").onsubmit = (e) => {
    e.preventDefault();
    if (e.submitter.name === "server") {
      cache = { ...conflict, dirty: false };
      s = cache.state;
      conflict = null;
      persist();
      $("#modal").close();
      render();
    } else {
      cache.version = conflict.version;
      conflict = null;
      persist();
      $("#modal").close();
      sync();
    }
  };
}
function openModal(title, html, submit) {
  $("#modal").innerHTML =
    `<form id="form"><div class="modal-title"><h2>${esc(title)}</h2><button type="button" id="close" aria-label="Close dialog">×</button></div>${html}</form>`;
  $("#close").onclick = () => $("#modal").close();
  if (submit)
    $("#form").onsubmit = (e) => {
      e.preventDefault();
      try {
        submit(Object.fromEntries(new FormData(e.target)), e);
      } catch (x) {
        toast(x.message);
      }
    };
  $("#modal").showModal();
}
const options = (list, selected) =>
  list
    .map(
      ([v, label]) =>
        `<option value="${esc(v)}" ${v === selected ? "selected" : ""}>${esc(label)}</option>`,
    )
    .join("");
const staffOptions = () =>
  options(
    s.staff.map((n) => [n.id, n.name]),
    user?.staff,
  );
const manager = () => mode === "local" || user?.role === "manager";
function exportJSON() {
  download(
    "schedule-backup.json",
    JSON.stringify({ format: "littleward-1", state: s }, null, 2),
    "application/json",
  );
}
function download(name, body, type) {
  const url = URL.createObjectURL(new Blob([body], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function render() {
  const p = period(s),
    v = validate(s),
    pending = s.requests.filter((r) => r.status === "Pending").length;
  $("#app").innerHTML =
    `<main><div class="app-bar"><strong>Schedule</strong><div class="header-actions"><span class="connection">${!navigator.onLine ? "Offline · saved here" : mode === "local" ? "Saved on this device" : cache.dirty ? "Changes awaiting sync" : user ? "Shared workspace" : "Shared · sign in"}</span><button id="account">${user ? "Account" : "Connect team"}</button><button id="install" ${installPrompt ? "" : "hidden"}>Install app</button></div></div><nav class="sheet-nav">${["Roster", "Requests", "Team", "History", "Settings"].map((x) => `<button data-view="${x}" class="${view === x ? "active" : ""}">${x}${x === "Requests" && pending ? " (" + pending + ")" : ""}</button>`).join("")}</nav><div class="staffing-warning"><strong>${s.settings.weeklyHours ?? 40} regular hours/week minimum</strong> · Overtime: ${v.overtimeTotal}h · At least ${s.settings.minDaysOff ?? 3} days off/week · Maximum ${s.settings.maxConsecutive ?? 3} consecutive workdays · ${s.settings.minRestHours ?? 11}h between shifts · Coverage target: ${s.settings.day} day + ${s.settings.night} night · <span class="shortfall">Unfilled: <strong>${v.days.filter((d) => d.day < s.settings.day || d.night < s.settings.night).length}</strong> days</span>${v.hoursIssues.length ? " · WEEKLY HOURS: " + v.hoursIssues.length + " issues" : ""}${v.restIssues.length ? " · REST: " + v.restIssues.length + " issues" : ""} <button id="review">Settings</button></div>${mode === "shared" && !user ? '<p class="notice">Sign in to sync shared changes. Cached schedules are available offline.</p>' : ""}<div id="content">${view === "Roster" ? roster(p, v) : view === "Requests" ? requests() : view === "Team" ? team() : view === "History" ? history() : settings()}</div></main>`;
  document.querySelectorAll("[data-view]").forEach(
    (b) =>
      (b.onclick = () => {
        view = b.dataset.view;
        render();
      }),
  );
  $("#review").onclick = () => {
    view = "Settings";
    render();
  };
  $("#account").onclick = account;
  $("#install").onclick = () => installPrompt?.prompt();
  bind();
  bindROBoard();
  if ($("#print")) $("#print").onclick = () => window.print();
}
function roster(p, v) {
  const indices = Array.from({ length: p.days }, (_, i) => i),
    payCount = Math.ceil(p.days / 14),
    weekCount = Math.ceil(p.days / 7),
    visible = s.staff.filter((n) =>
      n.name.toLowerCase().includes(search.toLowerCase()),
    ),
    group = (n) =>
      n.group ||
      (Object.entries(p.cells).filter(
        ([key, c]) =>
          key.startsWith(n.id + ":") && s.shifts[c.code]?.coverage === "night",
      ).length >
      Object.entries(p.cells).filter(
        ([key, c]) =>
          key.startsWith(n.id + ":") && s.shifts[c.code]?.coverage === "day",
      ).length
        ? "night"
        : "day");
  const dayClass = (d) =>
    `${d && d % 14 === 0 ? "period-start" : d && d % 7 === 0 ? "week-start" : ""} ${date(p, d).getUTCDay() === 0 ? "sunday" : date(p, d).getUTCDay() === 6 ? "saturday" : ""}`;
  const cols =
    '<colgroup><col class="staff-width"><col span="' +
    p.days +
    '"><col span="' +
    (weekCount + 1) +
    '" class="hours-width"></colgroup>';
  const headers = (label) =>
    `<thead><tr><th rowspan="3" class="section-label">${label}</th>${Array.from({ length: payCount }, (_, i) => `<th colspan="${Math.min(14, p.days - i * 14)}" class="pay-period ${i ? "period-start" : ""}">PAY PERIOD ${i + 1} · ${fmt(date(p, i * 14))} – ${fmt(date(p, Math.min(p.days - 1, i * 14 + 13)))}</th>`).join("")}${Array.from({ length: weekCount }, (_, i) => `<th rowspan="3" class="hours-head ${i === 0 ? "period-start" : ""}">W${i + 1}<br>Paid hours<br><small>${fmt(date(p, i * 7))}–${fmt(date(p, Math.min(p.days - 1, i * 7 + 6)))}</small><small>Regular ${s.settings.weeklyHours ?? 40}</small></th>`).join("")}<th rowspan="3" class="hours-head">Total<br>Hours</th></tr><tr>${indices.map((d) => `<th class="date-head ${dayClass(d)}">${date(p, d).getUTCMonth() + 1}/${date(p, d).getUTCDate()}</th>`).join("")}</tr><tr>${indices.map((d) => `<th class="weekday ${dayClass(d)}">${["S", "M", "T", "W", "Th", "F", "S"][date(p, d).getUTCDay()]}</th>`).join("")}</tr></thead>`;
  const rows = (staff) =>
    staff.length
      ? staff
          .map(
            (n) =>
              `<tr><th class="nurse-name">${esc(n.name)} RN${n.qualified ? " *" : ""}</th>${indices
                .map((d) => {
                  const c = cell(p, n.id, d);
                  return `<td class="${d && d % 14 === 0 ? "period-start" : d && d % 7 === 0 ? "week-start" : ""}"><button class="shift ${s.shifts[c.code].hours ? "working" : c.code === "OFF" ? "off" : "leave"} ${c.charge ? "charge-shift" : ""}" data-cell="${n.id}:${d}" aria-label="${esc(n.name)}, ${fmt(date(p, d))}, ${c.code}${c.charge ? ", charge" : ""}" ${manager() ? "" : "disabled"}>${c.code === "OFF" ? "/" : esc(c.code)}${c.charge ? "<sup>c</sup>" : ""}</button></td>`;
                })
                .join("")}${weeklyStats(s, n, p)
                .map(
                  (w, i) =>
                    `<td class="hours ${i === 0 ? "period-start" : ""} ${w.paidHours < Math.min(s.settings.weeklyHours ?? 40, n.target / 2) || w.paidHours > (s.settings.allowOvertime ? (s.settings.maxWeeklyHours ?? 48) : Math.min(s.settings.weeklyHours ?? 40, n.target / 2)) || w.offDays < (s.settings.minDaysOff ?? 3) ? "hours-error" : ""}" data-week="${n.id}:${i}" title="Week ${w.week}: ${w.hours} worked + ${w.leaveHours} PTO = ${w.paidHours} paid hours, ${w.offDays} days off, longest run ${w.maxConsecutive} days">${w.paidHours}<small>${w.regularHours} reg${w.overtimeHours ? " + " + w.overtimeHours + " OT" : ""}</small><small>${w.offDays} off</small></td>`,
                )
                .join(
                  "",
                )}<td class="hours">${weeklyStats(s, n, p).reduce((sum, w) => sum + w.paidHours, 0)}</td></tr>`,
          )
          .join("")
      : `<tr><td colspan="${1 + p.days + weekCount + 1}">No staff in this section.</td></tr>`;
  const coverageRows = [
    ["Day nurses", "day", s.settings.day],
    ["Night nurses", "night", s.settings.night],
    ["Charge — day / night", "charge", s.settings.charge],
  ]
    .map(
      ([label, key, target]) =>
        `<tr><th>${label}</th>${v.days.map((d, i) => `<td class="${i && i % 14 === 0 ? "period-start" : i && i % 7 === 0 ? "week-start" : ""} ${(key === "charge" ? d.dayCharge >= target && d.nightCharge >= target : d[key] >= target) ? "coverage-ok" : "coverage-bad"}">${key === "charge" ? d.dayCharge + "/" + d.nightCharge : d[key] + "/" + target}</td>`).join("")}<td colspan="${weekCount + 1}"></td></tr>`,
    )
    .join("");
  return `<div class="sheet-controls"><label>Schedule <select id="period" aria-label="Scheduling period">${options(
    s.periods.map((p) => [p.id, `${p.start} · ${p.days} days`]),
    s.active,
  )}</select></label><button id="newperiod" ${manager() ? "" : "disabled"}>New period</button><button id="fill" ${manager() ? "" : "disabled"}>Fill schedule</button><button id="next" ${manager() ? "" : "disabled"}>Simulate next 28 days</button><button id="request">Time off / swap request</button><button id="csv">Export CSV</button><button id="print">Print sheet</button><button id="publish" ${manager() ? "" : "disabled"}>Publish roster</button><input id="search" aria-label="Find a nurse" placeholder="Find a nurse" value="${esc(search)}"></div><section class="paper-sheet"><div class="sheet-title"><h1>PEDIATRIC UNIT NURSING WORK SCHEDULE</h1><p>${fmt(date(p, 0), { month: "long", day: "numeric", year: "numeric" })} to ${fmt(date(p, p.days - 1), { month: "long", day: "numeric", year: "numeric" })}</p><p>${p.days} days · ${payCount} × 14-day pay periods · Sunday–Saturday · 40 regular hours/week + overtime as needed · 3 days off/week · <strong>${p.status.toUpperCase()}</strong></p></div><div class="sheet-help">/: no work · Yellow: charge nurse · c: charge · *: charge qualified</div><div class="table-scroll"><table class="roster paper-grid" aria-label="Day shift schedule">${cols}${headers("DAY SHIFT")}<tbody>${rows(visible.filter((n) => group(n) === "day"))}</tbody></table><table class="roster paper-grid night-section" aria-label="Night shift schedule">${cols}${headers("NIGHT SHIFT")}<tbody>${rows(visible.filter((n) => group(n) === "night"))}</tbody></table><table class="roster paper-grid coverage-table" aria-label="Daily coverage validation">${cols}<tbody>${coverageRows}</tbody></table></div><div class="sheet-notes"><div><strong>SHIFT KEY</strong><p>${Object.entries(
    s.shifts,
  )
    .filter(([code]) => code !== "OFF")
    .map(
      ([code, x]) =>
        `<span><b>${code}</b> = ${x.start ? x.start + "–" + x.end : esc(x.label)}</span>`,
    )
    .join(
      " · ",
    )}</p></div><div class="signatures"><p>Prepared by: ____________________</p><p>Approved by: ____________________</p><p>Date: ____________________</p></div></div></section>`;
}

function requests() {
  return `${roBoard()}<section class="panel"><div class="panel-heading"><div><span class="eyebrow">APPROVAL QUEUE</span><h2>Requests & swaps</h2></div></div><div class="cards">${
    s.requests.filter((r) => r.type !== "R").length
      ? s.requests
          .filter((r) => r.type !== "R")
          .slice()
          .reverse()
          .map(
            (r) =>
              `<article class="request-card"><span class="badge">${esc(r.status)}</span><h3>${esc(s.staff.find((n) => n.id === r.staff)?.name)}</h3><p>${esc(r.type)} · ${r.period === s.active ? "Current period" : esc(s.periods.find((p) => p.id === r.period)?.start)} · Day ${r.day + 1}${r.end > r.day ? "–" + (r.end + 1) : ""}${r.type === "PTO" ? " · " + r.hours + "h PTO" : ""}</p>${r.basis ? `<p>${esc(r.basis)}</p>` : ""}${r.type === "Swap" ? `<p>With ${esc(s.staff.find((n) => n.id === r.other)?.name)} · manager approval records agreement</p>` : ""}${r.status === "Pending" && manager() ? `<div class="actions"><button data-approve="${r.id}" class="primary">Approve</button><button data-decline="${r.id}">Decline</button></div>` : ""}</article>`,
          )
          .join("")
      : '<p class="empty">No requests.</p>'
  }</div></section>${holidayTable()}`;
}
function holidayTable() {
  const year = +period(s).start.slice(0, 4);
  return `<section class="panel holiday-panel"><div class="panel-heading"><h2>Holiday rotation · ${year}</h2></div><div class="table-scroll"><table class="holiday-table"><thead><tr><th>Nurse</th><th>Thanksgiving</th><th>Christmas priority</th><th>Christmas off</th><th></th></tr></thead><tbody>${s.staff
    .map((n) => {
      const h = s.holidayHistory?.find(
          (h) => h.staff === n.id && h.year === year,
        ),
        requests = s.requests.filter(
          (r) =>
            r.staff === n.id &&
            r.period === s.active &&
            r.type === "R" &&
            s.periods.some(
              (p) =>
                p.id === r.period &&
                date(p, r.day).getUTCMonth() === 11 &&
                [24, 25].includes(date(p, r.day).getUTCDate()),
            ),
        );
      return `<tr><th>${esc(n.name)}</th><td>${h ? (h.thanksgivingOff ? "Off" : "Worked") : "Not recorded"}</td><td>${h ? (h.thanksgivingOff ? "Normal" : "Higher") : "—"}</td><td>${
        requests.length
          ? requests
              .map(
                (r) =>
                  `${fmt(
                    date(
                      s.periods.find((p) => p.id === r.period),
                      r.day,
                    ),
                  )} (${esc(r.status)})`,
              )
              .join(", ")
          : "—"
      }</td><td><button data-holiday="${n.id}" ${manager() ? "" : "disabled"}>Edit</button></td></tr>`;
    })
    .join("")}</tbody></table></div></section>`;
}

function team() {
  return `<section class="panel"><div class="panel-heading"><div><h2>Staff and PTO balances</h2></div><button id="addstaff" ${manager() ? "" : "disabled"}>Add staff / relief nurse</button></div><div class="cards">${s.staff
    .map(
      (n) =>
        `<article><div class="person"><span class="avatar">${n.name
          .split(" ")
          .map((x) => x[0])
          .join(
            "",
          )}</span><h3>${esc(n.name)}</h3></div><p>${n.qualified ? "★ Charge qualified" : "Registered nurse"}</p><strong class="balance">${n.pto}<small> hours PTO</small></strong><p>${hours(s, n)} scheduled / ${n.target * Math.ceil(period(s).days / 14)} hours</p><p>${weeklyStats(
          s,
          n,
        )
          .map(
            (w) =>
              `W${w.week}: ${w.paidHours}h${w.overtimeHours ? " (" + w.overtimeHours + " OT)" : ""}, ${w.offDays} off`,
          )
          .join(
            " · ",
          )}</p><button data-staff="${n.id}" ${manager() ? "" : "disabled"}>Edit staff details</button></article>`,
    )
    .join("")}</div></section>`;
}
function history() {
  return `<section class="panel"><div class="panel-heading"><div><span class="eyebrow">AUDIT TRAIL</span><h2>History</h2></div><button id="backup">Export backup</button></div><div class="history">${s.history.length ? s.history.map((h) => `<article><span class="history-dot"></span><div><strong>${esc(h.action)}</strong><p>${esc(h.actor)} · ${esc(new Date(h.at).toLocaleString())}${h.version ? " · v" + h.version : ""}</p></div></article>`).join("") : '<p class="empty">No changes.</p>'}</div></section>`;
}
function settings() {
  return `<section class="panel"><div class="panel-heading"><div><span class="eyebrow">PLANNING RULES</span><h2>Settings</h2></div><button id="addshift" ${manager() ? "" : "disabled"}>Add shift code</button><button id="rules" ${manager() ? "" : "disabled"}>Edit rules</button></div><div class="settings-grid"><article><h3>Coverage & hours</h3><p>${s.settings.day} day nurses · ${s.settings.night} night nurses daily</p><p>${s.settings.charge} charge nurse per ${s.settings.chargeScope} · ${s.settings.chargeConfirmed ? "Confirmed" : "Unconfirmed"}</p><p>${s.settings.planningHours}h planning shifts · ${s.settings.breakMinutes} unpaid minutes per worked shift</p><p>${s.settings.weeklyHours ?? 40} regular hours per week. Overtime ${s.settings.allowOvertime ? "allowed for shortages, up to " + (s.settings.maxWeeklyHours ?? 48) + "h/week" : "disabled"}. Minimum ${s.settings.minDaysOff ?? 3} days off. Maximum ${s.settings.maxConsecutive ?? 3} consecutive workdays.</p></article><article><h3>Offline & shared access</h3><p>${mode === "local" ? "Storage: this browser." : "Storage: shared server and offline cache."}</p><button id="sync">Sync now</button> <button id="backup">Export backup</button> <button id="restore" ${manager() ? "" : "disabled"}>Restore backup</button><p>Sign-out keeps cached data on this device.</p></article></div><div class="notice">Confirm N and e4b times. Coverage is checked across the entire shift, including combined short shifts. Do not enter patient information.</div><div class="shift-catalog">${Object.entries(
    s.shifts,
  )
    .map(
      ([code, x]) =>
        `<button data-shift="${code}" ${manager() && code !== "OFF" ? "" : "disabled"}><strong>${esc(code)}</strong><div>${esc(x.label)}<small>${x.start ? x.start + "–" + x.end : "No worked hours"} · ${paidHours(s, code)} paid hours${x.coverage ? " · " + x.coverage : " "}</small></div><span>${code === "OFF" ? "" : "Edit"}</span></button>`,
    )
    .join("")}</div></section>`;
}
function bind() {
  const on = (id, fn) => {
    if ($(id)) $(id).onclick = fn;
  };
  on("#addshift", () =>
    openModal(
      "Add shift code",
      '<label>Code<input name="code" pattern="[A-Za-z][A-Za-z0-9]{0,15}" required></label><label>Description<input name="label" required></label><div class="form-grid"><label>Start<input name="start" type="time" required></label><label>End<input name="end" type="time" required></label><label>Elapsed hours<input name="hours" type="number" min="0.25" max="24" step="0.25" required></label><label>Unpaid minutes<input name="unpaidMinutes" type="number" min="0" max="120" value="0" required></label></div><label>Coverage group<select name="coverage"><option value="day">Day</option><option value="night">Night</option></select></label><button class="primary">Add code</button>',
      (f) => {
        if (s.shifts[f.code]) throw Error("Code already exists");
        const next = copy(s);
        next.shifts[f.code] = {
          label: f.label,
          start: f.start,
          end: f.end,
          hours: +f.hours,
          unpaidMinutes: +f.unpaidMinutes,
          coverage: f.coverage,
          userDefined: true,
        };
        commit(next, "Added shift code " + f.code);
        $("#modal").close();
      },
    ),
  );
  on("#next", () => {
    payWindow = 0;
    const next = simulateNextPeriod(s);
    commit(next, "Simulated next 28 days");
  });
  on("#fill", () => {
    commit(fillRoster(s), "Filled schedule");
  });
  document.querySelectorAll("[data-holiday]").forEach(
    (b) =>
      (b.onclick = () => {
        const id = b.dataset.holiday,
          year = +period(s).start.slice(0, 4),
          h = s.holidayHistory?.find((h) => h.staff === id && h.year === year);
        openModal(
          "Holiday history",
          `<p>${esc(s.staff.find((n) => n.id === id).name)} · ${year}</p><label>Thanksgiving<select name="off">${options(
            [
              ["worked", "Worked"],
              ["off", "Off"],
              ["unknown", "Not recorded"],
            ],
            h ? (h.thanksgivingOff ? "off" : "worked") : "unknown",
          )}</select></label><button class="primary">Save</button>`,
          (f) => {
            const next = copy(s);
            next.holidayHistory = (next.holidayHistory || []).filter(
              (h) => !(h.staff === id && h.year === year),
            );
            if (f.off !== "unknown")
              next.holidayHistory.push({
                staff: id,
                year,
                thanksgivingOff: f.off === "off",
              });
            commit(next, "Updated holiday history");
            $("#modal").close();
          },
        );
      }),
  );
  on("#addstaff", () =>
    openModal(
      "Add staff or relief nurse",
      '<label>Fictional display name<input name="name" maxlength="100" required></label><label>Target per 14-day pay period<input name="target" type="number" value="80" min="0" max="500" step="0.25" required></label><label class="check"><input name="qualified" type="checkbox"> Charge qualified</label><label>Sheet section<select name="group"><option value="day">Day shift</option><option value="night">Night shift</option></select></label><button class="primary">Add staff member</button>',
      (f) => {
        const next = copy(s);
        next.staff.push({
          id: uid(),
          name: f.name,
          target: +f.target,
          pto: 0,
          qualified: !!f.qualified,
          group: f.group || "day",
        });
        for (const p of next.periods) p.status = "Draft";
        commit(next, "Added staff member " + f.name);
        $("#modal").close();
      },
    ),
  );
  on("#restore", () =>
    openModal(
      "Restore a roster backup",
      '<p>This replaces the current workspace. Export a backup first. In shared mode this is a version-checked manager change.</p><label>Backup JSON file<input id="restorefile" type="file" accept="application/json,.json" required></label><button class="danger">Restore selected backup</button>',
      async () => {
        try {
          const f = $("#restorefile").files[0];
          const doc = JSON.parse(await f.text());
          if (doc.format !== "littleward-1")
            throw Error("Invalid schedule backup");
          checkState(doc.state);
          payWindow = 0;
          commit(doc.state, "Restored workspace backup");
          $("#modal").close();
        } catch (e) {
          toast(e.message);
        }
      },
    ),
  );
  on("#newperiod", () =>
    openModal(
      "Create a scheduling period",
      `<label>Start date (Sunday)<input name="start" type="date" required></label><label>Days<input name="days" type="number" min="1" max="42" value="28" required></label><p>Default: 28 days = two 14-day pay periods, 80h each.</p><label class="check"><input name="duplicate" type="checkbox"> Copy current working shifts instead of filling schedule</label><button class="primary">Create period</button>`,
      (f) => {
        payWindow = 0;
        commit(
          f.duplicate
            ? newPeriod(s, f.start, +f.days, true)
            : fillRoster(newPeriod(s, f.start, +f.days, false), false),
          "Created period " + f.start,
        );
        $("#modal").close();
      },
    ),
  );
  if ($("#paywindow"))
    $("#paywindow").onchange = (e) => {
      payWindow = +e.target.value;
      render();
    };
  if ($("#period"))
    $("#period").onchange = (e) => {
      s = copy(s);
      s.active = e.target.value;
      payWindow = 0;
      cache.state = s;
      persist();
      render();
    };
  if ($("#search"))
    $("#search").oninput = (e) => {
      const pos = e.target.selectionStart;
      search = e.target.value;
      render();
      $("#search").focus();
      $("#search").setSelectionRange(pos, pos);
    };
  document.querySelectorAll("[data-filter]").forEach(
    (b) =>
      (b.onclick = () => {
        filter = b.dataset.filter;
        render();
      }),
  );
  document.querySelectorAll("[data-cell]").forEach(
    (b) =>
      (b.onclick = () => {
        const [id, d] = b.dataset.cell.split(":"),
          c = cell(period(s), id, +d);
        openModal(
          "Edit shift · " + s.staff.find((n) => n.id === id).name,
          `<p>${fmt(date(period(s), +d))}</p><label>Shift<select name="code">${options(
            Object.entries(s.shifts).map(([k, v]) => [
              k,
              `${k === "OFF" ? "/" : k} · ${v.label}${v.start ? " " + v.start + "–" + v.end : ""}`,
            ]),
            c.code,
          )}</select></label><label class="check"><input name="charge" type="checkbox" ${c.charge ? "checked" : ""}> Assign as charge nurse</label><button class="primary">Save assignment</button>`,
          (f) => {
            commit(
              editCell(s, id, +d, f.code, !!f.charge),
              `Assigned ${f.code} to ${s.staff.find((n) => n.id === id).name}, day ${+d + 1}`,
            );
            $("#modal").close();
          },
        );
      }),
  );
  on("#publish", () => {
    const v = validate(s);
    if (!v.safe) {
      openModal(
        "Roster cannot be published yet",
        `<p>${v.days.filter((d) => d.day < s.settings.day || d.night < s.settings.night).length} understaffed days; ${v.hoursIssues.length} weekly hours issues; ${v.restIssues.length} rest issues. Check charge coverage.</p><button type="button" id="closecheck">Return to draft</button>`,
      );
      $("#closecheck").onclick = () => $("#modal").close();
      return;
    }
    const next = copy(s);
    period(next).status = "Published";
    commit(next, "Published roster");
  });
  on("#request", requestForm);
  on("#backup", exportJSON);
  on("#sync", () => {
    if (mode === "local") toast("Connect team to enable server sync");
    else sync();
  });
  on("#csv", () => {
    const p = period(s),
      rows = [
        [
          "Staff",
          ...Array.from({ length: p.days }, (_, d) =>
            date(p, d).toISOString().slice(0, 10),
          ),
          "Hours",
        ],
        ...s.staff.map((n) => [
          n.name,
          ...Array.from({ length: p.days }, (_, d) => {
            const c = cell(p, n.id, d);
            return c.code + (c.charge ? " (charge)" : "");
          }),
          hours(s, n),
        ]),
      ];
    download(
      "schedule.csv",
      rows
        .map((row) =>
          row.map((x) => '"' + String(x).replaceAll('"', '""') + '"').join(","),
        )
        .join("\r\n"),
      "text/csv",
    );
  });
  document.querySelectorAll("[data-approve],[data-decline]").forEach(
    (b) =>
      (b.onclick = () => {
        try {
          commit(
            approveRequest(
              s,
              b.dataset.approve || b.dataset.decline,
              !!b.dataset.approve,
            ),
            `${b.dataset.approve ? "Approved" : "Declined"} request`,
          );
        } catch (e) {
          toast(e.message);
        }
      }),
  );
  document.querySelectorAll("[data-staff]").forEach(
    (b) =>
      (b.onclick = () => {
        const n = s.staff.find((n) => n.id === b.dataset.staff);
        openModal(
          "Staff details",
          `<label>Name<input name="name" value="${esc(n.name)}" maxlength="100" required></label><label>Target hours per 14-day pay period<input name="target" type="number" min="0" max="500" step="0.25" value="${n.target}" required></label><label>Available PTO hours<input name="pto" type="number" min="0" max="5000" step="0.25" value="${n.pto}" required></label><label class="check"><input name="qualified" type="checkbox" ${n.qualified ? "checked" : ""}> Charge qualified</label><label>Sheet section<select name="group">${options(
            [
              ["day", "Day shift"],
              ["night", "Night shift"],
            ],
            n.group || "day",
          )}</select></label><button class="primary">Save staff details</button>`,
          (f) => {
            const next = copy(s),
              x = next.staff.find((x) => x.id === n.id);
            Object.assign(x, {
              name: f.name,
              target: +f.target,
              pto: +f.pto,
              qualified: !!f.qualified,
            });
            if (!x.qualified)
              for (const p of next.periods)
                for (const [key, c] of Object.entries(p.cells))
                  if (key.startsWith(x.id + ":")) c.charge = false;
            for (const p of next.periods) p.status = "Draft";
            commit(next, "Updated staff details for " + x.name);
            $("#modal").close();
          },
        );
      }),
  );
  on("#rules", () =>
    openModal(
      "Planning rules",
      `<div class="form-grid">${[
        ["day", "Day nurses"],
        ["night", "Night nurses"],
        ["charge", "Charge nurses"],
        ["planningHours", "Planning shift hours"],
        ["breakMinutes", "Default unpaid minutes / shift"],
        ["weeklyHours", "Regular hours per week (minimum)"],
        ["maxWeeklyHours", "Maximum hours with overtime"],
        ["minRestHours", "Minimum hours between shifts"],
        ["minDaysOff", "Minimum days off / week"],
        ["maxConsecutive", "Maximum consecutive workdays"],
      ]
        .map(
          ([k, label]) =>
            `<label>${label}<input type="number" name="${k}" min="0" max="100" step="0.25" value="${s.settings[k]}" required></label>`,
        )
        .join("")}</div><label>Charge scope<select name="chargeScope">${options(
        [
          ["shift", "Per shift (days and nights)"],
          ["period", "Distinct charge staff per period"],
        ],
        s.settings.chargeScope,
      )}</select></label><label class="check"><input name="confirmed" type="checkbox" ${s.settings.chargeConfirmed ? "checked" : ""}> Charge rule confirmed</label><label class="check"><input name="allowOvertime" type="checkbox" ${s.settings.allowOvertime ? "checked" : ""}> Allow overtime when coverage is short</label><button class="primary">Save planning rules</button>`,
      (f) => {
        const next = copy(s);
        for (const k of [
          "day",
          "night",
          "charge",
          "planningHours",
          "breakMinutes",
          "weeklyHours",
          "maxWeeklyHours",
          "minRestHours",
          "minDaysOff",
          "maxConsecutive",
        ])
          next.settings[k] = +f[k];
        next.settings.allowOvertime = !!f.allowOvertime;
        next.settings.chargeScope = f.chargeScope;
        next.settings.chargeConfirmed = !!f.confirmed;
        for (const p of next.periods) p.status = "Draft";
        commit(next, "Updated planning rules");
        $("#modal").close();
      },
    ),
  );
  document.querySelectorAll("[data-shift]").forEach(
    (b) =>
      (b.onclick = () => {
        const code = b.dataset.shift,
          x = s.shifts[code];
        openModal(
          "Configure " + code,
          `<label>Description<input name="label" value="${esc(x.label)}" required></label><div class="form-grid"><label>Start<input name="start" type="time" value="${x.start || ""}"></label><label>End<input name="end" type="time" value="${x.end || ""}"></label><label>Elapsed shift hours<input name="hours" type="number" min="0" max="24" step="0.25" value="${x.hours}" required></label><label>Unpaid minutes<input name="unpaidMinutes" type="number" min="0" max="120" value="${x.unpaidMinutes ?? s.settings.breakMinutes}" required></label></div><label>Coverage group<select name="coverage">${options(
            [
              ["", "No coverage"],
              ["day", "Day"],
              ["night", "Night"],
            ],
            x.coverage || "",
          )}</select></label><p>Exact code is preserved. Hours can reflect your local payroll policy.</p><button class="primary">Save shift</button>`,
          (f) => {
            const next = copy(s);
            next.shifts[code] = {
              label: f.label,
              hours: +f.hours,
              unpaidMinutes: +f.unpaidMinutes,
              ...(f.start ? { start: f.start } : {}),
              ...(f.end ? { end: f.end } : {}),
              ...(f.coverage ? { coverage: f.coverage } : {}),
            };
            for (const p of next.periods) {
              p.status = "Draft";
              if (!f.coverage)
                for (const c of Object.values(p.cells))
                  if (c.code === code) c.charge = false;
            }
            commit(next, "Configured shift " + code);
            $("#modal").close();
          },
        );
      }),
  );
}
function requestRange(r) {
  const p = s.periods.find((p) => p.id === r.period);
  if (!p) return "";
  const from = date(p, r.day).toISOString().slice(0, 10),
    to = date(p, r.end ?? r.day)
      .toISOString()
      .slice(0, 10);
  return from === to ? from : from + " – " + to;
}
function roBoard() {
  const rows = s.requests
    .filter((r) => r.type === "R")
    .slice()
    .sort((a, b) =>
      (a.modifiedAt || a.submittedAt || "9999").localeCompare(
        b.modifiedAt || b.submittedAt || "9999",
      ),
    );
  return `<section class="panel ro-board"><div class="panel-heading"><h2>Team RO board</h2><button id="request" class="primary">New request</button></div><p class="notice">RO: at least ${s.settings.roNoticeMonths ?? 1} calendar month in advance. Earliest new date: <strong>${earliestRODate(s)}</strong>. Changes through <strong>${freezeUntil()}</strong> are locked.</p><p class="inset">${mode === "shared" ? "Visible to all signed-in nurses." : "Device-only draft. Sign in to the local team server to share requests."}</p><div class="table-scroll"><table class="ro-table"><thead><tr><th>Nurse</th><th>Requested dates</th><th>Received</th><th>Status</th><th>Changes</th></tr></thead><tbody>${
    rows
      .map((r) => {
        const mine = manager() || user?.staff === r.staff,
          open = !roIsLocked(s, r),
          editable = mine && r.status === "Pending" && open;
        return `<tr data-ro="${r.id}"><th>${esc(s.staff.find((n) => n.id === r.staff)?.name)}</th><td>${esc(requestRange(r))}</td><td>${r.submittedAt ? localDate(r.submittedAt) : "Not recorded"}${r.modifiedAt ? `<small>Updated ${localDate(r.modifiedAt)}</small>` : ""}</td><td>${esc(r.status)}</td><td>${editable ? `<button data-edit-ro="${r.id}">Edit</button> <button data-withdraw-ro="${r.id}">Withdraw</button>` : open ? "Read only" : "Locked · next 29 days"}${manager() && !r.submittedAt ? ` <button data-received-ro="${r.id}">Record received date</button>` : ""}${manager() && r.status === "Pending" ? ` <button data-approve="${r.id}">Approve</button> <button data-decline="${r.id}">Decline</button>` : ""}</td></tr>`;
      })
      .join("") || '<tr><td colspan="5">No RO requests.</td></tr>'
  }</tbody></table></div></section>`;
}
function roDateEditor(id) {
  const r = s.requests.find((r) => r.id === id),
    p = s.periods.find((p) => p.id === r.period);
  openModal(
    "Edit RO request",
    `<label>Schedule<select name="period">${options(
      s.periods.map((p) => [p.id, p.start + " · " + p.days + " days"]),
      r.period,
    )}</select></label><div class="form-grid"><label>From date<input name="startDate" type="date" value="${date(p, r.day).toISOString().slice(0, 10)}" required></label><label>Through date<input name="endDate" type="date" value="${date(p, r.end).toISOString().slice(0, 10)}" required></label></div><p>Changing dates restarts the notice period. Dates in the next 29 days are locked.</p><button class="primary">Save RO dates</button>`,
    (f) => {
      const target = s.periods.find((p) => p.id === f.period),
        from = Math.round(
          (Date.parse(f.startDate) - Date.parse(target.start)) / 86400000,
        ),
        to = Math.round(
          (Date.parse(f.endDate) - Date.parse(target.start)) / 86400000,
        );
      commit(
        editRORequest(
          s,
          id,
          { period: target.id, day: from, end: to },
          user || { role: "manager" },
        ),
        "Changed RO dates",
      );
      $("#modal").close();
    },
  );
}
function bindROBoard() {
  document
    .querySelectorAll("[data-edit-ro]")
    .forEach((b) => (b.onclick = () => roDateEditor(b.dataset.editRo)));
  document.querySelectorAll("[data-withdraw-ro]").forEach(
    (b) =>
      (b.onclick = () => {
        try {
          commit(
            withdrawRORequest(
              s,
              b.dataset.withdrawRo,
              user || { role: "manager" },
            ),
            "Withdrew RO request",
          );
        } catch (e) {
          toast(e.message);
        }
      }),
  );
  document.querySelectorAll("[data-received-ro]").forEach(
    (b) =>
      (b.onclick = () =>
        openModal(
          "Record original received date",
          `<label>Original received date<input name="received" type="date" max="${localDate()}" required></label><button class="primary">Record date</button>`,
          (f) => {
            commit(
              recordROReceivedDate(s, b.dataset.receivedRo, f.received),
              "Recorded RO received date " + f.received,
            );
            $("#modal").close();
          },
        )),
  );
}
function requestForm() {
  const p = period(s),
    first = earliestRODate(s),
    last = date(p, p.days - 1)
      .toISOString()
      .slice(0, 10),
    initial = first > p.start ? first : p.start;
  openModal(
    "Time off or shift swap",
    `<label>Team member<select name="staff" ${user?.role === "nurse" ? "disabled" : ""}>${staffOptions()}</select></label><label>Schedule<select name="period">${options(
      s.periods.map((p) => [p.id, p.start + " · " + p.days + " days"]),
      p.id,
    )}</select></label><label>Request type<select name="type">${options([
      ["R", "RO / R · Requested off"],
      ["PTO", "Vacation / PTO"],
      ["HO", "HO · Holiday off"],
      ["ML", "ML · Maternity leave"],
      ["CL", "CL · Compassionate leave"],
      ["Swap", "Swap shifts on one date"],
    ])}</select></label><p id="noticehint">RO: one calendar month in advance. Earliest: ${first}.</p><div class="form-grid"><label>From date<input name="startDate" type="date" min="${initial}" max="${last}" value="${initial <= last ? initial : ""}" required></label><label>Through date<input name="endDate" type="date" min="${initial}" max="${last}" value="${initial <= last ? initial : ""}" required></label><label>PTO debit hours (PTO only)<input name="hours" type="number" value="8" min="0.25" max="1000" step="0.25" required></label></div><label>Swap with (swap only)<select name="other">${staffOptions()}</select></label><p>Requests are visible on the team board after submission. Manager approval is required before the roster changes.</p><button class="primary">Submit request</button>`,
    (f) => {
      const target = s.periods.find((p) => p.id === f.period),
        day = Math.round(
          (Date.parse(f.startDate) - Date.parse(target.start)) / 86400000,
        ),
        end = Math.round(
          (Date.parse(f.endDate) - Date.parse(target.start)) / 86400000,
        ),
        id = user?.role === "nurse" ? user.staff : f.staff;
      if (end < day) throw Error("End date must follow start date");
      if (f.type === "Swap" && id === f.other)
        throw Error("Choose a different nurse");
      if (
        user?.role === "nurse" &&
        f.type === "Swap" &&
        f.startDate <= freezeUntil()
      )
        throw Error("Schedule changes are locked within the next 29 days");
      commit(
        createRequest(s, {
          staff: id,
          period: target.id,
          type: f.type,
          day,
          end,
          hours: +f.hours,
          other: f.other,
        }),
        "Submitted " + (f.type === "R" ? "RO" : f.type) + " request",
      );
      $("#modal").close();
    },
  );
  const setDates = () => {
    const form = $("#form"),
      target = s.periods.find((p) => p.id === form.elements.period.value),
      type = form.elements.type.value,
      deadline =
        type === "R"
          ? earliestRODate(s)
          : type === "Swap" && user?.role === "nurse"
            ? earliestRODate(s)
            : target.start,
      min = deadline > target.start ? deadline : target.start,
      max = date(target, target.days - 1)
        .toISOString()
        .slice(0, 10);
    for (const key of ["startDate", "endDate"]) {
      const input = form.elements[key];
      input.min = min;
      input.max = max;
      input.value = min <= max ? min : "";
    }
    $("#noticehint").textContent =
      type === "R"
        ? `RO needs at least ${s.settings.roNoticeMonths ?? 1} calendar month of notice. Earliest: ${deadline}.${min > max ? " Select a later schedule." : ""}`
        : type === "Swap" && user?.role === "nurse"
          ? `Changes through ${freezeUntil()} are locked.`
          : "Manager approval required.";
  };
  $("#form").elements.type.onchange = setDates;
  $("#form").elements.period.onchange = setDates;
  setDates();
}
let liveEvents = null;
function startLiveUpdates() {
  if (mode !== "shared" || !user || liveEvents) return;
  liveEvents = new EventSource("/api/events");
  liveEvents.onmessage = () => {
    if (!$("#modal").open) sync();
  };
  liveEvents.onerror = () => {};
}
function stopLiveUpdates() {
  liveEvents?.close();
  liveEvents = null;
}
function setupLocalAccount() {
  openModal(
    "Create local manager account",
    '<label>Manager username<input value="manager" disabled></label><label>Password<input name="password" type="password" minlength="12" autocomplete="new-password" required></label><label>Confirm password<input name="confirm" type="password" minlength="12" autocomplete="new-password" required></label><button class="primary">Create account</button>',
    async (f) => {
      try {
        if (f.password !== f.confirm) throw Error("Passwords do not match");
        await api("setup", {
          method: "POST",
          body: JSON.stringify({ password: f.password }),
        });
        user = await api("login", {
          method: "POST",
          body: JSON.stringify({ username: "manager", password: f.password }),
        });
        mode = "shared";
        localStorage.setItem("lw-mode", mode);
        cache = read("lw-shared", { state: seed(), version: 0, dirty: false });
        s = cache.state;
        $("#modal").close();
        await sync();
        startLiveUpdates();
      } catch (e) {
        toast(e.message);
      }
    },
  );
}

async function account() {
  try {
    const status = await api("setup-status");
    if (status.required) {
      if (status.canSetup) {
        setupLocalAccount();
        return;
      }
      throw Error("Manager must complete setup on the server computer");
    }
  } catch (e) {
    if (e.message.includes("Manager must")) {
      toast(e.message);
      return;
    }
  }
  openModal(
    "Team connection",
    `<p>Current mode: <strong>${mode}</strong>${user ? " · " + esc(user.name) : ""}</p>${!user ? '<label>Username<input name="username" autocomplete="username" required></label><label>Password<input name="password" type="password" autocomplete="current-password" required></label><button class="primary">Sign in to shared workspace</button>' : '<button type="button" id="logout">Sign out</button>'}<div class="actions"><button type="button" id="local">Use local workspace</button>${user?.role === "manager" ? '<button type="button" id="adduser">Add nurse login</button>' : ""}</div>`,
    async (f) => {
      try {
        const account = await api("login", {
          method: "POST",
          body: JSON.stringify(f),
        });
        mode = "shared";
        localStorage.setItem("lw-mode", mode);
        cache = read("lw-shared", { state: seed(), version: 0, dirty: false });
        s = cache.state;
        user = account;
        $("#modal").close();
        await sync();
        render();
      } catch (e) {
        toast(e.message);
      }
    },
  );
  $("#local").onclick = () => {
    stopLiveUpdates();
    mode = "local";
    user = null;
    conflict = null;
    localStorage.setItem("lw-mode", mode);
    cache = read("lw-local", { state: seed(), version: 0, dirty: false });
    s = migrateStaffing(cache.state);
    cache.state = s;
    persist();
    $("#modal").close();
    render();
  };
  if ($("#logout"))
    $("#logout").onclick = async () => {
      stopLiveUpdates();
      await api("logout", { method: "POST" });
      user = null;
      $("#modal").close();
      render();
    };
  if ($("#adduser"))
    $("#adduser").onclick = () =>
      openModal(
        "Create nurse access",
        `<label>Staff<select name="staff">${staffOptions()}</select></label><label>Username<input name="username" required minlength="3"></label><label>Password<input name="password" type="password" required minlength="12" autocomplete="new-password"></label><p>Nurses can read the roster and submit their own requests. Managers control assignments and approvals.</p><button class="primary">Create login</button>`,
        async (f) => {
          try {
            await api("users", { method: "POST", body: JSON.stringify(f) });
            $("#modal").close();
            toast("Nurse login created");
          } catch (e) {
            toast(e.message);
          }
        },
      );
}
window.addEventListener("online", () => {
  render();
  sync();
});
window.addEventListener("offline", render);
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  installPrompt = e;
  render();
});
window.addEventListener("storage", (e) => {
  if (e.key === "lw-" + mode) {
    cache = read(e.key, cache);
    s = cache.state;
    render();
  }
});
if ("serviceWorker" in navigator)
  navigator.serviceWorker
    .register("./sw.js")
    .then((reg) => {
      reg.update();
      reg.addEventListener("updatefound", () => {
        const w = reg.installing;
        w?.addEventListener("statechange", () => {
          if (w.state === "installed" && navigator.serviceWorker.controller)
            toast("Update ready. Close and reopen the app.");
        });
      });
    })
    .catch(() => {});
render();
fetch("/api/setup-status")
  .then((r) => (r.ok ? r.json() : null))
  .then((status) => {
    if (status?.required && status.canSetup && !$("#modal").open)
      setupLocalAccount();
  })
  .catch(() => {});
if (mode === "shared") sync();
setInterval(() => {
  if (document.visibilityState === "visible" && !$("#modal").open) sync();
}, 10000);
