import http from "node:http";
import { DatabaseSync } from "node:sqlite";
import {
  randomBytes,
  scryptSync,
  timingSafeEqual,
  createHash,
} from "node:crypto";
import { readFile, mkdir } from "node:fs/promises";
import { resolve, extname } from "node:path";
import {
  seed,
  checkState,
  validate,
  migrateStaffing,
} from "./public/domain.mjs";
await mkdir(process.env.DATA_DIR || "data", { recursive: true });
const db = new DatabaseSync(
  resolve(process.env.DATA_DIR || "data", "littleward.sqlite"),
);
db.exec(
  "PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS roster(id INTEGER PRIMARY KEY,version INTEGER NOT NULL,body TEXT NOT NULL); CREATE TABLE IF NOT EXISTS users(name TEXT PRIMARY KEY,salt TEXT,hash TEXT,role TEXT,staff TEXT); CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,name TEXT,expires INTEGER); CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY,at TEXT,actor TEXT,action TEXT,version INTEGER,before TEXT,after TEXT);",
);
if (!db.prepare("SELECT id FROM roster").get())
  db.prepare("INSERT INTO roster VALUES(1,0,?)").run(JSON.stringify(seed()));
const initial = db.prepare("SELECT * FROM roster WHERE id=1").get();
const original = JSON.parse(initial.body),
  updated = migrateStaffing(original);
