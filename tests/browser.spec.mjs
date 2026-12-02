import { test, expect } from "@playwright/test";
test("two prepared periods are editable and next simulation preserves the earlier roster", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator(".sheet-title")).toContainText(
    "December 3, 2026 to December 30, 2026",
  );
  const original = await page.locator("#period").inputValue();
  await page.locator('[data-cell="n1:0"]').click();
  await page.locator('select[name="code"]').selectOption("OFF");
  await page.getByRole("button", { name: "Save assignment" }).click();
  await expect(page.locator('[data-cell="n1:0"]')).toHaveText("/");
  await page.getByRole("button", { name: "Simulate next 28 days" }).click();
  await expect(page.locator(".sheet-title")).toContainText(
    "December 31, 2026 to January 27, 2027",
  );
  await page.getByRole("button", { name: "Simulate next 28 days" }).click();
  await expect(page.locator(".sheet-title")).toContainText(
    "January 28, 2027 to February 24, 2027",
  );
  await page.locator("#period").selectOption(original);
  await expect(page.locator('[data-cell="n1:0"]')).toHaveText("/");
  await page.reload();
  await expect(page.locator('[data-cell="n1:0"]')).toHaveText("/");
});
test("Christmas time off and Thanksgiving history are visible and editable", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator('[data-cell="n1:22"]')).toHaveText("R");
  await expect(page.locator('[data-cell="n2:22"]')).toHaveText("R");
  await page.locator('[data-view="Requests"]').click();
  const amelia = page
    .locator(".holiday-table tbody tr")
    .filter({ hasText: "Amelia Brooks" });
  const zoe = page
    .locator(".holiday-table tbody tr")
    .filter({ hasText: "Zoe Parker" });
  await expect(amelia).toContainText("Worked");
  await expect(amelia).toContainText("Higher");
  await expect(zoe).toContainText("Off");
  await expect(zoe).toContainText("Normal");
  await amelia.getByRole("button", { name: "Edit", exact: true }).click();
  await page.locator('select[name="off"]').selectOption("off");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(amelia).toContainText("Normal");
  await page.locator('[data-view="Roster"]').click();
  await page.getByRole("button", { name: "Fill schedule" }).click();
  await expect(page.locator('[data-cell="n1:22"]')).toHaveText("R");
});
test("each nurse has forty hours and three days off weekly; coverage gaps block publishing", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator(".nurse-name")).toHaveCount(8);
  for (const cell of await page.locator("[data-week]").all()) {
    await expect(cell).toContainText("40");
    await expect(cell).toContainText("3 off");
  }
  await page.getByRole("button", { name: "Publish roster" }).click();
  await expect(
    page.getByRole("heading", { name: "Roster cannot be published yet" }),
  ).toBeVisible();
});
test("saved local rosters use eight staff and new coverage without losing edits", async ({
  page,
}) => {
  await page.goto("/");
  await page.evaluate(async () => {
    const { seed } = await import("./domain.mjs");
    const state = seed();
    delete state.staffingRevision;
    state.staff.push({
      id: "n9",
      name: "Ava Reed",
      qualified: false,
      pto: 72,
      target: 80,
      group: "day",
    });
    state.periods[0].cells["n9:0"] = { code: "D", charge: false };
    state.periods[0].cells["n1:0"] = { code: "e", charge: false };
    state.staff[0].pto = 77;
    state.settings.day = 4;
    state.settings.night = 4;
    localStorage.setItem(
      "lw-local",
      JSON.stringify({ state, version: 0, dirty: false }),
    );
  });
  await page.reload();
  await expect(page.locator(".nurse-name")).toHaveCount(8);
  await expect(page.locator(".staffing-warning")).toContainText(
    "2 day + 2 night",
  );
  await expect(page.locator('[data-cell="n1:0"]')).toHaveText("e");
  const state = await page.evaluate(
    () => JSON.parse(localStorage.getItem("lw-local")).state,
  );
  expect(state.staff[0].pto).toBe(77);
  expect(state.archivedStaff[0].staff.pto).toBe(72);
});
test("roster edits persist offline and approvals debit PTO once", async ({
  page,
  context,
}) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  await expect(page.locator(".shortfall strong")).toHaveText(/^[0-9.]+$/);
  await page.locator('[data-cell="n1:0"]').click();
  await page.locator('select[name="code"]').selectOption("e4");
  await page.locator('input[name="charge"]').uncheck();
  await page.getByRole("button", { name: "Save assignment" }).click();
  await expect(page.locator('[data-cell="n1:0"]')).toHaveText("e4");
  await page.getByRole("button", { name: "Time off / swap request" }).click();
  await page.locator('select[name="type"]').selectOption("PTO");
  await page.locator('input[name="hours"]').fill("8");
  await page.getByRole("button", { name: "Submit request" }).click();
  await page.locator('[data-view="Requests"]').click();
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(
    page.locator(".request-card").filter({ hasText: "PTO" }).locator(".badge"),
  ).toHaveText("Approved");
  await page.locator('[data-view="Team"]').click();
  await expect(page.locator(".balance").first()).toContainText("72");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText("Offline · saved here")).toBeVisible();
  await page.locator('[data-view="Roster"]').click();
  await expect(page.locator('[data-cell="n1:0"]')).toHaveText("PTO");
  await context.setOffline(false);
  expect(errors).toEqual([]);
});
test("mobile layout contains scrolling inside roster and creates reusable period", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "New period", exact: true }).click();
  await page.locator('input[name="start"]').fill("2026-12-16");
  await page
    .getByRole("button", { name: "Create period", exact: true })
    .click();
  await expect(page.locator("#period")).toHaveValue(/.+/);
  expect(await page.locator("#period option").count()).toBe(3);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "../../outputs/littleward-mobile.png",
    fullPage: true,
  });
});
test("desktop presentation and invalid publication warning", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1550, height: 1100 });
  await page.goto("/");
  await page
    .locator(".shift")
    .filter({ has: page.locator("sup") })
    .first()
    .click();
  await page.locator('select[name="code"]').selectOption("OFF");
  await page.locator('input[name="charge"]').uncheck();
  await page.getByRole("button", { name: "Save assignment" }).click();
  await page.getByRole("button", { name: "Publish roster" }).click();
  await expect(
    page.getByRole("heading", { name: "Roster cannot be published yet" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Return to draft" }).click();
  await page.screenshot({
    path: "../../outputs/littleward-desktop.png",
    fullPage: true,
  });
});
test("second pay period edits have independent dates and hours", async ({
  page,
}) => {
  await page.goto("/");

  await expect(page.locator('[data-cell="n1:14"]')).toBeVisible();
  await expect(page.locator('[data-cell="n1:0"]')).toBeVisible();
  const first = await page.locator('[data-cell="n1:0"]').textContent();
  await page.locator('[data-cell="n1:14"]').click();
  await page.locator('select[name="code"]').selectOption("OFF");
  await page.locator('input[name="charge"]').uncheck();
  await page.getByRole("button", { name: "Save assignment" }).click();
  await expect(page.locator('[data-cell="n1:14"]')).toHaveText("/");

  await expect(page.locator('[data-cell="n1:0"]')).toHaveText(first);
});
test("shared mode queues offline changes and requires explicit conflict resolution", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Connect team" }).click();
  await page.locator('input[name="username"]').fill("manager");
  await page
    .locator('input[name="password"]')
    .fill("browser-test-password-only");
  await page
    .getByRole("button", { name: "Sign in to shared workspace" })
    .click();
  await expect(page.locator(".connection")).toHaveText("Shared workspace");
  const snap = await page.evaluate(
    async () => await (await fetch("/api/state")).json(),
  );
  await context.setOffline(true);
  await page.locator('[data-cell="n1:0"]').click();
  await page.locator('select[name="code"]').selectOption("OFF");
  await page.locator('input[name="charge"]').uncheck();
  await page.getByRole("button", { name: "Save assignment" }).click();
  const cookie = (await context.cookies()).find((c) => c.name === "lw");
  const state = structuredClone(snap.state);
  state.staff[0].pto = 77;
  const response = await context.request.put("/api/state", {
    headers: { Cookie: `lw=${cookie.value}` },
    data: { version: snap.version, state, action: "Concurrent manager change" },
  });
  expect(response.status()).toBe(200);
  await context.setOffline(false);
  await expect(
    page.getByRole("heading", { name: "Resolve a sync conflict" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Use server version" }).click();
  const current =
    snap.state.periods.find((p) => p.id === snap.state.active).cells["n1:0"]
      ?.code || "OFF";
  await expect(page.locator('[data-cell="n1:0"]')).toContainText(
    current === "OFF" ? "/" : current,
  );
});
