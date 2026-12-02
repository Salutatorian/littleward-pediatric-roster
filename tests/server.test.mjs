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
    n.state.requests.push({
      id: "nurse-request",
      staff: "n1",
      period: n.state.active,
      type: "R",
      day: 0,
      end: 0,
      status: "Pending",
    });
    assert.equal((await call("state", "PUT", n, nurse)).status, 200);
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
