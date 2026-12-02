import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import http from "node:http";

test("first manager setup is local, validates passwords and runs only once", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "scheduler-setup-"));
  const child = spawn(process.execPath, ["server.mjs"], {
    env: { ...process.env, PORT: "4193", DATA_DIR: dir, ADMIN_PASSWORD: "" },
    stdio: "pipe",
  });
  try {
    await new Promise((resolve, reject) => {
      child.stdout.on("data", (chunk) => {
        if (chunk.toString().includes("Littleward:")) resolve();
      });
      child.once("error", reject);
      child.once("exit", () => reject(Error("Setup server exited")));
    });
    const call = (route, body, host) => {
      if (host)
        return new Promise((resolve, reject) => {
          const req = http.request(
            "http://localhost:4193/api/" + route,
            {
              method: "POST",
              headers: { Host: host, "Content-Type": "application/json" },
            },
            (res) => {
              res.resume();
              res.on("end", () => resolve({ status: res.statusCode }));
            },
          );
          req.on("error", reject);
          req.end(JSON.stringify(body));
        });
      return fetch("http://localhost:4193/api/" + route, {
        method: body ? "POST" : "GET",
        headers: {
          "Content-Type": "application/json",
          ...(host ? { Host: host } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    };
    assert.deepEqual(await (await call("setup-status")).json(), {
      required: true,
      canSetup: true,
    });
    assert.equal(
      (
        await call(
          "setup",
          { password: "setup-test-password-123" },
          "untrusted.example:4193",
        )
      ).status,
      403,
    );
    assert.equal((await call("setup", { password: "short" })).status, 400);
    assert.equal(
      (await call("setup", { password: "setup-test-password-123" })).status,
      201,
    );
    assert.equal((await call("setup-status")).status, 200);
    assert.equal((await (await call("setup-status")).json()).required, false);
    assert.equal(
      (await call("setup", { password: "replacement-test-password" })).status,
      409,
    );
    const login = await call("login", {
      username: "manager",
      password: "setup-test-password-123",
    });
    assert.equal(login.status, 200);
    assert.ok(login.headers.get("set-cookie"));
  } finally {
    const exited = new Promise((resolve) => child.once("exit", resolve));
    child.kill();
    await exited;
    await rm(dir, { recursive: true, force: true });
  }
});
