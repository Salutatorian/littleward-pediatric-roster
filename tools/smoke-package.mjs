import { spawn, spawnSync } from "node:child_process";
import { mkdtemp, rm, chmod } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import assert from "node:assert/strict";
const root = resolve(process.argv[2]);
const runtime = join(
  root,
  "runtime",
  process.platform === "win32" ? "node.exe" : "node",
);
if (process.platform !== "win32") {
  await chmod(runtime, 0o755);
  assert.equal(
    spawnSync("/bin/bash", ["-n", join(root, "Start-Scheduler.command")])
      .status,
    0,
  );
}
assert.equal(spawnSync(runtime, ["--version"]).status, 0);
const data = await mkdtemp(join(tmpdir(), "scheduler-package-"));
const child = spawn(runtime, ["launch.mjs"], {
  cwd: root,
  env: {
    ...process.env,
    PORT: "4195",
    DATA_DIR: data,
    SCHEDULER_NO_BROWSER: "1",
    ADMIN_PASSWORD: "",
  },
  stdio: ["ignore", "pipe", "pipe"],
});
let output = "";
child.stdout.on("data", (x) => {
  output += x;
});
child.stderr.on("data", (x) => {
  output += x;
});
try {
  let ready = false;
  for (let i = 0; i < 120; i++) {
    if (child.exitCode !== null) throw Error(output);
    try {
      const response = await fetch("http://localhost:4195/api/setup-status");
      assert.deepEqual(await response.json(), {
        required: true,
        canSetup: true,
      });
      ready = true;
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  assert.ok(ready, output);
  const setup = await fetch("http://localhost:4195/api/setup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password: "package-smoke-test-only-123" }),
  });
  assert.equal(setup.status, 201);
  const login = await fetch("http://localhost:4195/api/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      username: "manager",
      password: "package-smoke-test-only-123",
    }),
  });
  assert.equal(login.status, 200);
  const snapshot = await fetch("http://localhost:4195/api/state", {
    headers: { cookie: login.headers.get("set-cookie").split(";")[0] },
  });
  assert.equal((await snapshot.json()).state.staff.length, 8);
  assert.equal((await fetch("http://localhost:4195/")).status, 200);
  console.log(
    "Portable runtime, launcher, first setup, login and roster verified.",
  );
} finally {
  const done = new Promise((r) => child.once("exit", r));
  if (child.exitCode === null) {
    child.kill();
    await done;
  }
  await rm(data, { recursive: true, force: true });
}
