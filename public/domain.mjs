export const copy = (x) => structuredClone(x);
export const uid = () => crypto.randomUUID();
export const period = (s) => s.periods.find((p) => p.id === s.active);
export const cell = (p, id, day) =>
  p.cells[`${id}:${day}`] || { code: "OFF", charge: false };
export function seed(randomSeed = randomNumberSeed()) {
  const shifts = {
    OFF: { label: "No work", hours: 0 },
    R: { label: "Requested off", hours: 0 },
    HO: { label: "Holiday off", hours: 0 },
    D: {
      label: "Long day",
      start: "07:00",
      end: "19:30",
      hours: 12.5,
      coverage: "day",
    },
    d: { label: "Early day", start: "07:00", end: "15:30", hours: 8.5 },
    e: { label: "Evening", start: "11:00", end: "19:00", hours: 8 },
    e4: { label: "Short early", start: "11:00", end: "15:15", hours: 4.25 },
    E4: { label: "Short late", start: "15:00", end: "19:15", hours: 4.25 },
    e4b: {
      label: "Late (conflicting source; confirm)",
      start: "15:00",
      end: "19:30",
      hours: 4.5,
    },
    N: {
      label: "Night (added; confirm times)",
      start: "19:00",
      end: "07:30",
      hours: 12.5,
      coverage: "night",
    },
    ML: { label: "Maternity leave", hours: 0 },
    CL: { label: "Compassionate leave", hours: 0 },
    PTO: { label: "Vacation / PTO", hours: 0 },
  };
  const names = [
    "Amelia Brooks",
    "Noah Bennett",
    "Isla Morgan",
    "Ethan Clarke",
    "Maya Sullivan",
    "Oliver Hayes",
    "Zoe Parker",
    "Liam Foster",
  ];
  const staff = names.map((name, i) => ({
    id: `n${i + 1}`,
    group: i % 2 ? "night" : "day",
    name,
    qualified: [0, 1, 6, 7].includes(i),
    pto: 80,
    target: 80,
  }));
  const p = {
    id: "p1",
    start: "2026-12-06",
    days: 28,
    status: "Draft",
    cells: {},
  };
  staff.forEach((n, i) => {
    for (let d = 0; d < 28; d++) {
      if ((Math.floor(i / 2) + d) % 2 === 0)
        p.cells[`${n.id}:${d}`] = {
          code: i % 2 ? "N" : "D",
          charge: n.qualified,
        };
    }
  });
  const initial = {
    schema: 1,
    weeklyRevision: 1,
    overtimeCoverRevision: 1,
    clockRevision: 1,
    calendarRevision: 1,
    staffingRevision: 2,
    overtimeRevision: 1,
    patternRevision: 1,
    active: p.id,
    staff,
    shifts,
    periods: [p],
    requests: [],
    history: [],
    settings: {
      day: 2,
      night: 2,
      allowOvertime: true,
      maxWeeklyHours: 48,
      minRestHours: 11,
      weeklyHours: 40,
      weekStartsOn: 0,
      roNoticeMonths: 1,
      minDaysOff: 3,
      maxConsecutive: 3,
      charge: 1,
      chargeScope: "shift",
      chargeConfirmed: true,
      planningHours: 12,
      breakMinutes: 30,
    },
  };
  initial.holidayHistory = exampleHolidayHistory(initial);
  return fillRoster(initial, false, true, randomSeed);
}

