import { expect, test } from "@playwright/test";

test("public product page shows pricing and sign-in", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("workbook");
  await page.getByRole("link", { name: "Compare plans" }).click();
  await expect(page.getByRole("heading", { name: "Proposed plans" })).toBeVisible();
  await page.getByRole("link", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});

test("closed event link shows minimal public information", async ({ page }) => {
  await page.goto("/attend/cusit-closed-briefing-token");
  await expect(page.getByRole("heading", { name: "Closed briefing" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Sign in to continue" })).toBeVisible();
});
