export const copy = (x) => structuredClone(x);
export const uid = () => crypto.randomUUID();
export const period = (s) => s.periods.find((p) => p.id === s.active);
export const cell = (p, id, day) =>
  p.cells[`${id}:${day}`] || { code: "OFF", charge: false };
export function seed() {
  const shifts = {
    OFF: { label: "Off duty", hours: 0 },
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
    start: "2026-12-02",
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
  return {
    schema: 1,
    staffingRevision: 2,
    overtimeRevision: 1,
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
      charge: 1,
      chargeScope: "shift",
      chargeConfirmed: true,
      planningHours: 12,
      breakMinutes: 0,
    },
  };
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
  s.settings.allowOvertime = true;
  s.overtimeRevision = 1;
  s.staffingRevision = 2;
  for (const p of s.periods) p.status = "Draft";
  return s;
}
function migrateOvertime(state) {
  if (state.overtimeRevision === 1) return state;
  const s = copy(state);
  s.settings.allowOvertime = true;
  s.overtimeRevision = 1;
  return s;
}
export function hours(s, n, p = period(s), from = 0, to = p.days) {
  let total = 0;
  for (let d = from; d < to; d++) {
    const sh = s.shifts[cell(p, n.id, d).code];
    total += Math.max(
      0,
      (sh?.hours || 0) - (sh?.hours ? s.settings.breakMinutes / 60 : 0),
    );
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
    for (const n of s.staff) {
      const c = cell(p, n.id, d),
        sh = s.shifts[c.code];
      if (sh?.coverage) {
        result[sh.coverage]++;
        if (c.charge && n.qualified) result[`${sh.coverage}Charge`]++;
      }
      if (c.charge && (!n.qualified || !sh?.coverage))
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
  return {
    available,
    required,
    gap: Math.max(0, required - available),
    overtimeTotal:
      Math.round(
        s.staff.reduce(
          (sum, n) =>
            sum +
            Array.from({ length: Math.ceil(p.days / 14) }, (_, i) =>
              Math.max(
                0,
                hours(s, n, p, i * 14, Math.min(p.days, (i + 1) * 14)) -
                  n.target,
              ),
            ).reduce((a, b) => a + b, 0),
          0,
        ) * 100,
      ) / 100,
    days,
    chargeOK,
    designated,
    unmet: s.staff.filter((n) =>
      Array.from({ length: Math.ceil(p.days / 14) }, (_, i) =>
        hours(s, n, p, i * 14, Math.min(p.days, (i + 1) * 14)),
      ).some(
        (h) => h < n.target || (!s.settings.allowOvertime && h > n.target),
      ),
    ),
    safe:
      days.every(
        (d) =>
          d.day >= s.settings.day &&
          d.night >= s.settings.night &&
          !d.invalid.length,
      ) &&
      chargeOK &&
      s.staff.every((n) =>
        Array.from({ length: Math.ceil(p.days / 14) }, (_, i) =>
          hours(s, n, p, i * 14, Math.min(p.days, (i + 1) * 14)),
        ).every(
          (h) => h >= n.target && (s.settings.allowOvertime || h === n.target),
        ),
      ) &&
      s.settings.chargeConfirmed,
  };
}
export function editCell(state, id, day, code, charge = false) {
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
  p.cells[`${id}:${day}`] = { code, charge };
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
    const p = s.periods.find((p) => p.id === r.period);
    if (
      !p ||
      !s.staff.some((n) => n.id === r.staff) ||
      !Number.isInteger(r.day) ||
      r.day < 0 ||
      r.day >= p.days ||
      !["Pending", "Approved", "Declined"].includes(r.status) ||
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
