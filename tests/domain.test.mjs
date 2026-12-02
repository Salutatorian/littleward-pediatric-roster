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
} from "../public/domain.mjs";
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
  assert.equal(validate(s).safe, true);
});
test("seeded simulations vary while maintaining precise coverage and approved leave", () => {
  const s = seed();
  const a = fillRoster(s, false, false, 10),
    b = fillRoster(s, false, false, 20);
  assert.notEqual(
    JSON.stringify(a.periods[0].cells),
    JSON.stringify(b.periods[0].cells),
  );
  for (let i = 0; i < 25; i++) {
    const generated = fillRoster(s, false, false, i);
    assert.equal(validate(generated).safe, true, "seed " + i);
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
test("short shifts combine into continuous coverage and Christmas requests respect Thanksgiving history", () => {
  const s = seed(),
    p = s.periods[0],
    v = validate(s);
  const codes = new Set(Object.values(p.cells).map((c) => c.code));
  for (const code of ["D", "d", "N", "n", "n4", "R"])
    assert.ok(codes.has(code), code);
  const christmas = 22;
  for (const id of ["n1", "n2"])
    assert.equal(p.cells[`${id}:${christmas}`].code, "R");
  for (const id of ["n7", "n8"])
    assert.equal(p.cells[`${id}:${christmas}`].code === "R", false);
  for (const day of v.days) {
    assert.ok(day.day >= 2);
    assert.ok(day.night >= 2);
    assert.ok(day.dayCharge >= 1);
    assert.ok(day.nightCharge >= 1);
  }
  assert.equal(s.shifts.n.start, "19:00");
  assert.equal(s.shifts.n4.start, "03:00");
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
test("two day and two night nurses with one charge per shift are assigned daily", () => {
  const s = seed(),
    v = validate(s);
  assert.equal(s.settings.day, 2);
  assert.equal(s.settings.night, 2);
  for (const day of v.days) {
    assert.equal(day.day, 2);
    assert.equal(day.night, 2);
    assert.equal(day.dayCharge, 1);
    assert.equal(day.nightCharge, 1);
  }
  assert.equal(v.required, 1344);
  assert.equal(v.available, 1280);
  assert.equal(v.gap, 64);
  assert.equal(v.safe, true);
  assert.equal(s.settings.allowOvertime, true);
  assert.ok(v.overtimeTotal >= 148);
  assert.equal(v.unmet.length, 0);
});
test("overtime is calculated per pay period and can be disabled", () => {
  const s = seed();
  for (let day = 0; day < 14; day++) delete s.periods[0].cells[`n1:${day}`];
  for (let day = 0; day < 7; day++)
    s.periods[0].cells[`n1:${day}`] = { code: "D", charge: false };
  assert.equal(
    hours(s, s.staff[0], s.periods[0], 0, 14) - s.staff[0].target,
    7.5,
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
  s.shifts.T = { label: "Test shift", hours: 8 };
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
  s = newPeriod(s, "2026-12-16", 14, true);
  assert.equal(s.periods.length, 2);
  assert.notEqual(old, s.active);
  assert.equal(s.periods[0].start, "2026-12-03");
  assert.equal(s.staff[0].pto, 80);
});
