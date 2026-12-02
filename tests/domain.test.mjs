import { test } from "node:test";
import assert from "node:assert/strict";
import {
  seed,
  validate,
  editCell,
  approveRequest,
  newPeriod,
  hours,
  migrateStaffing,
  fillRoster,
  simulateNextPeriod,
  checkState,
  weeklyStats,
  addCalendarMonths,
  earliestRODate,
  createRequest,
  assertRONotice,
} from "../public/domain.mjs";
test("RO notice is a calendar month in the local timezone, including month ends", () => {
  const s = seed(1);
  assert.equal(earliestRODate(s, "2026-12-01T15:00:00Z"), "2027-01-02");
  assert.equal(addCalendarMonths("2027-01-31"), "2027-02-28");
  assert.equal(addCalendarMonths("2028-01-31"), "2028-02-29");
});
test("RO creation rejects short notice and accepts exactly one month", () => {
  const s = seed(1),
    data = { staff: "n1", type: "R", day: 26, end: 26 };
  assert.throws(
    () => createRequest(s, data, "2026-12-02T00:00:00Z"),
    /Earliest date: 2027-01-02/,
  );
  const next = createRequest(
    s,
    { ...data, day: 27, end: 27 },
    "2026-12-02T00:00:00Z",
  );
  assert.equal(next.requests.at(-1).status, "Pending");
  const approved = approveRequest(next, next.requests.at(-1).id, true);
  assert.equal(approved.requests.at(-1).status, "Approved");
});
test("approval uses the recorded submission date rather than the approval date", () => {
  const s = seed(1),
    r = {
      id: "notice-request",
      period: s.active,
      staff: "n1",
      type: "R",
      day: 19,
      end: 19,
      status: "Pending",
      submittedAt: "2026-11-20T00:00:00Z",
    };
  assert.doesNotThrow(() => assertRONotice(s, r));
  s.requests.push(r);
  assert.equal(
    approveRequest(s, r.id, true).requests.at(-1).status,
    "Approved",
  );
  r.submittedAt = "2026-12-02T00:00:00Z";
  assert.throws(() => approveRequest(s, r.id, true), /calendar month/);
});
test("prepared rosters and their successors start on Sunday", () => {
  const s = migrateStaffing(seed(1));
  assert.equal(s.periods[0].start, "2026-12-06");
  for (const p of s.periods)
    assert.equal(new Date(p.start + "T12:00:00Z").getUTCDay(), 0);
  const next = simulateNextPeriod(s, 1);
  assert.equal(
    next.periods.find((p) => p.id === next.active).start,
    "2027-01-03",
  );
});
test("new rosters reject a Thursday start", () => {
  assert.throws(() => newPeriod(seed(1), "2027-01-07", 28), /Sunday/);
});
test("calendar alignment preserves Christmas leave dates, balances and prior roster history", () => {
  let old = seed(2);
  old.periods[0].start = "2026-12-03";
  delete old.calendarRevision;
  for (const r of old.requests) {
    r.day += 3;
    r.end += 3;
  }
  old.staff[0].pto = 72;
  const updated = migrateStaffing(old),
    p = updated.periods.find((p) => p.start === "2026-12-06");
  assert.ok(p);
  assert.equal(updated.staff[0].pto, 72);
  assert.equal(p.cells["n1:19"].code, "R");
  assert.ok(updated.archivedPeriods.some((p) => p.start === "2026-12-03"));
  assert.ok(
    updated.periods.every(
      (p) => new Date(p.start + "T12:00:00Z").getUTCDay() === 0,
    ),
  );
});
test("unapproved short-night clocks are absent from active rosters", () => {
  const s = seed(1);
  for (const code of ["n4", "N4", "n8", "n", "l"]) {
    assert.equal(s.shifts[code], undefined);
    for (const p of s.periods)
      assert.equal(
        Object.values(p.cells).some((c) => c.code === code),
        false,
      );
  }
  assert.equal(validate(s).safe, true);
});
test("overtime covers shortages without removing days off", () => {
  for (let seedNumber = 0; seedNumber < 10; seedNumber++) {
    const s = seed(seedNumber),
      v = validate(s);
    for (const n of s.staff)
      for (const w of weeklyStats(s, n)) {
        assert.ok(w.paidHours >= 40);
        assert.ok(w.paidHours <= 48);
        assert.equal(w.offDays, 3);
        assert.ok(w.maxConsecutive <= 3);
      }
    assert.ok(v.overtimeTotal > 0);
    assert.equal(v.hoursIssues.length, 0);
    assert.equal(v.restIssues.length, 0);
    assert.equal(v.safe, true, "seed " + seedNumber);
  }
});
test("the generator does not add overtime when regular coverage is sufficient", () => {
  let s = seed(1);
  s.settings.day = 1;
  s.settings.night = 1;
  for (const n of s.staff) n.qualified = true;
  s = fillRoster(s, false, false, 1);
  assert.equal(validate(s).safe, true);
  assert.equal(validate(s).overtimeTotal, 0);
});
test("every nurse works forty hours with three full days off each week", () => {
  for (let seedNumber = 0; seedNumber < 10; seedNumber++) {
    let s = seed(seedNumber);
    s.settings.allowOvertime = false;
    s = fillRoster(s, false, false, seedNumber);
    for (const n of s.staff)
      for (const w of weeklyStats(s, n)) {
        assert.equal(w.hours, 40, `${n.name} week ${w.week}`);
        assert.equal(w.workedDays, 4);
        assert.equal(w.offDays, 3);
        assert.equal(w.longShifts, 3);
        assert.equal(w.shortShifts, 1);
      }
    assert.equal(validate(s).restIssues.length, 0);
    assert.equal(validate(s).hoursIssues.length, 0);
    assert.equal(validate(s).safe, false);
    assert.ok(validate(s).days.some((d) => d.day < 2 || d.night < 2));
  }
});
test("a seventh workday and excess weekly hours are flagged instead of being called safe", () => {
  const s = seed(20);
  for (let day = 0; day < 7; day++)
    s.periods[0].cells[`n5:${day}`] = { code: "D", charge: false };
  const v = validate(s);
  assert.ok(v.hoursIssues.some((x) => x.staff === "n5"));
  assert.ok(v.restIssues.some((x) => x.staff === "n5"));
  assert.equal(v.safe, false);
});
test("paid leave reduces the worked-hours requirement instead of adding extra work", () => {
  let s = seed(12);
  s.requests.push({
    id: "paid-leave",
    period: s.active,
    staff: "n1",
    type: "PTO",
    day: 0,
    end: 0,
    hours: 12,
    status: "Pending",
  });
  s = approveRequest(s, "paid-leave", true);
  s.settings.allowOvertime = false;
  s = fillRoster(s, false, false, 12);
  const week = weeklyStats(s, s.staff[0])[0];
  assert.equal(week.hours, 28);
  assert.equal(week.leaveHours, 12);
  assert.equal(week.paidHours, 40);
  assert.ok(week.offDays >= 3);
  assert.equal(validate(s).hoursIssues.length, 0);
});
test("no-work code cannot be configured to add worked hours", () => {
  const s = seed();
  s.shifts.OFF.hours = 8;
  assert.throws(() => checkState(s), /zero worked hours/);
});
test("slash is zero work and remains off when the roster is simulated again", () => {
  let s = seed();
  s = editCell(s, "n1", 0, "/", true);
  assert.equal(s.periods[0].cells["n1:0"].code, "OFF");
  assert.equal(s.periods[0].cells["n1:0"].charge, false);
  s = fillRoster(s);
  assert.equal(s.periods[0].cells["n1:0"].code, "OFF");
});
test("next 28-day simulation follows current period without changing prior edits", () => {
  let s = seed();
  const old = s.active,
    p = s.periods.find((p) => p.id === old);
  const before = JSON.stringify(p);
  s = simulateNextPeriod(s, 1234);
  const next = s.periods.find((p) => p.id === s.active);
  assert.equal(next.days, 28);
  const expected = new Date(p.start + "T12:00:00Z");
  expected.setUTCDate(expected.getUTCDate() + 28);
  assert.equal(next.start, expected.toISOString().slice(0, 10));
  assert.equal(JSON.stringify(s.periods.find((p) => p.id === old)), before);
  assert.equal(validate(s).hoursIssues.length, 0);
  assert.equal(validate(s).restIssues.length, 0);
});
test("seeded simulations vary while respecting weekly hours, rest and approved leave", () => {
  const s = seed();
  const a = fillRoster(s, false, false, 10),
    b = fillRoster(s, false, false, 20);
  assert.notEqual(
    JSON.stringify(a.periods[0].cells),
    JSON.stringify(b.periods[0].cells),
  );
  for (let i = 0; i < 25; i++) {
    const generated = fillRoster(s, false, false, i);
    assert.equal(validate(generated).hoursIssues.length, 0, "hours seed " + i);
    assert.equal(validate(generated).restIssues.length, 0, "rest seed " + i);
    for (const r of generated.requests.filter(
      (r) =>
        r.period === generated.active &&
        r.status === "Approved" &&
        r.type !== "Swap",
    ))
      for (let d = r.day; d <= r.end; d++)
        assert.equal(
          generated.periods.find((p) => p.id === generated.active).cells[
            `${r.staff}:${d}`
          ].code,
          r.type,
        );
  }
});
test("default team contains eight nurses", () => {
  assert.equal(seed().staff.length, 8);
});
test("mostly twelve-hour shifts retain Christmas requests and Thanksgiving history", () => {
  const s = seed(),
    p = s.periods[0],
    v = validate(s);
  const codes = new Set(Object.values(p.cells).map((c) => c.code));
  for (const code of ["D", "N", "R"]) assert.ok(codes.has(code), code);
  const christmas = 19;
  for (const id of ["n1", "n2"])
    assert.equal(p.cells[`${id}:${christmas}`].code, "R");
  for (const id of ["n7", "n8"])
    assert.equal(p.cells[`${id}:${christmas}`].code === "R", false);
  assert.equal(v.safe, true);
  assert.equal(v.hoursIssues.length, 0);
  assert.equal(v.restIssues.length, 0);
  assert.equal(s.shifts.n4, undefined);
  assert.equal(s.shifts.N4, undefined);
  assert.equal(s.shifts.n, undefined);
  assert.equal(s.shifts.n8, undefined);
  const next = fillRoster(s);
  assert.equal(next.previousSchedules.length, 1);
});
test("partial shift gaps and missing charge coverage are detected", () => {
  const s = seed(),
    p = s.periods[0];
  p.cells = {};
  p.cells["n1:0"] = { code: "D", charge: true };
  p.cells["n3:0"] = { code: "d", charge: false };
  p.cells["n5:0"] = { code: "e4b", charge: false };
  assert.equal(validate(s).days[0].day, 2);
  s.shifts.e4b.start = "16:00";
  assert.equal(validate(s).days[0].day, 1);
});
test("coverage and charge shortages remain visible instead of creating overtime", () => {
  let s = seed();
  s.settings.allowOvertime = false;
  s = fillRoster(s);
  const v = validate(s);
  assert.equal(s.settings.day, 2);
  assert.equal(s.settings.night, 2);
  assert.equal(v.required, 1344);
  assert.equal(v.available, 1280);
  assert.equal(v.gap, 64);
  assert.equal(v.safe, false);
  assert.equal(v.overtimeTotal, 0);
  assert.equal(v.hoursIssues.length, 0);
  assert.equal(v.restIssues.length, 0);
});
test("hours over the weekly cap are reported", () => {
  const s = seed();
  for (let day = 0; day < 14; day++) delete s.periods[0].cells[`n1:${day}`];
  for (let day = 0; day < 7; day++)
    s.periods[0].cells[`n1:${day}`] = { code: "D", charge: false };
  assert.equal(
    hours(s, s.staff[0], s.periods[0], 0, 14) - s.staff[0].target,
    4,
  );
  s.settings.allowOvertime = false;
  assert.equal(validate(s).safe, false);
  assert.ok(validate(s).unmet.some((n) => n.id === "n1"));
});
test("existing schedules migrate staffing once and retain removed staff records", () => {
  const s = seed();
  delete s.staffingRevision;
  s.staff.push({
    id: "n9",
    name: "Ava Reed",
    qualified: false,
    pto: 72,
    target: 80,
    group: "day",
  });
  s.periods[0].cells["n9:0"] = { code: "D", charge: false };
  s.staff[0].pto = 77;
  s.settings.day = 4;
  s.settings.night = 4;
  const updated = migrateStaffing(s);
  assert.equal(updated.staff.length, 8);
  assert.equal(updated.staff[0].pto, 77);
  assert.equal(updated.settings.day, 2);
  assert.equal(updated.archivedStaff[0].staff.pto, 72);
  assert.equal(updated.archivedStaff[0].assignments.p1["n9:0"].code, "D");
  updated.settings.day = 3;
  assert.equal(migrateStaffing(updated).settings.day, 3);
});
test("two pay periods independently require 80 hours rather than just a 160h total", () => {
  const s = seed();
  s.periods[0].cells = {};
  s.shifts.T = { label: "Test shift", hours: 8, unpaidMinutes: 0 };
  for (let day = 0; day < 20; day++)
    s.periods[0].cells["n1:" + day] = { code: "T", charge: false };
  assert.equal(hours(s, s.staff[0]), 160);
  assert.equal(hours(s, s.staff[0], s.periods[0], 0, 14), 112);
  assert.ok(validate(s).unmet.some((n) => n.id === "n1"));
  assert.equal(s.periods[0].days, 28);
});
test("infeasible staffing is explicit and shifts retain case and exact durations", () => {
  const s = seed();
  const v = validate(s);
  assert.equal(v.required, 1344);
  assert.equal(v.available, 1280);
  assert.equal(v.gap, 64);
  assert.equal(s.shifts.e4.hours, 4.25);
  assert.equal(s.shifts.E4.start, "15:00");
  assert.equal(s.shifts.e4b.hours, 4.5);
  assert.equal(s.shifts.D.hours, 12.5);
});
test("charge requires qualification; editing published period reopens draft", () => {
  let s = seed();
  assert.throws(() => editCell(s, "n3", 0, "D", true));
  s.periods[0].status = "Published";
  s = editCell(s, "n1", 0, "D", true);
  assert.equal(s.periods[0].status, "Draft");
  assert.equal(s.periods[0].cells["n1:0"].charge, true);
});
test("PTO approval debits once and refuses insufficient balance", () => {
  let s = seed();
  s.requests = [
    {
      id: "r",
      type: "PTO",
      staff: "n1",
      day: 0,
      end: 1,
      hours: 16,
      period: s.active,
      status: "Pending",
    },
  ];
  s = approveRequest(s, "r", true);
  assert.equal(s.staff[0].pto, 64);
  assert.equal(s.periods[0].cells["n1:0"].code, "PTO");
  assert.throws(() => approveRequest(s, "r", true));
  s.requests.push({
    id: "r2",
    type: "PTO",
    staff: "n1",
    day: 2,
    end: 2,
    hours: 100,
    period: s.active,
    status: "Pending",
  });
  assert.throws(() => approveRequest(s, "r2", true));
});
test("swaps are atomic and reject stale roster requests", () => {
  let s = seed();
  s = editCell(s, "n1", 0, "D", true);
  s = editCell(s, "n2", 0, "N", false);
  s.requests = [
    {
      id: "x",
      type: "Swap",
      staff: "n1",
      other: "n2",
      day: 0,
      period: s.active,
      status: "Pending",
      expected: ["D", "N"],
    },
  ];
  s = approveRequest(s, "x", true);
  assert.equal(s.periods[0].cells["n1:0"].code, "N");
  assert.equal(s.periods[0].cells["n2:0"].code, "D");
  s.requests.push({ ...s.requests[0], id: "y", status: "Pending" });
  assert.throws(() => approveRequest(s, "y", true));
});
test("new periods preserve previous schedules and do not repeat PTO deductions", () => {
  let s = seed();
  let old = s.active;
  s = newPeriod(s, "2026-12-20", 14, true);
  assert.equal(s.periods.length, 2);
  assert.notEqual(old, s.active);
  assert.equal(s.periods[0].start, "2026-12-06");
  assert.equal(s.staff[0].pto, 80);
});
