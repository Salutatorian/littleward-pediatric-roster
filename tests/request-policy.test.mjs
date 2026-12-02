import { test } from "node:test";
import assert from "node:assert/strict";
import {
  seed,
  migrateStaffing,
  createRequest,
  editRORequest,
  withdrawRORequest,
  freezeUntil,
  earliestRODate,
} from "../public/domain.mjs";
import { authorizeRequestUpdate } from "../request-policy.mjs";
const now = "2026-12-02T00:00:00Z";
test("next 29 days stay frozen even when a calendar month is shorter", () => {
  const s = seed(1);
  assert.equal(freezeUntil(now), "2026-12-31");
  assert.equal(earliestRODate(s, "2027-01-31T00:00:00Z"), "2027-03-02");
});
test("only the owner can change a future pending RO, and the new notice period is checked", () => {
  let s = migrateStaffing(seed(1));
  const later = s.periods.find((p) => p.start === "2027-01-03");
  s = createRequest(
    s,
    { staff: "n1", type: "R", period: later.id, day: 5, end: 5 },
    now,
  );
  const id = s.requests.at(-1).id;
  assert.throws(
    () =>
      editRORequest(
        s,
        id,
        { day: 6, end: 6 },
        { role: "nurse", staff: "n2" },
        now,
      ),
    /own/,
  );
  const changed = editRORequest(
    s,
    id,
    { day: 6, end: 6 },
    { role: "nurse", staff: "n1" },
    now,
  );
  assert.equal(changed.requests.at(-1).day, 6);
  assert.equal(
    changed.requests.at(-1).submittedAt,
    s.requests.at(-1).submittedAt,
  );
  assert.throws(
    () =>
      withdrawRORequest(
        s,
        id,
        { role: "nurse", staff: "n1" },
        "2026-12-15T00:00:00Z",
      ),
    /29 days/,
  );
  const withdrawn = withdrawRORequest(
    s,
    id,
    { role: "nurse", staff: "n1" },
    now,
  );
  assert.equal(withdrawn.requests.at(-1).status, "Withdrawn");
});
test("backend rejects backdated nurse submissions and locks old dates against moving them out of the window", () => {
  const s = seed(1),
    invalid = structuredClone(s);
  invalid.requests.push({
    id: "forged",
    period: s.active,
    staff: "n1",
    type: "R",
    day: 19,
    end: 19,
    status: "Pending",
    submittedAt: "2026-11-01T00:00:00Z",
  });
  assert.throws(
    () =>
      authorizeRequestUpdate(s, invalid, { role: "nurse", staff: "n1" }, now),
    /calendar month/,
  );
  const old = structuredClone(s);
  old.requests.push({
    id: "timely-pending",
    period: s.active,
    staff: "n1",
    type: "R",
    day: 19,
    end: 19,
    status: "Pending",
    submittedAt: "2026-11-20T00:00:00Z",
  });
  const next = structuredClone(old);
  next.requests.at(-1).day = 27;
  next.requests.at(-1).end = 27;
  assert.throws(
    () =>
      authorizeRequestUpdate(old, next, { role: "nurse", staff: "n1" }, now),
    /29 days/,
  );
});