export function migrateStaffing(state) {
  if (state.staffingRevision === 2) return migrateOvertime(state);
  const s = copy(state),
    removed = s.staff.find((n) => n.id === "n9");
  const legacyQualification =
    s.staff.length === 9 &&
    s.staff.every(
      (n, i) =>
        n.id === `n${i + 1}` && n.qualified === [0, 1, 4, 6].includes(i),
    );
  const unchangedPeriods = legacyQualification
    ? s.periods.filter((p) => {
        const expected = {};
        for (let i = 0; i < 9; i++)
          for (let day = 0; day < p.days; day++)
            if ((day + i) % 7 < 5)
              expected[`n${i + 1}:${day}`] = {
                code: i % 2 ? "N" : "D",
                charge: [0, 1, 4, 6].includes(i),
              };
        return (
          Object.keys(p.cells).length === Object.keys(expected).length &&
          Object.entries(expected).every(
            ([key, c]) =>
              p.cells[key]?.code === c.code &&
              !!p.cells[key]?.charge === c.charge,
          )
        );
      })
    : [];
  if (removed) {
    const archive = {
      staff: removed,
      assignments: {},
      requests: s.requests.filter(
        (r) =>
          r.staff === removed.id ||
          (r.type === "Swap" && r.other === removed.id),
      ),
    };
    for (const p of s.periods) {
      archive.assignments[p.id] = {};
      for (const [key, c] of Object.entries(p.cells))
        if (key.startsWith(removed.id + ":")) {
          archive.assignments[p.id][key] = c;
          delete p.cells[key];
        }
    }
    s.archivedStaff = [...(s.archivedStaff || []), archive];
    s.staff = s.staff.filter((n) => n.id !== removed.id);
    s.requests = s.requests.filter(
      (r) =>
        r.staff !== removed.id &&
        !(r.type === "Swap" && r.other === removed.id),
    );
  }
  if (unchangedPeriods.length) {
    s.previousSchedules = [
      ...(s.previousSchedules || []),
      ...state.periods
        .filter((p) => unchangedPeriods.some((old) => old.id === p.id))
        .map(copy),
    ];
    for (const [i, n] of s.staff.entries())
      if ([0, 1, 6, 7].includes(i)) n.qualified = true;
    for (const p of unchangedPeriods) {
      p.cells = {};
      s.staff.forEach((n, i) => {
        for (let day = 0; day < p.days; day++)
          if ((Math.floor(i / 2) + day) % 2 === 0)
            p.cells[`${n.id}:${day}`] = {
              code: i % 2 ? "N" : "D",
              charge: [0, 1, 6, 7].includes(i),
            };
      });
    }
  }
  s.settings.day = 2;
  s.settings.night = 2;
  s.settings.allowOvertime = false;
  s.overtimeRevision = 1;
  s.staffingRevision = 2;
  for (const p of s.periods) p.status = "Draft";
  return migratePattern(s);
}
function migrateOvertime(state) {
  if (state.overtimeRevision === 1) return migratePattern(state);
  const s = copy(state);
  s.settings.allowOvertime = false;
  s.overtimeRevision = 1;
  return s;
}
export function hours(s, n, p = period(s), from = 0, to = p.days) {
  let total = 0;
  for (let d = from; d < to; d++) {
    total += paidHours(s, cell(p, n.id, d).code);
  }
  return Math.round(total * 100) / 100;
}
export function validate(s) {
  const p = period(s),
    available = s.staff.reduce(
      (a, n) => a + n.target * Math.ceil(p.days / 14),
      0,
    ),
    required =
      p.days * (s.settings.day + s.settings.night) * s.settings.planningHours,
    days = [];
  for (let d = 0; d < p.days; d++) {
    const result = {
      day: 0,
      night: 0,
      dayCharge: 0,
      nightCharge: 0,
      invalid: [],
    };
    result.day = minimumCoverage(s, p, d, "day");
    result.night = minimumCoverage(s, p, d, "night");
    result.dayCharge = minimumCoverage(s, p, d, "day", true);
    result.nightCharge = minimumCoverage(s, p, d, "night", true);
    for (const n of s.staff) {
      const c = cell(p, n.id, d),
        sh = s.shifts[c.code];
      if (c.charge && (!n.qualified || !sh?.coverage || !sh.hours))
        result.invalid.push(n.name);
    }
    days.push(result);
  }
  const designated = new Set(
    Object.entries(p.cells)
      .filter(([, c]) => c.charge)
      .map(([k]) => k.split(":")[0]),
  ).size;
  const chargeOK =
    s.settings.chargeScope === "period"
      ? designated >= s.settings.charge
      : days.every(
          (d) =>
            d.dayCharge >= s.settings.charge &&
            d.nightCharge >= s.settings.charge,
        );
  const hoursIssues = [],
    restIssues = [];
  for (const n of s.staff)
    for (const week of weeklyStats(s, n, p)) {
      const target = Math.min(s.settings.weeklyHours ?? 40, n.target / 2);
      if (
        week.paidHours < target - 0.001 ||
        week.paidHours >
          (s.settings.allowOvertime
            ? (s.settings.maxWeeklyHours ?? 48)
            : target) +
            0.001
      )
        hoursIssues.push({ staff: n.id, ...week, target });
      if (
        week.offDays < (s.settings.minDaysOff ?? 3) ||
        week.maxConsecutive > (s.settings.maxConsecutive ?? 3)
      )
        restIssues.push({ staff: n.id, ...week });
    }
  for (const n of s.staff)
    for (let day = 0; day < p.days; day++) {
      const c = cell(p, n.id, day),
        sh = s.shifts[c.code];
      if (sh?.hours && !safeDutyChange(s, p, n, day, c.code))
        restIssues.push({
          staff: n.id,
          day,
          reason: "Insufficient time between shifts",
        });
    }
  return {
    hoursIssues,
    restIssues,
    available,
    required,
    gap: Math.max(0, required - available),
    overtimeTotal: s.staff.reduce(
      (sum, n) =>
        sum + weeklyStats(s, n, p).reduce((a, w) => a + w.overtimeHours, 0),
      0,
    ),
    days,
    chargeOK,
    designated,
    unmet: s.staff.filter((n) =>
      hoursIssues.some((issue) => issue.staff === n.id),
    ),
    safe:
      !hoursIssues.length &&
      !restIssues.length &&
      days.every(
        (d) =>
          d.day >= s.settings.day &&
          d.night >= s.settings.night &&
          !d.invalid.length,
      ) &&
      chargeOK &&
      s.settings.chargeConfirmed,
  };
}
export function editCell(state, id, day, code, charge = false) {
  if (code === "/") code = "OFF";
  if (state.shifts[code] && !state.shifts[code].hours) charge = false;
  const s = copy(state),
    p = period(s),
    n = s.staff.find((n) => n.id === id);
  if (
    !n ||
    !Number.isInteger(day) ||
    day < 0 ||
    day >= p.days ||
    !s.shifts[code]
  )
    throw Error("Invalid roster assignment");
  if (charge && (!n.qualified || !s.shifts[code].coverage))
    throw Error("Charge requires a qualified nurse on a full shift");
  const approved = s.requests.find(
    (r) =>
      r.period === p.id &&
      r.staff === id &&
      r.type === "R" &&
      r.status === "Approved" &&
      r.day <= day &&
      r.end >= day,
  );
  if (approved && s.shifts[code]?.hours && roIsLocked(s, { ...approved, day }))
    throw Error("Approved RO is locked within the next 29 days");
  if (code === "R" && !approved) {
    const next = createRequest(s, { staff: id, type: "R", day, end: day });
    const request = next.requests.at(-1);
    request.status = "Approved";
    s.requests.push(request);
  }
  p.cells[`${id}:${day}`] = {
    code,
    charge,
    ...(!s.shifts[code].hours ? { locked: true } : {}),
  };
  p.status = "Draft";
  return s;
}
export function approveRequest(state, id, approve) {
  const s = copy(state),
    r = s.requests.find((r) => r.id === id);
  if (!r || r.status !== "Pending")
    throw Error("This request has already been reviewed");
  if (!approve) {
    r.status = "Declined";
    return s;
  }
  if (r.type === "R") assertRONotice(s, r);
  const p = s.periods.find((p) => p.id === r.period),
    n = s.staff.find((n) => n.id === r.staff);
  if (!p || !n) throw Error("Missing period or staff");
  if (r.type === "Swap") {
    const a = cell(p, r.staff, r.day),
      b = cell(p, r.other, r.day),
      other = s.staff.find((n) => n.id === r.other);
    if (
      !other ||
      r.staff === r.other ||
      JSON.stringify([a.code, b.code]) !== JSON.stringify(r.expected)
    )
      throw Error("Roster changed: submit a new swap");
    if ((a.charge && !other.qualified) || (b.charge && !n.qualified))
      throw Error("Swap would lose charge qualification");
    p.cells[`${r.staff}:${r.day}`] = b;
    p.cells[`${r.other}:${r.day}`] = a;
  } else {
    if (r.type === "PTO") {
      if (!Number.isFinite(r.hours) || r.hours <= 0 || n.pto < r.hours)
        throw Error("Insufficient PTO balance or invalid hours");
      n.pto -= r.hours;
    }
    for (let d = r.day; d <= r.end; d++)
      p.cells[`${r.staff}:${d}`] = { code: r.type, charge: false };
  }
  r.status = "Approved";
  p.status = "Draft";
  return s;
}
export function newPeriod(state, start, days, duplicate = false) {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(start) ||
    !Number.isInteger(days) ||
    days < 1 ||
    days > 42
  )
    throw Error("Choose a date and 1–42 days");
  if (new Date(start + "T12:00:00Z").getUTCDay() !== 0)
    throw Error("Start date must be a Sunday.");
  const s = copy(state),
    old = period(s),
    p = { id: uid(), start, days, status: "Draft", cells: {} };
  if (s.periods.some((p) => p.start === start))
    throw Error("A period already starts on this date");
  if (duplicate)
    for (const [k, c] of Object.entries(old.cells))
      if (+k.split(":")[1] < days && s.shifts[c.code]?.hours)
        p.cells[k] = copy(c);
  s.periods.push(p);
  s.active = p.id;
  return s;
}
export function checkState(s) {
  if (
    s.settings?.roNoticeMonths !== undefined &&
    (!Number.isInteger(s.settings.roNoticeMonths) ||
      s.settings.roNoticeMonths < 1 ||
      s.settings.roNoticeMonths > 12)
  )
    throw Error("RO notice must be 1–12 calendar months");
  if (
    s.settings?.maxWeeklyHours !== undefined &&
    (!Number.isFinite(s.settings.maxWeeklyHours) ||
      s.settings.maxWeeklyHours < (s.settings.weeklyHours ?? 40) ||
      s.settings.maxWeeklyHours > 168)
  )
    throw Error("Invalid overtime limit");
  if (
    s.settings?.weeklyHours !== undefined &&
    (!Number.isFinite(s.settings.weeklyHours) ||
      s.settings.weeklyHours <= 0 ||
      s.settings.weeklyHours > 40)
  )
    throw Error("Weekly hours must be between 0 and 40");
  for (const key of ["minDaysOff", "maxConsecutive"])
    if (
      s.settings?.[key] !== undefined &&
      (!Number.isInteger(s.settings[key]) ||
        s.settings[key] < 0 ||
        s.settings[key] > 7)
    )
      throw Error("Invalid weekly rest rule");
  for (const sh of Object.values(s.shifts || {}))
    if (
      sh.unpaidMinutes !== undefined &&
      (!Number.isFinite(sh.unpaidMinutes) ||
        sh.unpaidMinutes < 0 ||
        sh.unpaidMinutes > sh.hours * 60)
    )
      throw Error("Invalid unpaid minutes");
  if (s.shifts?.OFF?.hours !== 0 || s.shifts.OFF.coverage)
    throw Error("/ must have zero worked hours and no coverage");
  if (
    s?.schema !== 1 ||
    !Array.isArray(s.staff) ||
    s.staff.length < 1 ||
    s.staff.length > 100 ||
    !Array.isArray(s.periods) ||
    s.periods.length > 200 ||
    !period(s) ||
    !Array.isArray(s.requests) ||
    s.requests.length > 10000
  )
    throw Error("Invalid schedule document");
  for (const list of [s.staff, s.periods, s.requests]) {
    const ids = list.map((x) => x.id);
    if (
      ids.some(
        (id) => typeof id !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(id),
      ) ||
      new Set(ids).size !== ids.length
    )
      throw Error("Invalid or duplicate identifiers");
  }
  for (const code of Object.keys(s.shifts))
    if (!/^[A-Za-z][A-Za-z0-9]{0,15}$/.test(code))
      throw Error("Invalid shift code");
  for (const n of s.staff)
    if (
      typeof n.name !== "string" ||
      n.name.length > 100 ||
      !Number.isFinite(n.pto) ||
      n.pto < 0 ||
      !Number.isFinite(n.target) ||
      n.target < 0
    )
      throw Error("Invalid staff");
  for (const sh of Object.values(s.shifts))
    if (
      !Number.isFinite(sh.hours) ||
      sh.hours < 0 ||
      sh.hours > 24 ||
      !["day", "night", undefined].includes(sh.coverage)
    )
      throw Error("Invalid shift");
  for (const k of ["day", "night", "charge", "planningHours", "breakMinutes"])
    if (
      !Number.isFinite(s.settings[k]) ||
      s.settings[k] < 0 ||
      s.settings[k] > 100
    )
      throw Error("Invalid settings");
  if (!["shift", "period"].includes(s.settings.chargeScope))
    throw Error("Invalid charge rule");
  for (const p of s.periods) {
    if (!["Draft", "Published"].includes(p.status))
      throw Error("Invalid roster status");
    if (
      !Number.isInteger(p.days) ||
      p.days < 1 ||
      p.days > 42 ||
      !/^\d{4}-\d{2}-\d{2}$/.test(p.start)
    )
      throw Error("Invalid period");
    for (const [k, c] of Object.entries(p.cells)) {
      const [n, d] = k.split(":");
      if (
        !s.staff.some((x) => x.id === n) ||
        !Number.isInteger(+d) ||
        +d < 0 ||
        +d >= p.days ||
        !s.shifts[c.code]
      )
        throw Error("Invalid cell");
      if (
        c.charge &&
        (!s.staff.find((x) => x.id === n).qualified ||
          !s.shifts[c.code].coverage)
      )
        throw Error("Invalid charge assignment");
    }
  }
  for (const r of s.requests) {
    if (
      r.type === "R" &&
      r.submittedAt &&
      ["Pending", "Approved"].includes(r.status)
    )
      assertRONotice(s, r);
    const p = s.periods.find((p) => p.id === r.period);
    if (
      !p ||
      !s.staff.some((n) => n.id === r.staff) ||
      !Number.isInteger(r.day) ||
      r.day < 0 ||
      r.day >= p.days ||
      !["Pending", "Approved", "Declined", "Withdrawn"].includes(r.status) ||
      !["Swap", "PTO", "R", "HO", "ML", "CL"].includes(r.type)
    )
      throw Error("Invalid request");
    if (
      r.type === "Swap" &&
      (!s.staff.some((n) => n.id === r.other) ||
        r.staff === r.other ||
        !Array.isArray(r.expected) ||
        r.expected.length !== 2 ||
        r.expected.some((code) => !s.shifts[code]))
    )
      throw Error("Invalid swap");
    if (r.type === "PTO" && (!Number.isFinite(r.hours) || r.hours <= 0))
      throw Error("Invalid PTO hours");
    if (
      r.type !== "Swap" &&
      (!Number.isInteger(r.end) || r.end < r.day || r.end >= p.days)
    )
      throw Error("Invalid request dates");
  }
  return true;
}

