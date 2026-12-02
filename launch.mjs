import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
process.chdir(fileURLToPath(new URL(".", import.meta.url)));
process.env.HOST ||= "0.0.0.0";
process.env.PORT ||= "4173";
await import("./server.mjs");
const url = `http://localhost:${process.env.PORT}`;
console.log(
  `Scheduler: ${url}\nKeep this window open while using the scheduler.`,
);
if (!process.env.SCHEDULER_NO_BROWSER) {
  const command = process.platform === "win32" ? "rundll32.exe" : "open";
  const args =
    process.platform === "win32" ? ["url.dll,FileProtocolHandler", url] : [url];
  const browser = spawn(command, args, {
    detached: true,
    stdio: "ignore",
    windowsHide: true,
  });
  browser.on("error", () => console.log(`Open ${url} in your browser.`));
  browser.unref();
}
