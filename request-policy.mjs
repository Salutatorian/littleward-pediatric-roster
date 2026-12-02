import {
  copy,
  assertRONotice,
  roIsLocked,
  localDate,
  requestedDate,
} from "./public/domain.mjs";
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function requireOpen(s, r, at) {
  if (roIsLocked(s, r, at))
    throw Error("RO changes are locked within the next 29 days");
}
function dateChanged(a, b) {
  return (
    a.period !== b.period ||
    a.day !== b.day ||
    a.end !== b.end ||
    a.type !== b.type ||
    a.staff !== b.staff
  );
}
export function authorizeRequestUpdate(old, next, actor, at = new Date()) {
  const s = copy(next),
    now = new Date(at).toISOString(),
    before = new Map(old.requests.map((r) => [r.id, r])),
    sourceState = {
      ...old,
      periods: [...old.periods, ...(old.archivedPeriods || [])],
    },
    legacyCopies = new Set();
  if (actor.role !== "manager") {
    const a = copy(old),
      b = copy(s);
    for (const x of [a, b]) {
      delete x.requests;
      delete x.history;
      delete x.active;
    }
    if (!same(a, b))
      throw Error("Nurses cannot edit roster assignments, staff or rules");
    const removed = old.requests.filter(
      (r) => !s.requests.some((n) => n.id === r.id),
    );
    if (removed.length) throw Error("Use Withdraw to cancel a pending request");
    const changed = s.requests.filter(
      (r) => !before.has(r.id) || !same(r, before.get(r.id)),
    );
    if (changed.length > 1) throw Error("Submit one request change at a time");
    for (const r of changed) {
      const prior = before.get(r.id);
      if (
        r.staff !== actor.staff ||
        (r.status !== "Pending" && r.status !== "Withdrawn")
      )
        throw Error("You can change only your own pending requests");
      if (!prior) {
        if (r.status !== "Pending") throw Error("New requests must be pending");
        r.submittedAt = now;
        delete r.modifiedAt;
        delete r.withdrawnAt;
        delete r.receivedDateRecorded;
        if (r.type === "Swap") requireOpen(s, r, at);
      } else {
        if (
          prior.type !== "R" ||
          prior.status !== "Pending" ||
          r.type !== "R" ||
          r.staff !== prior.staff
        )
          throw Error("Only your pending RO requests can be changed");
        requireOpen(old, prior, at);
        if (r.submittedAt !== prior.submittedAt)
          throw Error("Received date cannot be changed");
        const allowed = [
          "period",
          "day",
          "end",
          "status",
          "modifiedAt",
          "withdrawnAt",
        ];
        const left = copy(prior),
          right = copy(r);
        for (const key of allowed) {
          delete left[key];
          delete right[key];
        }
        if (!same(left, right))
          throw Error("Only request dates or withdrawal may be changed");
        if (r.status === "Withdrawn") {
          if (dateChanged(prior, r))
            throw Error("Withdrawal must preserve the original request dates");
          r.withdrawnAt = now;
        } else if (dateChanged(prior, r)) {
          r.modifiedAt = now;
          requireOpen(s, r, at);
        } else {
          r.modifiedAt = prior.modifiedAt;
        }
      }
    }
  } else {
    for (const prior of old.requests.filter((r) => r.type === "R")) {
      const r = s.requests.find((r) => r.id === prior.id);
      if (!r) {
        requireOpen(old, prior, at);
        continue;
      }
      if (
        dateChanged(prior, r) ||
        (prior.status === "Approved" && !["Approved"].includes(r.status))
      ) {
        requireOpen(old, prior, at);
        if (r.type === "R") requireOpen(s, r, at);
      }
    }
    for (const r of s.requests) {
      const prior = before.get(r.id);
      if (prior) {
        if (prior.submittedAt && r.submittedAt !== prior.submittedAt)
          throw Error("Received date cannot be changed");
        if (!prior.submittedAt && r.submittedAt) {
          if (
            !r.receivedDateRecorded ||
            localDate(r.submittedAt) > localDate(at)
          )
            throw Error("Record a valid original received date");
        }
        if (dateChanged(prior, r)) r.modifiedAt = now;
        else r.modifiedAt = prior.modifiedAt;
      } else {
        const source = [...old.requests, ...(old.archivedRequests || [])].find(
          (existing) =>
            existing.id === r.carriedFrom &&
            existing.staff === r.staff &&
            existing.type === r.type &&
            existing.status === "Approved",
        );
        if (
          source &&
          requestedDate(s, r) >= requestedDate(sourceState, source) &&
          requestedDate(s, { ...r, day: r.end }) <=
            requestedDate(sourceState, { ...source, day: source.end })
        ) {
          r.submittedAt = source.submittedAt;
          r.modifiedAt = source.modifiedAt;
          if (!source.submittedAt) legacyCopies.add(r.id);
        } else r.submittedAt = r.submittedAt || now;
        if (r.submittedAt && new Date(r.submittedAt) > new Date(at))
          throw Error("Received date cannot be in the future");
      }
    }
  }
  for (const r of s.requests)
    if (r.type === "R" && ["Pending", "Approved"].includes(r.status)) {
      const prior = before.get(r.id),
        legacyApproved =
          prior?.status === "Approved" &&
          !prior.submittedAt &&
          !r.submittedAt &&
          !dateChanged(prior, r),
        carriedLegacy = legacyCopies.has(r.id);
      if (!legacyApproved && !carriedLegacy) assertRONotice(s, r);
    }
  for (const prior of old.requests.filter(
    (r) => r.type === "R" && r.status === "Approved" && roIsLocked(old, r, at),
  )) {
    const p = s.periods.find((p) => p.id === prior.period);
    if (!p) continue;
    for (let day = prior.day; day <= prior.end; day++) {
      const c = p.cells[`${prior.staff}:${day}`];
      if (c && s.shifts[c.code]?.hours)
        throw Error("Approved RO is locked within the next 29 days");
    }
  }
  if (s.periods.some((p) => p.id === old.active)) s.active = old.active;
  return s;
}