function shortShiftCodes(s) {
  for (const code of ["n4", "N4", "n8", "n", "l"])
    if (s.shifts[code] && !s.shifts[code].userDefined) {
      s.retiredShifts = { ...(s.retiredShifts || {}), [code]: s.shifts[code] };
      delete s.shifts[code];
    }
  for (const code of ["d", "e", "e4", "E4", "e4b"])
    if (s.shifts[code]) s.shifts[code].coverage ??= "day";
  s.shifts.e4.unpaidMinutes ??= 15;
  s.shifts.E4.unpaidMinutes ??= 15;
}
function exampleHolidayHistory(s) {
  const year = +period(s).start.slice(0, 4);
  return s.staff.map((n, i) => ({
    staff: n.id,
    year,
    thanksgivingOff: i >= 4,
  }));
}
function dayDate(p, day) {
  const date = new Date(p.start + "T12:00:00Z");
  date.setUTCDate(date.getUTCDate() + day);
  return date.toISOString().slice(0, 10);
}
export function fillRoster(
  state,
  saveSnapshot = true,
  demoHolidays = false,
  randomSeed = randomNumberSeed(),
  retry = 0,
) {
  const s = copy(state),
    p = period(s);
  shortShiftCodes(s);
  const random = seededRandom(randomSeed);
  p.randomSeed = randomSeed >>> 0;
  if (saveSnapshot)
    s.previousSchedules = [...(s.previousSchedules || []), copy(p)];
  const groups = ["day", "night"].map((group) =>
    s.staff.filter((n) => (n.group || "day") === group),
  );
  if (demoHolidays) {
    for (const nurses of groups) {
      const year = +p.start.slice(0, 4),
        priority = nurses.filter((n) =>
          s.holidayHistory?.some(
            (h) => h.staff === n.id && h.year === year && !h.thanksgivingOff,
          ),
        );
      for (const [index, n] of priority.slice(0, 2).entries()) {
        const requested = `${year}-12-${index === 0 ? "25" : "24"}`,
          day = Array.from({ length: p.days }, (_, d) => d).find(
            (d) => dayDate(p, d) === requested,
          );
        if (
          day !== undefined &&
          !s.requests.some(
            (r) => r.period === p.id && r.staff === n.id && r.day === day,
          )
        )
          s.requests.push({
            id: uid(),
            period: p.id,
            staff: n.id,
            type: "R",
            day,
            end: day,
            status: "Approved",
            holiday: "Christmas",
            basis: "Worked Thanksgiving",
            submittedAt: new Date(`${year}-11-20T12:00:00+10:00`).toISOString(),
            sample: true,
          });
      }
      const n = nurses.find((n) =>
        s.holidayHistory?.some(
          (h) => h.staff === n.id && h.year === year && h.thanksgivingOff,
        ),
      );
      const day = Array.from({ length: p.days }, (_, d) => d).find(
        (d) => dayDate(p, d) === `${year}-12-26`,
      );
      if (
        n &&
        day !== undefined &&
        !s.requests.some(
          (r) => r.period === p.id && r.staff === n.id && r.day === day,
        )
      )
        s.requests.push({
          id: uid(),
          period: p.id,
          staff: n.id,
          type: "HO",
          day,
          end: day,
          status: "Approved",
          holiday: "Holiday off",
        });
    }
  }
  const locked = Object.entries(p.cells).filter(
    ([, c]) => c.locked && s.shifts[c.code] && !s.shifts[c.code].hours,
  );
  assignWeeklyRoster(s, p, locked, groups, random);
  coverShortagesWithOvertime(s, p);
  p.status = "Draft";
  if (s.settings.allowOvertime && retry < 8) {
    const v = validate(s);
    if (!v.safe && !v.hoursIssues.length && !v.restIssues.length) {
      const next = fillRoster(
          s,
          false,
          false,
          (randomSeed + 0x9e3779b9) >>> 0,
          retry + 1,
        ),
        other = validate(next);
      const score = (x) =>
        x.days.reduce(
          (sum, d) =>
            sum +
            Math.max(0, s.settings.day - d.day) +
            Math.max(0, s.settings.night - d.night) +
            Math.max(0, s.settings.charge - d.dayCharge) +
            Math.max(0, s.settings.charge - d.nightCharge),
          0,
        );
      if (
        other.safe ||
        score(other) < score(v) ||
        (score(other) === score(v) && other.overtimeTotal < v.overtimeTotal)
      )
        return next;
    }
  }
  return s;
}
function migratePattern(state) {
  if (state.patternRevision === 1) return prepareSimulations(state);
  let s = copy(state);
  shortShiftCodes(s);
  s.holidayHistory ??= exampleHolidayHistory(s);
  s.patternRevision = 1;
  const active = s.active;
  for (const p of s.periods) {
    const expected = {};
    s.staff.forEach((n, i) => {
      for (let day = 0; day < p.days; day++)
        if ((Math.floor(i / 2) + day) % 2 === 0)
          expected[`${n.id}:${day}`] = {
            code: i % 2 ? "N" : "D",
            charge: [0, 1, 6, 7].includes(i),
          };
    });
    const untouched =
      s.staff.length === 8 &&
      Object.keys(expected).length === Object.keys(p.cells).length &&
      Object.entries(expected).every(
        ([key, c]) =>
          p.cells[key]?.code === c.code && !!p.cells[key]?.charge === c.charge,
      );
    if (untouched) {
      s.active = p.id;
      s = fillRoster(s, true, true);
    }
  }
  s.active = active;
  return prepareSimulations(s);
}
function minimumCoverage(s, p, day, group, chargeOnly = false) {
  const from = group === "day" ? 420 : 1140,
    to = group === "day" ? 1170 : 1890,
    intervals = [];
  for (const n of s.staff) {
    const c = cell(p, n.id, day),
      sh = s.shifts[c.code];
    if (
      !sh?.hours ||
      sh.coverage !== group ||
      (chargeOnly && (!c.charge || !n.qualified))
    )
      continue;
    const parse = (t) => {
      const [h, m] = t.split(":").map(Number);
      return h * 60 + m;
    };
    let start = sh.start ? parse(sh.start) : from,
      end = sh.end ? parse(sh.end) : to;
    if (group === "night" && start < 720) start += 1440;
    while (end <= start) end += 1440;
    start = Math.max(start, from);
    end = Math.min(end, to);
    if (end > start) intervals.push([start, end]);
  }
  const points = [...new Set([from, to, ...intervals.flat()])].sort(
    (a, b) => a - b,
  );
  let min = Infinity;
  for (let i = 1; i < points.length; i++) {
    const mid = (points[i - 1] + points[i]) / 2;
    min = Math.min(
      min,
      intervals.filter(([a, b]) => a <= mid && b > mid).length,
    );
  }
  return Number.isFinite(min) ? min : 0;
}

