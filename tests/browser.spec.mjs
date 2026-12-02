import { test, expect } from "@playwright/test";
test("roster edits persist offline and approvals debit PTO once", async ({
  page,
  context,
}) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  await expect(page.locator(".shortfall strong")).toContainText("1248");
  await page.locator('[data-cell="n1:0"]').click();
  await page.locator('select[name="code"]').selectOption("e4");
  await page.locator('input[name="charge"]').uncheck();
  await page.getByRole("button", { name: "Save assignment" }).click();
  await expect(page.locator('[data-cell="n1:0"]')).toHaveText("e4");
  await page
    .getByRole("button", { name: "Request time off or a swap" })
    .click();
  await page.locator('select[name="type"]').selectOption("PTO");
  await page.locator('input[name="hours"]').fill("8");
  await page.getByRole("button", { name: "Submit request" }).click();
  await page.locator('[data-view="Requests"]').click();
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(page.getByText("Approved", { exact: true })).toBeVisible();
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
  expect(await page.locator("#period option").count()).toBe(2);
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
  await page.locator("#paywindow").selectOption("1");
  await expect(page.locator('[data-cell="n1:14"]')).toBeVisible();
  await expect(page.locator('[data-cell="n1:0"]')).toHaveCount(0);
  await page.locator('[data-cell="n1:14"]').click();
  await page.locator('select[name="code"]').selectOption("OFF");
  await page.locator('input[name="charge"]').uncheck();
  await page.getByRole("button", { name: "Save assignment" }).click();
  await expect(page.locator('[data-cell="n1:14"]')).toHaveText("·");
  await page.locator("#paywindow").selectOption("0");
  await expect(page.locator('[data-cell="n1:0"]')).toContainText("D");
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
  await expect(page.locator('[data-cell="n1:0"]')).toContainText("D");
});
