import { test, expect } from "@playwright/test";

async function collectPageErrors(page: import("@playwright/test").Page) {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("https://rabta-playwright.supabase.co/**", route =>
    route.fulfill({ status: 200, contentType: "application/json", body: "{}" })
  );
  return errors;
}

test.describe("RABTA public website", () => {
  test("loads, navigates, changes theme and language", async ({ page }) => {
    const errors = await collectPageErrors(page);
    await page.goto("/");
    await expect(page.getByRole("heading", { name: /Your Business/ })).toBeVisible();

    await page.getByRole("button", { name: "Dark mode" }).click();
    await expect(page.locator(".app-shell")).toHaveClass(/dark-mode/);

    await page.getByRole("button", { name: "Arabic" }).click();
    await expect(page.locator(".app-shell")).toHaveAttribute("dir", "rtl");
    await expect(page.getByRole("heading", { name: /عملك التجاري/ })).toBeVisible();

    await page.getByRole("button", { name: "Toggle navigation" }).click();
    await expect(page.locator(".menu-panel")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator(".menu-panel")).toHaveCount(0);

    expect(errors, "The public website must not throw browser runtime errors").toEqual([]);
  });

  test("public information pages open and return home", async ({ page }) => {
    const errors = await collectPageErrors(page);
    await page.goto("/");
    await page.getByRole("button", { name: "Toggle navigation" }).click();
    await page.getByRole("button", { name: "About RABTA" }).click();
    await expect(page.getByRole("heading", { name: "About RABTA" })).toBeVisible();
    await page.getByRole("button", { name: "Back" }).click();
    await expect(page.getByRole("heading", { name: /Your Business/ })).toBeVisible();
    expect(errors).toEqual([]);
  });
});

test.describe("RABTA vendor portal", () => {
  test("registration form, approved category list, menu and theme work", async ({ page }) => {
    const errors = await collectPageErrors(page);
    await page.goto("/vendor");
    await expect(page.getByRole("heading", { name: "Join the RABTA network." })).toBeVisible();

    const category = page.locator("select.vendor-category-select");
    await expect(category).toBeVisible();
    await expect(category.locator("option")).toHaveText([
      "Select business category",
      "Clothing/Fashion",
      "Footwear",
      "Beauty",
      "Books",
      "Food",
      "Other",
    ]);

    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Welcome back." })).toBeVisible();
    await page.getByRole("button", { name: "Create account", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Join the RABTA network." })).toBeVisible();

    await page.getByRole("button", { name: "Dark mode" }).click();
    await expect(page.locator(".vendor-app")).toHaveClass(/dark-mode/);
    await page.getByRole("button", { name: "Toggle navigation menu" }).click();
    await expect(page.getByRole("navigation", { name: "Vendor portal navigation" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("navigation", { name: "Vendor portal navigation" })).toHaveCount(0);
    expect(errors, "Vendor portal must not throw browser runtime errors").toEqual([]);
  });
});

test.describe("RABTA rider portal", () => {
  test("login and registration screens switch correctly", async ({ page }) => {
    const errors = await collectPageErrors(page);
    await page.goto("/rider/app");
    await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
    await expect(page.getByLabel("Email address")).toBeVisible();

    await page.getByRole("button", { name: "New rider? Create an account" }).click();
    await expect(page.getByRole("heading", { name: "Create rider account" })).toBeVisible();
    await expect(page.getByLabel("Full name as shown on Civil ID")).toBeVisible();
    await expect(page.getByLabel("WhatsApp mobile number")).toBeVisible();

    await page.getByRole("button", { name: "Already registered? Sign in" }).click();
    await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
    expect(errors, "Rider portal must not throw browser runtime errors").toEqual([]);
  });
});

test.describe("RABTA admin portal", () => {
  test("only exposes the secure administrator sign-in while unauthenticated", async ({ page }) => {
    const errors = await collectPageErrors(page);
    await page.goto("/admin");
    await expect(page.getByRole("heading", { name: "Administrator login" })).toBeVisible();
    await expect(page.getByText("Public administrator registration is disabled.")).toBeVisible();
    await expect(page.getByLabel("Email address")).toBeVisible();
    await expect(page.getByText("Password", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign in securely" })).toBeVisible();
    expect(errors, "Admin portal must not throw browser runtime errors").toEqual([]);
  });
});
