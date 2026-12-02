import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
test("authenticated API enforces roles, audit, version conflicts, CSRF and persistence", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "littleward-test-"));
  const child = spawn(process.execPath, ["server.mjs"], {
    env: {
      ...process.env,
      PORT: "4191",
      DATA_DIR: dir,
      ADMIN_PASSWORD: "test-password-at-least-12",
    },
    stdio: "pipe",
  });
  try {
    await new Promise((resolve, reject) => {
      child.stdout.on("data", (x) => {
        if (x.toString().includes("Littleward:")) resolve();
      });
      child.once("error", reject);
      child.once("exit", () => reject(Error("server exited")));
    });
    const call = async (url, method = "GET", body, cookie, origin) => {
      const r = await fetch("http://localhost:4191/api/" + url, {
        method,
        headers: {
          "Content-Type": "application/json",
          ...(cookie ? { cookie } : {}),
          ...(origin ? { origin } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      return {
        status: r.status,
        data: await r.json(),
        cookie: r.headers.get("set-cookie")?.split(";")[0],
      };
    };
    assert.equal((await call("state")).status, 401);
    assert.equal((await call("setup-status")).data.required, false);
    assert.equal(
      (await call("setup", "POST", { password: "not-the-setup-password" }))
        .status,
      409,
    );
    const login = await call("login", "POST", {
      username: "manager",
      password: "test-password-at-least-12",
    });
    assert.equal(login.status, 200);
    const cookie = login.cookie;
    assert.equal(
      (
        await call(
          "users",
          "POST",
          {
            username: "nurse1",
            password: "nurse-password-at-least-12",
            staff: "n1",
          },
          cookie,
        )
      ).status,
      201,
    );
    const snap = (await call("state", "GET", null, cookie)).data;
    snap.state.staff[0].pto = 72;
    const futureDate = new Date();
    futureDate.setUTCDate(futureDate.getUTCDate() + 45);
    futureDate.setUTCDate(
      futureDate.getUTCDate() + ((7 - futureDate.getUTCDay()) % 7),
    );
    snap.state.periods.push({
      id: "future-ro",
      start: futureDate.toISOString().slice(0, 10),
      days: 28,
      status: "Draft",
      cells: {},
    });
    assert.equal(
      (
        await call(
          "state",
          "PUT",
          { ...snap, action: "PTO correction" },
          cookie,
          "https://evil.example",
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await call(
          "state",
          "PUT",
          { ...snap, action: "PTO correction" },
          cookie,
        )
      ).status,
      200,
    );
    assert.equal((await call("state", "PUT", snap, cookie)).status, 409);
    const nurse = (
      await call("login", "POST", {
        username: "nurse1",
        password: "nurse-password-at-least-12",
      })
    ).cookie;
    let n = (await call("state", "GET", null, nurse)).data;
    n.state.staff[0].pto = 999;
    assert.equal((await call("state", "PUT", n, nurse)).status, 403);
    n = (await call("state", "GET", null, nurse)).data;
    const bad = structuredClone(n);
    bad.state.requests.push({
      id: "forged-ro",
      staff: "n1",
      period: bad.state.active,
      type: "R",
      day: 0,
      end: 0,
      status: "Pending",
      submittedAt: "2020-01-01T00:00:00Z",
    });
    const rejected = await call("state", "PUT", bad, nurse);
    assert.equal(rejected.status, 400);
    assert.match(rejected.data.error, /calendar month/);
    const controller = new AbortController();
    const eventResponse = await fetch("http://localhost:4191/api/events", {
      headers: { cookie },
      signal: controller.signal,
    });
    assert.equal(eventResponse.status, 200);
    const reader = eventResponse.body.getReader();
    await reader.read();
    n.state.requests.push({
      id: "nurse-request",
      staff: "n1",
      period: "future-ro",
      type: "R",
      day: 0,
      end: 0,
      status: "Pending",
      submittedAt: "2020-01-01T00:00:00Z",
    });
    const accepted = await call("state", "PUT", n, nurse);
    assert.equal(accepted.status, 200);
    assert.ok(
      Math.abs(
        Date.now() -
          new Date(accepted.data.state.requests.at(-1).submittedAt).getTime(),
      ) < 10000,
    );
    const event = await Promise.race([
      reader.read(),
      new Promise((_, reject) => {
        const timer = setTimeout(
          () => reject(Error("No shared update event")),
          5000,
        );
        timer.unref();
      }),
    ]);
    assert.match(
      new TextDecoder().decode(event.value),
      new RegExp('"version":' + accepted.data.version),
    );
    controller.abort();
    await call(
      "users",
      "POST",
      { username: "nurse2", password: "other-nurse-password-12", staff: "n2" },
      cookie,
    );
    const nurse2 = (
      await call("login", "POST", {
        username: "nurse2",
        password: "other-nurse-password-12",
      })
    ).cookie;
    assert.ok(
      (await call("state", "GET", null, nurse2)).data.state.requests.some(
        (r) => r.id === "nurse-request",
      ),
    );
    const history = (await call("audit", "GET", null, cookie)).data;
    assert.equal(history.filter((h) => h.actor !== "System").length, 2);
    assert.equal(history[0].actor, "nurse1");
    assert.equal(
      (await call("state", "GET", null, cookie)).data.state.staff[0].pto,
      72,
    );
  } finally {
    child.kill();
    await new Promise((r) => child.once("close", r));
    await rm(dir, { recursive: true, force: true });
  }
});