if (updated !== original) {
  const entry = {
    at: new Date().toISOString(),
    actor: "System",
    action: "Set staffing to 8 nurses, minimum 2 day and 2 night",
    version: initial.version + 1,
  };
  updated.history = [entry, ...updated.history];
  checkState(updated);
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare("UPDATE roster SET body=?,version=? WHERE id=1").run(
      JSON.stringify(updated),
      entry.version,
    );
    db.prepare(
      "INSERT INTO audit(at,actor,action,version,before,after) VALUES(?,?,?,?,?,?)",
    ).run(
      entry.at,
      entry.actor,
      entry.action,
      entry.version,
      initial.body,
      JSON.stringify(updated),
    );
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
function addUser(name, password, role, staff) {
  if (
    !/^[a-zA-Z0-9_.-]{3,40}$/.test(name) ||
    typeof password !== "string" ||
    password.length < 12
  )
    throw Error(
      "Username: 3–40 letters/numbers; password: at least 12 characters",
    );
  const salt = randomBytes(16).toString("hex");
  db.prepare("INSERT INTO users VALUES(?,?,?,?,?)").run(
    name,
    salt,
    scryptSync(password, salt, 64).toString("hex"),
    role,
    staff || null,
  );
}
if (!db.prepare("SELECT name FROM users").get() && process.env.ADMIN_PASSWORD)
  addUser("manager", process.env.ADMIN_PASSWORD, "manager", null);
const json = (res, status, data) => {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(data));
};
const snapshot = () => {
  const r = db.prepare("SELECT * FROM roster WHERE id=1").get();
  return { version: r.version, state: JSON.parse(r.body) };
};
const attempts = new Map();
http
  .createServer(async (req, res) => {
    try {
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Referrer-Policy", "same-origin");
      res.setHeader(
        "Content-Security-Policy",
        "default-src 'self'; style-src 'self'; script-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'",
      );
      const url = new URL(req.url, "http://localhost");
      if (url.pathname.startsWith("/api/")) {
        if (
          req.headers.origin &&
          req.headers.origin !==
            `${process.env.PUBLIC_ORIGIN || "http://" + req.headers.host}`
        )
          return json(res, 403, { error: "Origin rejected" });
        let body = {};
        if (["POST", "PUT"].includes(req.method)) {
          let raw = "";
          for await (const chunk of req) {
            raw += chunk;
            if (raw.length > 2e6)
              return json(res, 413, { error: "Document too large" });
          }
          body = JSON.parse(raw || "{}");
        }
        if (url.pathname === "/api/login" && req.method === "POST") {
          const ip = req.socket.remoteAddress,
            rate = attempts.get(ip) || { count: 0, until: Date.now() + 600000 };
          if (rate.until < Date.now()) {
            rate.count = 0;
            rate.until = Date.now() + 600000;
          }
          attempts.set(ip, rate);
          if (++rate.count > 12)
            return json(res, 429, {
              error: "Too many attempts. Try again in 10 minutes.",
            });
          const u = db
            .prepare("SELECT * FROM users WHERE name=?")
            .get(body.username);
          const hash = scryptSync(
            String(body.password || ""),
            u?.salt || "dummy",
            64,
          );
          if (!u || !timingSafeEqual(hash, Buffer.from(u.hash, "hex")))
            return json(res, 401, {
              error:
                "Invalid credentials. First launch requires ADMIN_PASSWORD.",
            });
          rate.count = 0;
          const token = randomBytes(32).toString("hex");
          db.prepare("INSERT INTO sessions VALUES(?,?,?)").run(
            createHash("sha256").update(token).digest("hex"),
            u.name,
            Date.now() + 8 * 3600000,
          );
          res.setHeader(
            "Set-Cookie",
            `lw=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800${process.env.PUBLIC_ORIGIN?.startsWith("https:") ? "; Secure" : ""}`,
          );
          return json(res, 200, { name: u.name, role: u.role, staff: u.staff });
        }
        const token = (req.headers.cookie || "").match(
          /(?:^|; )lw=([a-f0-9]+)/,
        )?.[1];
        const session =
          token &&
          db
            .prepare(
              "SELECT u.name,u.role,u.staff FROM sessions s JOIN users u ON s.name=u.name WHERE s.token=? AND s.expires>?",
            )
            .get(createHash("sha256").update(token).digest("hex"), Date.now());
        if (!session)
          return json(res, 401, { error: "Sign in to shared workspace" });
        if (url.pathname === "/api/me") return json(res, 200, session);
        if (url.pathname === "/api/logout") {
          db.prepare("DELETE FROM sessions WHERE token=?").run(
            createHash("sha256").update(token).digest("hex"),
          );
          res.setHeader(
            "Set-Cookie",
            "lw=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0",
          );
          return json(res, 200, { ok: true });
        }
        if (url.pathname === "/api/state" && req.method === "GET")
          return json(res, 200, snapshot());
        if (url.pathname === "/api/state" && req.method === "PUT") {
          const old = snapshot();
          if (body.version !== old.version) return json(res, 409, old);
          checkState(body.state);
          for (const p of body.state.periods)
            if (
              p.status === "Published" &&
              !validate({ ...body.state, active: p.id }).safe
            )
              throw Error(
                "Published roster fails coverage or pay-period hour validation",
              );
          if (session.role !== "manager") {
            const a = structuredClone(old.state),
              b = structuredClone(body.state);
            delete a.requests;
            delete b.requests;
            delete a.history;
            delete b.history;
            const before = old.state.requests,
              after = body.state.requests;
            if (
              JSON.stringify(a) !== JSON.stringify(b) ||
              after.length !== before.length + 1 ||
              JSON.stringify(after.slice(0, -1)) !== JSON.stringify(before) ||
              after.at(-1).staff !== session.staff ||
              after.at(-1).status !== "Pending"
            )
              return json(res, 403, {
                error: "Nurses can submit only their own requests",
              });
          }
          const entry = {
            at: new Date().toISOString(),
            actor: session.name,
            action: String(body.action || "Updated workspace").slice(0, 200),
            version: old.version + 1,
          };
          body.state.history = [entry, ...old.state.history].slice(0, 500);
          db.exec("BEGIN IMMEDIATE");
          try {
            const r = db
              .prepare(
                "UPDATE roster SET body=?,version=version+1 WHERE id=1 AND version=?",
              )
              .run(JSON.stringify(body.state), old.version);
            if (r.changes !== 1) throw Error("Concurrent update");
            db.prepare(
              "INSERT INTO audit(at,actor,action,version,before,after) VALUES(?,?,?,?,?,?)",
            ).run(
              entry.at,
              entry.actor,
              entry.action,
              entry.version,
              JSON.stringify(old.state),
              JSON.stringify(body.state),
            );
            db.exec("COMMIT");
          } catch (e) {
            db.exec("ROLLBACK");
            throw e;
          }
          return json(res, 200, snapshot());
        }
        if (
          url.pathname === "/api/users" &&
          req.method === "POST" &&
          session.role === "manager"
        ) {
          if (!snapshot().state.staff.some((n) => n.id === body.staff))
            return json(res, 400, { error: "Select a staff member" });
          addUser(body.username, body.password, "nurse", body.staff);
          return json(res, 201, { ok: true });
        }
        if (url.pathname === "/api/audit" && session.role === "manager")
          return json(
            res,
            200,
            db
              .prepare(
                "SELECT id,at,actor,action,version FROM audit ORDER BY id DESC LIMIT 500",
              )
              .all(),
          );
        return json(res, 404, { error: "Endpoint not found" });
      }
      if (!["GET", "HEAD"].includes(req.method))
        return json(res, 405, { error: "Method not allowed" });
      const file = resolve(
        "public",
        "." +
          (url.pathname === "/"
            ? "/index.html"
            : decodeURIComponent(url.pathname)),
      );
      if (
        !file.startsWith(resolve("public") + String.fromCharCode(92)) &&
        !file.startsWith(resolve("public") + "/")
      )
        return json(res, 403, { error: "Forbidden" });
      try {
        const data = await readFile(file);
        const types = {
          ".html": "text/html",
          ".mjs": "text/javascript",
          ".js": "text/javascript",
          ".css": "text/css",
          ".webmanifest": "application/manifest+json",
          ".svg": "image/svg+xml",
          ".png": "image/png",
        };
        res.writeHead(200, {
          "Content-Type": types[extname(file)] || "application/octet-stream",
          "Cache-Control": "no-cache",
        });
        res.end(data);
      } catch {
        return json(res, 404, { error: "Not found" });
      }
    } catch (e) {
      json(res, 400, { error: e.message });
    }
  })
  .listen(
    Number(process.env.PORT || 4173),
    process.env.HOST || "127.0.0.1",
    () =>
      console.log(`Littleward: http://localhost:${process.env.PORT || 4173}`),
  );
