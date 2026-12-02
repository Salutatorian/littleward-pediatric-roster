import { test } from "node:test";
import assert from "node:assert/strict";
import {
  seed,
  validate,
  editCell,
  approveRequest,
  newPeriod,
  hours,
} from "../public/domain.mjs";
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
  assert.equal(v.required, 2688);
  assert.equal(v.available, 1440);
  assert.equal(v.gap, 1248);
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
  assert.equal(s.periods[0].start, "2026-12-02");
  assert.equal(s.staff[0].pto, 80);
});