function randomNumberSeed() {
  return crypto.getRandomValues(new Uint32Array(1))[0];
}
function seededRandom(seed) {
  let value = seed >>> 0;
  return () => {
    value += 0x6d2b79f5;
    let t = value;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function simulateNextPeriod(state, randomSeed = randomNumberSeed()) {
  const p = period(state),
    start = dayDate(p, p.days);
  let s;
  const existing = state.periods.find(
    (p) => p.start === start && p.days === 28,
  );
  if (existing) {
    s = copy(state);
    s.active = existing.id;
    return s;
  }
  return simulatePeriod(state, start, randomSeed);
}
export function simulatePeriod(state, start, randomSeed = randomNumberSeed()) {
  const conflict = state.periods.find((p) => p.start === start);
  if (conflict?.days === 28)
    throw Error("A period already starts on this date");
  let s = conflict ? copy(state) : newPeriod(state, start, 28, false);
  if (conflict) {
    const next = { id: uid(), start, days: 28, status: "Draft", cells: {} };
    s.periods.push(next);
    s.active = next.id;
  }
  const p = period(s);
  const dates = Array.from({ length: p.days }, (_, day) => dayDate(p, day));
  const occupied = new Set();
  for (const old of state.periods) {
    for (const r of state.requests.filter(
      (r) =>
        r.period === old.id && r.status === "Approved" && r.type !== "Swap",
    )) {
      const days = dates
        .map((date, index) =>
          date >= dayDate(old, r.day) && date <= dayDate(old, r.end)
            ? index
            : -1,
        )
        .filter((day) => day >= 0);
      if (days.length && !occupied.has(r.staff + ":" + days.join(","))) {
        s.requests.push({
          ...copy(r),
          id: uid(),
          period: p.id,
          day: days[0],
          end: days.at(-1),
          ...(r.type === "PTO"
            ? { hours: (r.hours * days.length) / (r.end - r.day + 1) }
            : {}),
          carriedFrom: r.id,
        });
        occupied.add(r.staff + ":" + days.join(","));
      }
    }
    for (const [key, c] of Object.entries(old.cells)) {
      if (!c.locked || s.shifts[c.code]?.hours) continue;
      const [id, day] = key.split(":"),
        nextDay = dates.indexOf(dayDate(old, +day));
      if (nextDay >= 0) p.cells[`${id}:${nextDay}`] = copy(c);
    }
  }
  return fillRoster(s, false, false, randomSeed);
}
function prepareSimulations(state) {
  if (state.simulationRevision === 1) return enforceWeeklyPolicy(state);
  let s = copy(state);
  for (const start of ["2026-12-06", "2027-01-03"])
    if (!s.periods.some((p) => p.start === start && p.days === 28))
      s = simulatePeriod(s, start);
  s.active = s.periods.find(
    (p) => p.start === "2026-12-06" && p.days === 28,
  ).id;
  s.simulationRevision = 1;
  return enforceWeeklyPolicy(s);
}

export function paidHours(s, code) {
  const sh = s.shifts[code];
  return sh?.hours
    ? Math.max(0, sh.hours - (sh.unpaidMinutes ?? s.settings.breakMinutes) / 60)
    : 0;
}
function priorWorkStreak(s, p, n, from) {
  let streak = 0;
  for (let day = from - 1; day >= 0; day--) {
    if (!s.shifts[cell(p, n.id, day).code]?.hours) return streak;
    streak++;
  }
  const before = s.periods.find(
    (old) => old.id !== p.id && dayDate(old, old.days) === p.start,
  );
  if (before)
    for (let day = before.days - 1; day >= 0; day--) {
      if (!s.shifts[cell(before, n.id, day).code]?.hours) break;
      streak++;
    }
  return streak;
}
function leaveCredits(s, p, n, from, to) {
  return s.requests
    .filter(
      (r) =>
        r.period === p.id &&
        r.staff === n.id &&
        r.type === "PTO" &&
        r.status === "Approved",
    )
    .reduce((sum, r) => {
      const overlap = Math.max(
        0,
        Math.min(to - 1, r.end) - Math.max(from, r.day) + 1,
      );
      return sum + (r.hours * overlap) / (r.end - r.day + 1);
    }, 0);
}
export function weeklyStats(s, n, p = period(s)) {
  return Array.from({ length: Math.ceil(p.days / 7) }, (_, week) => {
    const from = week * 7,
      to = Math.min(p.days, from + 7);
    let workedDays = 0,
      longShifts = 0,
      shortShifts = 0,
      streak = priorWorkStreak(s, p, n, from),
      maxConsecutive = 0;
    for (let day = from; day < to; day++) {
      const c = cell(p, n.id, day),
        h = paidHours(s, c.code);
      if (s.shifts[c.code]?.hours) {
        workedDays++;
        if (h >= 11.5) longShifts++;
        else shortShifts++;
        streak++;
        maxConsecutive = Math.max(maxConsecutive, streak);
      } else streak = 0;
    }
    return {
      week: week + 1,
      hours: hours(s, n, p, from, to),
      leaveHours: leaveCredits(s, p, n, from, to),
      paidHours:
        Math.round(
          (hours(s, n, p, from, to) + leaveCredits(s, p, n, from, to)) * 100,
        ) / 100,
      workedDays,
      offDays: to - from - workedDays,
      longShifts,
      shortShifts,
      maxConsecutive,
      regularHours: Math.min(
        Math.min(s.settings.weeklyHours ?? 40, n.target / 2),
        hours(s, n, p, from, to) + leaveCredits(s, p, n, from, to),
      ),
      overtimeHours: Math.max(
        0,
        Math.round(
          (hours(s, n, p, from, to) +
            leaveCredits(s, p, n, from, to) -
            Math.min(s.settings.weeklyHours ?? 40, n.target / 2)) *
            100,
        ) / 100,
      ),
    };
  });
}
function choices(items, count) {
  if (count === 0) return [[]];
  if (items.length < count) return [];
  const result = [];
  for (let i = 0; i <= items.length - count; i++)
    for (const tail of choices(items.slice(i + 1), count - 1))
      result.push([items[i], ...tail]);
  return result;
}
function shiftInterval(s, code, group) {
  const sh = s.shifts[code],
    parse = (t) => {
      const [h, m] = t.split(":").map(Number);
      return h * 60 + m;
    };
  let a = parse(sh.start),
    b = parse(sh.end);
  if (group === "night" && a < 720) a += 1440;
  while (b <= a) b += 1440;
  return [a, b];
}
function weekPatterns(s, p, n, from, len, group, random) {
  const available = Array.from({ length: len }, (_, d) => d).filter(
      (d) => !p.cells[`${n.id}:${from + d}`],
    ),
    long = group === "night" ? "N" : "D",
    shorts = ["e4", "e4b"];
  const cap = Math.max(
      0,
      (Math.min(s.settings.weeklyHours ?? 40, n.target / 2) * len) / 7 -
        leaveCredits(s, p, n, from, from + len),
    ),
    maxDays = Math.max(
      0,
      Math.min(available.length, len - (s.settings.minDaysOff ?? 3)),
    ),
    longPaid = paidHours(s, long),
    shortPaid = paidHours(s, shorts[0]);
  let fullCount = Math.min(Math.floor((cap + 0.001) / longPaid), maxDays),
    shortCount = Math.min(
      Math.floor((cap - fullCount * longPaid + 0.001) / shortPaid),
      maxDays - fullCount,
    );
  const prior = priorWorkStreak(s, p, n, from),
    maxRun = s.settings.maxConsecutive ?? 3;
  const valid = (codes) => {
    let run = prior,
      last = previousDuty(s, p, n, from);
    for (let i = 0; i < codes.length; i++) {
      const code = codes[i];
      run = code ? run + 1 : 0;
      if (run > maxRun) return false;
      if (code) {
        const sh = s.shifts[code],
          [a, b] = shiftInterval(s, code, sh.coverage || group),
          start = a + (from + i) * 1440,
          end = b + (from + i) * 1440;
        if (last && start - last[1] < (s.settings.minRestHours ?? 11) * 60)
          return false;
        last = [start, end];
      }
    }
    return true;
  };
  let patterns = [];
  for (
    let total = fullCount + shortCount;
    total >= 0 && !patterns.length;
    total--
  ) {
    const full = Math.min(fullCount, total),
      small = total - full;
    for (const fullDays of choices(available, full))
      for (const shortDays of choices(
        available.filter((d) => !fullDays.includes(d)),
        small,
      ))
        for (let variant = 0; variant < (small ? 2 : 1); variant++) {
          const codes = Array(len).fill(null);
          for (const d of fullDays) codes[d] = long;
          for (const d of shortDays) codes[d] = shorts[(variant + d) % 2];
          if (valid(codes)) patterns.push({ codes, rank: random() });
        }
  }
  return patterns;
}
function planWeek(s, p, nurses, from, len, group, random) {
  const fromTime = group === "night" ? 1140 : 420,
    toTime = group === "night" ? 1890 : 1170,
    codes = group === "night" ? ["N"] : ["D", "e4", "e4b"];
  const points = [
      ...new Set([
        fromTime,
        toTime,
        ...codes
          .flatMap((code) => shiftInterval(s, code, group))
          .filter((t) => t > fromTime && t < toTime),
      ]),
    ].sort((a, b) => a - b),
    segments = [];
  for (let day = 0; day < len; day++)
    for (let i = 1; i < points.length; i++)
      segments.push({
        day,
        mid: (points[i - 1] + points[i]) / 2,
        weight: (points[i] - points[i - 1]) / 60,
      });
  let beam = [
    {
      coverage: new Uint8Array(segments.length),
      charge: new Uint8Array(segments.length),
      plans: [],
      score: 0,
    },
  ];
  for (const n of nurses) {
    const patterns = weekPatterns(s, p, n, from, len, group, random).map(
      (pattern) => ({
        ...pattern,
        mask: segments.map((seg) => {
          const code = pattern.codes[seg.day];
          if (!code || s.shifts[code]?.coverage !== group) return 0;
          const [a, b] = shiftInterval(s, code, group);
          return a <= seg.mid && b > seg.mid ? 1 : 0;
        }),
      }),
    );
    const candidates = [];
    for (const previous of beam)
      for (const pattern of patterns) {
        const coverage = previous.coverage.slice(),
          charge = previous.charge.slice();
        let score = 0;
        for (let i = 0; i < segments.length; i++) {
          coverage[i] += pattern.mask[i];
          if (n.qualified) charge[i] += pattern.mask[i];
          score +=
            segments[i].weight *
            (10 * Math.max(0, s.settings[group] - coverage[i]) +
              3 * Math.max(0, s.settings.charge - charge[i]) +
              0.15 * Math.max(0, coverage[i] - s.settings[group]));
        }
        for (let day = 0; day < len; day++) {
          const active =
              previous.plans.filter((plan) => plan.codes[day]).length +
              (pattern.codes[day] ? 1 : 0),
            qualified =
              previous.plans.filter((plan) => plan.qualified && plan.codes[day])
                .length + (n.qualified && pattern.codes[day] ? 1 : 0);
          score +=
            1000 * Math.max(0, s.settings[group] - active) +
            500 * Math.max(0, s.settings.charge - qualified);
        }
        candidates.push({
          coverage,
          charge,
          plans: [
            ...previous.plans,
            { staff: n.id, codes: pattern.codes, qualified: n.qualified },
          ],
          score,
          rank: previous.rank || pattern.rank,
        });
      }
    candidates.sort((a, b) => a.score - b.score || a.rank - b.rank);
    beam = candidates.slice(0, 48);
  }
  for (const plan of beam[0]?.plans || [])
    for (let d = 0; d < len; d++)
      if (plan.codes[d])
        p.cells[`${plan.staff}:${from + d}`] = {
          code: plan.codes[d],
          charge: false,
        };
  for (let day = from; day < from + len; day++) {
    const qualified = nurses.filter(
        (n) => n.qualified && s.shifts[cell(p, n.id, day).code]?.hours,
      ),
      lead = qualified.find(
        (n) => cell(p, n.id, day).code === (group === "night" ? "N" : "D"),
      );
    if (lead) p.cells[`${lead.id}:${day}`].charge = true;
    else for (const n of qualified) p.cells[`${n.id}:${day}`].charge = true;
  }
}
function assignWeeklyRoster(s, p, locked, groups, random) {
  p.cells = Object.fromEntries(locked);
  for (const r of s.requests)
    if (r.period === p.id && r.status === "Approved" && r.type !== "Swap")
      for (let day = r.day; day <= r.end; day++)
        p.cells[`${r.staff}:${day}`] = { code: r.type, charge: false };
  for (const [key, c] of locked) p.cells[key] = c;
  for (let from = 0; from < p.days; from += 7)
    for (const [i, nurses] of groups.entries())
      planWeek(
        s,
        p,
        nurses,
        from,
        Math.min(7, p.days - from),
        i ? "night" : "day",
        random,
      );
  p.weeklyRevision = 1;
}
function enforceWeeklyPolicy(state) {
  if (state.weeklyRevision === 1) return enableCoverageOvertime(state);
  let s = copy(state),
    active = s.active;
  s.weeklyRevision = 1;
  Object.assign(s.settings, {
    weeklyHours: 40,
    minDaysOff: 3,
    maxConsecutive: 3,
    allowOvertime: false,
    breakMinutes: 30,
  });
  shortShiftCodes(s);
  const ids = s.periods
    .filter((p) => p.start >= "2026-12-03")
    .sort((a, b) => a.start.localeCompare(b.start))
    .map((p) => p.id);
  for (const id of ids) {
    s.active = id;
    s = fillRoster(
      s,
      true,
      false,
      s.periods.find((p) => p.id === id).randomSeed ?? randomNumberSeed(),
    );
  }
  s.active = active;
  return enableCoverageOvertime(s);
}

function setDayCharge(s, p, day, group) {
  const on = s.staff.filter(
    (n) =>
      s.shifts[cell(p, n.id, day).code]?.coverage === group &&
      s.shifts[cell(p, n.id, day).code]?.hours,
  );
  for (const n of on) p.cells[`${n.id}:${day}`].charge = false;
  const qualified = on.filter((n) => n.qualified),
    lead = qualified.find(
      (n) => cell(p, n.id, day).code === (group === "night" ? "N" : "D"),
    );
  if (lead) p.cells[`${lead.id}:${day}`].charge = true;
  else for (const n of qualified) p.cells[`${n.id}:${day}`].charge = true;
}
function shortageCost(s, p, day, group) {
  const from = group === "night" ? 1140 : 420,
    to = group === "night" ? 1890 : 1170,
    on = s.staff
      .map((n) => ({ n, c: cell(p, n.id, day) }))
      .filter(
        ({ c }) =>
          s.shifts[c.code]?.coverage === group && s.shifts[c.code]?.hours,
      );
  const intervals = on.map(({ n, c }) => ({
      n,
      c,
      t: shiftInterval(s, c.code, group),
    })),
    points = [
      ...new Set([
        from,
        to,
        ...intervals.flatMap((x) => x.t).filter((t) => t > from && t < to),
      ]),
    ].sort((a, b) => a - b);
  let cost = 0;
  for (let i = 1; i < points.length; i++) {
    const mid = (points[i - 1] + points[i]) / 2,
      present = intervals.filter((x) => x.t[0] <= mid && x.t[1] > mid);
    cost +=
      (points[i] - points[i - 1]) *
      (10 * Math.max(0, s.settings[group] - present.length) +
        3 *
          Math.max(
            0,
            s.settings.charge -
              present.filter((x) => x.n.qualified && x.c.charge).length,
          ));
  }
  return cost;
}
function coverShortagesWithOvertime(s, p) {
  if (!s.settings.allowOvertime) return;
  const upgrades = {
    e4: ["d", "D"],
    E4: ["D"],
    e4b: ["D"],
    d: ["D"],
  };
  for (let pass = 0; pass < 2; pass++)
    for (let day = 0; day < p.days; day++)
      for (const group of ["day", "night"]) {
        setDayCharge(s, p, day, group);
        for (let step = 0; step < 12; step++) {
          const before = shortageCost(s, p, day, group);
          if (!before) break;
          let best = null;
          for (const n of s.staff) {
            const current = cell(p, n.id, day);
            if (
              s.shifts[current.code]?.coverage !== group &&
              !(
                group === "night" &&
                n.group === "night" &&
                ["e4", "e4b", "E4", "d", "e"].includes(current.code)
              )
            )
              continue;
            const week = weeklyStats(s, n, p)[Math.floor(day / 7)],
              oldInterval = shiftInterval(s, current.code, group),
              oldCode = current.code;
            for (const code of group === "night" &&
            s.shifts[oldCode]?.coverage === "day"
              ? ["N"]
              : upgrades[oldCode] || []) {
              if (!s.shifts[code] || !safeDutyChange(s, p, n, day, code))
                continue;
              const extra = paidHours(s, code) - paidHours(s, oldCode);
              if (
                extra <= 0 ||
                week.paidHours + extra >
                  (s.settings.maxWeeklyHours ?? 48) + 0.001
              )
                continue;
              const nextInterval = shiftInterval(s, code, group);
              if (
                s.shifts[oldCode].coverage === group &&
                (nextInterval[0] > oldInterval[0] ||
                  nextInterval[1] < oldInterval[1])
              )
                continue;
              const charges = s.staff.map((staff) => [
                staff.id,
                cell(p, staff.id, day).charge,
              ]);
              current.code = code;
              setDayCharge(s, p, day, group);
              const gain = before - shortageCost(s, p, day, group);
              current.code = oldCode;
              for (const [id, charge] of charges)
                if (p.cells[`${id}:${day}`])
                  p.cells[`${id}:${day}`].charge = charge;
              const merit = gain / extra,
                fairness = Math.max(0, week.paidHours - 40) + extra;
              if (
                gain > 0 &&
                (!best ||
                  merit > best.merit + 0.001 ||
                  (Math.abs(merit - best.merit) < 0.001 &&
                    fairness < best.fairness))
              )
                best = { n, code, merit, fairness };
            }
          }
          if (!best) break;
          p.cells[`${best.n.id}:${day}`].code = best.code;
          setDayCharge(s, p, day, group);
        }
      }
}
function enableCoverageOvertime(state) {
  if (state.overtimeCoverRevision === 1) return retireUnapprovedClocks(state);
  let s = copy(state),
    active = s.active;
  s.overtimeCoverRevision = 1;
  Object.assign(s.settings, { allowOvertime: true, maxWeeklyHours: 48 });
  shortShiftCodes(s);
  for (const id of s.periods
    .filter((p) => p.start >= "2026-12-03")
    .sort((a, b) => a.start.localeCompare(b.start))
    .map((p) => p.id)) {
    s.active = id;
    s = fillRoster(
      s,
      true,
      false,
      s.periods.find((p) => p.id === id).randomSeed ?? randomNumberSeed(),
    );
  }
  s.active = active;
  return retireUnapprovedClocks(s);
}

function previousDuty(s, p, n, day) {
  for (let d = day - 1; d >= 0; d--) {
    const c = cell(p, n.id, d),
      sh = s.shifts[c.code];
    if (sh?.hours && sh.start && sh.end) {
      const [a, b] = shiftInterval(s, c.code, sh.coverage || n.group || "day");
      return [a + d * 1440, b + d * 1440];
    }
  }
  const old = s.periods.find(
    (old) => old.id !== p.id && dayDate(old, old.days) === p.start,
  );
  if (old)
    for (let d = old.days - 1; d >= 0; d--) {
      const c = cell(old, n.id, d),
        sh = s.shifts[c.code];
      if (sh?.hours && sh.start && sh.end) {
        const [a, b] = shiftInterval(
          s,
          c.code,
          sh.coverage || n.group || "day",
        );
        return [a + (d - old.days) * 1440, b + (d - old.days) * 1440];
      }
    }
  return null;
}
function safeDutyChange(s, p, n, day, code) {
  if (!s.shifts[code]?.start || !s.shifts[code]?.end) return false;
  const sh = s.shifts[code],
    time = shiftInterval(s, code, sh.coverage || n.group || "day"),
    start = time[0] + day * 1440,
    end = time[1] + day * 1440,
    min = (s.settings.minRestHours ?? 11) * 60,
    prior = previousDuty(s, p, n, day);
  if (prior && start - prior[1] < min) return false;
  for (let d = day + 1; d < p.days; d++) {
    const c = cell(p, n.id, d),
      next = s.shifts[c.code];
    if (next?.hours) {
      if (!next.start || !next.end) return false;
      const [a] = shiftInterval(s, c.code, next.coverage || n.group || "day");
      return a + d * 1440 - end >= min;
    }
  }
  const future = s.periods.find(
    (next) => next.id !== p.id && next.start === dayDate(p, p.days),
  );
  if (future)
    for (let d = 0; d < future.days; d++) {
      const c = cell(future, n.id, d),
        next = s.shifts[c.code];
      if (next?.hours) {
        if (!next.start || !next.end) return false;
        const [a] = shiftInterval(s, c.code, next.coverage || n.group || "day");
        return a + (p.days + d) * 1440 - end >= min;
      }
    }
  return true;
}
function retireUnapprovedClocks(state) {
  if (state.clockRevision === 1) return alignSundayPeriods(state);
  let s = copy(state),
    active = s.active;
  s.clockRevision = 1;
  s.settings.minRestHours ??= 11;
  shortShiftCodes(s);
  s.archivedRequests = [
    ...(s.archivedRequests || []),
    ...s.requests.filter(
      (r) =>
        r.type === "Swap" &&
        r.expected?.some((code) => ["n4", "N4", "n8", "n", "l"].includes(code)),
    ),
  ];
  s.requests = s.requests.filter(
    (r) =>
      !(
        r.type === "Swap" &&
        r.expected?.some((code) => ["n4", "N4", "n8", "n", "l"].includes(code))
      ),
  );
  for (const id of s.periods
    .filter(
      (p) =>
        p.start >= "2026-12-03" ||
        Object.values(p.cells).some((c) => !s.shifts[c.code]),
    )
    .sort((a, b) => a.start.localeCompare(b.start))
    .map((p) => p.id)) {
    s.active = id;
    s = fillRoster(
      s,
      true,
      false,
      s.periods.find((p) => p.id === id).randomSeed ?? randomNumberSeed(),
    );
  }
  s.active = active;
  return alignSundayPeriods(s);
}

function sundayOnOrAfter(iso) {
  const date = new Date(iso + "T12:00:00Z");
  date.setUTCDate(date.getUTCDate() + ((7 - date.getUTCDay()) % 7));
  return date.toISOString().slice(0, 10);
}
function alignSundayPeriods(state) {
  if (state.calendarRevision === 1) return state;
  let s = copy(state);
  const original = copy(state),
    oldActive = period(state),
    starts = new Set(["2026-12-06", "2027-01-03"]);
  for (const p of original.periods)
    if (p.days === 28 && new Date(p.start + "T12:00:00Z").getUTCDay() !== 0)
      starts.add(sundayOnOrAfter(p.start));
  for (const start of [...starts].sort())
    if (!s.periods.some((p) => p.start === start && p.days === 28))
      s = simulatePeriod(s, start);
  const removed = s.periods.filter(
      (p) =>
        new Date(p.start + "T12:00:00Z").getUTCDay() !== 0 ||
        (starts.has(p.start) && p.days !== 28),
    ),
    removedIds = new Set(removed.map((p) => p.id));
  for (const r of original.requests.filter(
    (r) =>
      removedIds.has(r.period) && r.status === "Pending" && r.type !== "Swap",
  )) {
    const old = original.periods.find((p) => p.id === r.period);
    for (const p of s.periods.filter((p) => !removedIds.has(p.id))) {
      const days = Array.from({ length: p.days }, (_, day) => day).filter(
        (day) =>
          dayDate(p, day) >= dayDate(old, r.day) &&
          dayDate(p, day) <= dayDate(old, r.end),
      );
      if (
        days.length &&
        !s.requests.some(
          (existing) =>
            existing.period === p.id && existing.carriedFrom === r.id,
        )
      )
        s.requests.push({
          ...copy(r),
          id: uid(),
          period: p.id,
          day: days[0],
          end: days.at(-1),
          ...(r.type === "PTO"
            ? { hours: (r.hours * days.length) / (r.end - r.day + 1) }
            : {}),
          carriedFrom: r.id,
        });
    }
  }
  s.archivedPeriods = [...(s.archivedPeriods || []), ...removed];
  s.archivedRequests = [
    ...(s.archivedRequests || []),
    ...s.requests.filter((r) => removedIds.has(r.period)),
  ];
  s.periods = s.periods.filter((p) => !removedIds.has(p.id));
  s.requests = s.requests.filter((r) => !removedIds.has(r.period));
  s.active =
    s.periods.find(
      (p) => p.start === sundayOnOrAfter(oldActive.start) && p.days === 28,
    )?.id || s.periods.find((p) => p.start === "2026-12-06").id;
  s.calendarRevision = 1;
  s.settings.weekStartsOn = 0;
  s.history = [
    {
      at: new Date().toISOString(),
      actor: "System",
      action: "Aligned roster weeks to Sunday–Saturday",
    },
    ...s.history,
  ].slice(0, 500);
  return s;
}

export function localDate(at = new Date(), timeZone = "Pacific/Port_Moresby") {
  const date = new Date(at);
  if (!Number.isFinite(date.getTime()))
    throw Error("Invalid request received date");
  const parts = new Intl.DateTimeFormat("en", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  return ["year", "month", "day"]
    .map((key) => parts.find((p) => p.type === key).value)
    .join("-");
}
export function addCalendarMonths(iso, months = 1) {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(iso) ||
    !Number.isInteger(months) ||
    months < 1
  )
    throw Error("Invalid notice period");
  const [year, month, day] = iso.split("-").map(Number),
    target = new Date(Date.UTC(year, month - 1 + months, 1)),
    last = new Date(
      Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
    ).getUTCDate();
  target.setUTCDate(Math.min(day, last));
  return target.toISOString().slice(0, 10);
}
export function freezeUntil(at = new Date()) {
  const date = new Date(localDate(at) + "T12:00:00Z");
  date.setUTCDate(date.getUTCDate() + 29);
  return date.toISOString().slice(0, 10);
}
export function earliestRODate(s, at = new Date()) {
  const calendar = addCalendarMonths(
      localDate(at),
      s.settings.roNoticeMonths ?? 1,
    ),
    day30 = new Date(localDate(at) + "T12:00:00Z");
  day30.setUTCDate(day30.getUTCDate() + 30);
  return [calendar, day30.toISOString().slice(0, 10)].sort().at(-1);
}
export function requestedDate(s, r) {
  const p = s.periods.find((p) => p.id === r.period);
  if (!p) throw Error("Missing request period");
  return dayDate(p, r.day);
}
export function roIsLocked(s, r, at = new Date()) {
  return requestedDate(s, r) <= freezeUntil(at);
}
export function assertRONotice(s, r) {
  if (!["R", "RO"].includes(r.type)) return;
  if (!r.submittedAt)
    throw Error(
      "RO received date is not recorded. Record the original date before approval.",
    );
  const p = s.periods.find((p) => p.id === r.period);
  if (!p) throw Error("Missing request period");
  const earliest = earliestRODate(s, r.modifiedAt || r.submittedAt),
    requested = dayDate(p, r.day);
  if (requested < earliest)
    throw Error(
      `RO requires at least ${s.settings.roNoticeMonths ?? 1} calendar month of notice. Earliest date: ${earliest}.`,
    );
}
export function editRORequest(state, id, change, actor, at = new Date()) {
  const s = copy(state),
    r = s.requests.find((r) => r.id === id);
  if (!r || r.type !== "R" || r.status !== "Pending")
    throw Error("Only pending RO requests can be edited");
  if (actor?.role !== "manager" && actor?.staff !== r.staff)
    throw Error("You can edit only your own RO requests");
  if (roIsLocked(s, r, at))
    throw Error("RO changes are locked within the next 29 days");
  Object.assign(r, {
    period: change.period || r.period,
    day: change.day,
    end: change.end,
    modifiedAt: new Date(at).toISOString(),
  });
  if (roIsLocked(s, r, at))
    throw Error("RO changes are locked within the next 29 days");
  assertRONotice(s, r);
  checkState(s);
  return s;
}
export function withdrawRORequest(state, id, actor, at = new Date()) {
  const s = copy(state),
    r = s.requests.find((r) => r.id === id);
  if (!r || r.type !== "R" || r.status !== "Pending")
    throw Error("Only pending RO requests can be withdrawn");
  if (actor?.role !== "manager" && actor?.staff !== r.staff)
    throw Error("You can withdraw only your own RO requests");
  if (roIsLocked(s, r, at))
    throw Error("RO changes are locked within the next 29 days");
  r.status = "Withdrawn";
  r.withdrawnAt = new Date(at).toISOString();
  return s;
}
export function createRequest(state, data, at = new Date()) {
  const s = copy(state),
    p = s.periods.find((p) => p.id === (data.period || s.active)),
    type = data.type === "RO" ? "R" : data.type;
  if (!p) throw Error("Missing request period");
  const r = {
    id: uid(),
    period: p.id,
    staff: data.staff,
    type,
    day: data.day,
    end: type === "Swap" ? data.day : data.end,
    hours: data.hours,
    other: data.other,
    expected:
      type === "Swap"
        ? [
            cell(p, data.staff, data.day).code,
            cell(p, data.other, data.day).code,
          ]
        : undefined,
    status: "Pending",
    submittedAt: new Date(at).toISOString(),
  };
  assertRONotice(s, r);
  s.requests.push(r);
  checkState(s);
  return s;
}
export function recordROReceivedDate(state, id, receivedDate, at = new Date()) {
  if (receivedDate > localDate(at))
    throw Error("Received date cannot be in the future");
  const s = copy(state),
    r = s.requests.find((r) => r.id === id);
  if (!r || r.type !== "R" || r.submittedAt)
    throw Error("Received date cannot be changed");
  r.submittedAt = new Date(receivedDate + "T12:00:00+10:00").toISOString();
  r.receivedDateRecorded = true;
  assertRONotice(s, r);
  return s;
}
