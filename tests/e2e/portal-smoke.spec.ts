import { test, expect } from "@playwright/test";

async function collectPageErrors(page: import("@playwright/test").Page) {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  return errors;
}


async function installAuthenticatedMock(
  page: import("@playwright/test").Page,
  role: "vendor" | "rider" | "admin",
) {
  const userId = role === "vendor"
    ? "11111111-1111-4111-8111-111111111111"
    : role === "rider"
      ? "22222222-2222-4222-8222-222222222222"
      : "33333333-3333-4333-8333-333333333333";
  const user = {
    id: userId, aud: "authenticated", role: "authenticated",
    email: role + "@rabta-playwright.test",
    app_metadata: { provider: "email", providers: ["email"] },
    user_metadata: { full_name: role === "vendor" ? "Test Business" : "RABTA Test User" },
    created_at: "2026-01-01T00:00:00.000Z",
  };
  const now = Math.floor(Date.now() / 1000);
  const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const accessToken = b64({ alg: "HS256", typ: "JWT" }) + "." +
    b64({ iss: "https://rabta-playwright.supabase.co/auth/v1", sub: userId, aud: "authenticated", role: "authenticated", iat: now, exp: now + 86400 }) +
    ".test-signature";

  await page.route("https://rabta-playwright.supabase.co/**", async route => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (path === "/auth/v1/token") {
      await route.fulfill({ status: 200, json: {
        access_token: accessToken, token_type: "bearer", expires_in: 86400,
        expires_at: now + 86400, refresh_token: "test-refresh-token", user,
      }});
      return;
    }
    if (path === "/auth/v1/user") {
      await route.fulfill({ status: 200, json: user });
      return;
    }
    if (path === "/auth/v1/logout") {
      await route.fulfill({ status: 204, body: "" });
      return;
    }
    if (path.startsWith("/rest/v1/rpc/")) {
      const name = path.split("/").pop() || "";
      const rpc: Record<string, unknown> = {
        vendor_wallet_summary: [{ currency: "KWD", available_balance: 0, transaction_count: 0 }],
        vendor_wallet_history: [], vendor_active_payment_account: [],
        vendor_outstanding_cancellation_charges: [], vendor_my_payments: [],
        my_unread_notification_count: 0, my_notifications: [], mark_notifications_read: 0,
        rider_get_payout_destination: [], rider_task_details: [], rider_available_tasks: [],
        rider_task_history: [], rider_earnings_overview: { today: 0, week: 0, unpaid: 0, paid: 0 },
        rider_my_earnings: [], rider_payout_overview: [], rider_payout_history: [],
        rabta_admin_overview: [
          { metric_key: "active_vendors", metric_value: 0 },
          { metric_key: "active_riders", metric_value: 0 },
          { metric_key: "pending_rider_verification", metric_value: 0 },
          { metric_key: "open_orders", metric_value: 0 },
        ],
        rabta_admin_list_support_cases: [], rabta_admin_list_incidents: [],
        rabta_admin_list_people: [], rabta_admin_recent_automation_events: [],
        rabta_admin_recent_audit_log: [], rabta_admin_list_staff: [],
        rabta_admin_list_vendor_payments: [], rabta_admin_list_vendor_wallets: [],
        rabta_admin_list_rider_payout_destinations: [], rabta_admin_list_payment_accounts: [],
        rabta_admin_list_rider_verification_queue: [],
        rabta_admin_list_vendor_contact_checks: [],
        rabta_admin_list_vendor_account_status_requests: [],
        rabta_admin_list_vendor_status_approval_staff: [],
        rabta_admin_upsert_support_case: "44444444-4444-4444-8444-444444444444",
      };
      await route.fulfill({ status: 200, json: rpc[name] ?? [] });
      return;
    }
    if (path.startsWith("/rest/v1/")) {
      const table = path.split("/").pop() || "";
      const acceptsObject = route.request().headers()["accept"]?.includes("vnd.pgrst.object");
      let data: unknown = [];
      if (role === "vendor" && table === "vendor_profiles") {
        data = {
          user_id: userId, vendor_number: "RBT-TEST", business_name: "Test Business",
          mobile_number: "+96550000000", business_category: "Clothing/Fashion",
          location_address: "Salmiya, Block 1, Street 1, Building 1",
          location_area: "Salmiya", location_block: "1", location_street: "1",
          location_building: "1", pickup_instructions: "", location_lat: null,
          location_lng: null, account_status: "pending",
        };
      } else if (role === "rider" && table === "rider_profiles") {
        data = {
          user_id: userId, full_name: "RABTA Test Rider", whatsapp_mobile: "+96550000000",
          nationality: "Nigerian", verification_status: "pending",
          civil_id_number: "", vehicle_type: "Car", vehicle_registration: "",
        };
      } else if (role === "admin" && table === "admin_staff") {
        data = { user_id: userId, full_name: "RABTA Test Admin", role_key: "owner", is_active: true };
      } else if (role === "admin" && table === "admin_roles") {
        data = { role_name: "Owner", permissions: ["*"] };
      } else if (table === "platform_settings") {
        data = [];
      } else if (table === "delivery_orders" || table === "rider_tasks") {
        data = [];
      }
      if (acceptsObject && Array.isArray(data)) data = null;
      await route.fulfill({ status: 200, json: data });
      return;
    }
    await route.fulfill({ status: 200, json: {} });
  });
}

test.describe("RABTA public website", () => {
  test("loads, navigates, changes theme and language", async ({ page }) => {
    const errors = await collectPageErrors(page);
    await page.goto("/");
    await expect(page.getByRole("heading", { name: /Your business/i })).toBeVisible();

    await page.getByRole("button", { name: "Dark mode" }).click();
    await expect(page.locator(".app-shell")).toHaveClass(/dark-mode/);

    await page.getByRole("button", { name: "Arabic" }).click();
    await expect(page.locator(".app-shell")).toHaveAttribute("dir", "rtl");
    await expect(page.getByRole("heading", { name: /أعمالك/ })).toBeVisible();

    // The landing page now has a visible top navigation instead of a hamburger menu.
    const mainNav = page.getByRole("navigation", { name: "Main navigation" });
    await expect(mainNav).toBeVisible();
    await expect(mainNav.getByRole("button")).toHaveCount(6);
    await expect(mainNav.locator("button.active")).toHaveCount(1);

    expect(errors, "The public website must not throw browser runtime errors").toEqual([]);
  });

  test("public Rider entry opens the app download options, not registration", async ({ page }) => {
    const errors = await collectPageErrors(page);
    await page.goto("/rider");
    await expect(page.getByRole("heading", { name: "Get the RABTA Rider App" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Android" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "iPhone" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Create rider account" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Coming soon" })).toHaveCount(2);
    expect(errors, "Public Rider download page must not throw browser runtime errors").toEqual([]);
  });

  test("public information pages open and return home", async ({ page }) => {
    const errors = await collectPageErrors(page);
    await page.goto("/");
    await page.getByRole("navigation", { name: "Main navigation" }).getByRole("button", { name: "About RABTA" }).click();
    await expect(page.getByRole("heading", { name: "About RABTA" })).toBeVisible();
    await page.getByRole("button", { name: "Back" }).click();
    await expect(page.getByRole("heading", { name: /Your business/i })).toBeVisible();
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


test.describe("Authenticated portal screen navigation (isolated mocked backend)", () => {
  test("vendor dashboard opens every primary screen", async ({ page }) => {
    const errors = await collectPageErrors(page);
    await installAuthenticatedMock(page, "vendor");
    await page.goto("/vendor");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.getByLabel("Email address").fill("vendor@rabta-playwright.test");
    await page.locator('input[type="password"]').fill("TestPassword123!");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Test Business" })).toBeVisible();

    for (const section of ["Request a rider", "Orders", "Alerts", "Account", "Wallet"]) {
      await page.locator(".vendor-sidebar").getByRole("button", { name: section, exact: true }).click();
      await expect(page.locator(".vendor-dashboard-content")).toBeVisible();
    }
    expect(errors, "Authenticated vendor screens must not throw browser runtime errors").toEqual([]);
  });

  test("rider dashboard opens home, history, earnings, profile and support", async ({ page }) => {
    const errors = await collectPageErrors(page);
    await installAuthenticatedMock(page, "rider");
    await page.goto("/rider/app");
    await page.getByLabel("Email address").fill("rider@rabta-playwright.test");
    await page.locator('input[type="password"]').fill("TestPassword123!");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.locator(".rider-sidebar")).toBeVisible();
    for (const tab of ["History", "Account", "Help", "Jobs"]) {
      await page.locator(".rtabs").getByRole("button", { name: tab, exact: true }).click();
      await expect(page.locator(".rider-app")).toBeVisible();
    }
    await page.locator(".rtabs").getByRole("button", { name: "Account", exact: true }).click();
    await page.locator(".rlist").getByRole("button", { name: /Earnings/ }).click();
    await expect(page.getByRole("heading", { name: "My earnings & payouts" })).toBeVisible();
    expect(errors, "Authenticated rider screens must not throw browser runtime errors").toEqual([]);
  });

  test("admin owner navigation loads every department and a support action calls its RPC", async ({ page }) => {
    const errors = await collectPageErrors(page);
    const calls: string[] = [];
    await installAuthenticatedMock(page, "admin");
    await page.addInitScript(() => localStorage.removeItem("rabta-admin-section"));
    page.on("request", request => {
      if (request.url().includes("/rest/v1/rpc/")) calls.push(request.url().split("/").pop() || "");
    });
    await page.goto("/admin");
    await page.getByLabel("Email address").fill("admin@rabta-playwright.test");
    await page.locator("#admin-login-password").fill("TestPassword123!");
    await page.getByRole("button", { name: "Sign in securely" }).click();
    await expect(page.getByRole("button", { name: "Overview", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Overview", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();

    for (const section of [
      "Operations", "Customer care", "Finance", "Riders and vendors",
      "Compliance and safety", "Automation Centre", "System settings",
      "Staff and permissions", "Audit history", "Account",
    ]) {
      await page.getByRole("button", { name: section, exact: true }).click();
      await expect(page.getByRole("heading", { name: section, exact: true })).toBeVisible();
    }

    await page.getByRole("button", { name: "Customer care", exact: true }).click();
    await page.getByLabel("Subject").fill("Automated smoke test");
    await page.getByLabel("Description").fill("Isolated browser test; no live records are changed.");
    await page.getByRole("button", { name: "Create case" }).click();
    await expect(page.getByText("Support case created.")).toBeVisible();
    expect(calls).toContain("rabta_admin_upsert_support_case");
    expect(errors, "Authenticated admin screens must not throw browser runtime errors").toEqual([]);
  });
});
