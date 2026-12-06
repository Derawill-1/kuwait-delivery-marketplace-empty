import { test, expect, type Page } from "@playwright/test";

// Regression tests for the Administrator workspace navigation bar and heading alignment.
// Real app, mocked backend (no live data). Requirements covered:
//  - equal left/right inner padding around the navigation scroller
//  - labels never enter the padding strips at any horizontal scroll position
//  - first and last items sit flush with the inner boundaries at the scroll ends
//  - no horizontal page overflow, single aligned row on mobile, vertical list on desktop
//  - active state is visible and exposed (aria-current)
//  - workspace eyebrow, title and signed-in line share one start edge (LTR and RTL)

const userId = "33333333-3333-4333-8333-333333333333";

async function installAdminMock(page: Page) {
  const user = {
    id: userId, aud: "authenticated", role: "authenticated", email: "admin@rabta-playwright.test",
    app_metadata: { provider: "email", providers: ["email"] }, user_metadata: { full_name: "RABTA Test User" },
    created_at: "2026-01-01T00:00:00.000Z",
  };
  const now = Math.floor(Date.now() / 1000);
  const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const accessToken = b64({ alg: "HS256", typ: "JWT" }) + "." +
    b64({ iss: "https://rabta-playwright.supabase.co/auth/v1", sub: userId, aud: "authenticated", role: "authenticated", iat: now, exp: now + 86400 }) +
    ".test-signature";
  await page.route("https://rabta-playwright.supabase.co/**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/auth/v1/token") {
      await route.fulfill({ status: 200, json: { access_token: accessToken, token_type: "bearer", expires_in: 86400, expires_at: now + 86400, refresh_token: "test-refresh-token", user } });
    } else if (path === "/auth/v1/user") {
      await route.fulfill({ status: 200, json: user });
    } else if (path === "/auth/v1/logout") {
      await route.fulfill({ status: 204, body: "" });
    } else if (path.startsWith("/rest/v1/rpc/")) {
      const name = path.split("/").pop() || "";
      const rpc: Record<string, unknown> = {
        rabta_admin_overview: [
          { metric_key: "active_vendors", metric_value: 0 }, { metric_key: "active_riders", metric_value: 0 },
          { metric_key: "pending_rider_verification", metric_value: 0 }, { metric_key: "open_orders", metric_value: 0 },
        ],
      };
      await route.fulfill({ status: 200, json: rpc[name] ?? [] });
    } else if (path.startsWith("/rest/v1/")) {
      const table = path.split("/").pop() || "";
      const acceptsObject = route.request().headers()["accept"]?.includes("vnd.pgrst.object");
      let data: unknown = [];
      if (table === "admin_staff") data = { user_id: userId, full_name: "RABTA Test Admin", role_key: "owner", is_active: true };
      else if (table === "admin_roles") data = { role_name: "Owner", permissions: ["*"] };
      if (acceptsObject && Array.isArray(data)) data = null;
      await route.fulfill({ status: 200, json: data });
    } else {
      await route.fulfill({ status: 200, json: {} });
    }
  });
}

async function openAdmin(page: Page, opts: { rtl?: boolean; dark?: boolean }) {
  await installAdminMock(page);
  await page.addInitScript(({ rtl, dark }) => {
    localStorage.removeItem("rabta-admin-section");
    localStorage.setItem("rabta-language", rtl ? "ar" : "en");
    localStorage.setItem("rabta-theme", dark ? "dark" : "light");
  }, { rtl: !!opts.rtl, dark: !!opts.dark });
  await page.goto("/admin");
  await page.locator("#admin-login-email").fill("admin@rabta-playwright.test");
  await page.locator("#admin-login-password").fill("TestPassword123!");
  await page.locator("form button[type=submit]").click();
  await expect(page.locator(".admin-nav-scroll .admin-nav-item").first()).toBeVisible();
}

const MOBILE_WIDTHS = [320, 360, 390, 412, 600, 768, 900];
const DESKTOP_WIDTHS = [901, 1024, 1440];

async function pageOverflow(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

async function checkHeadingAlignment(page: Page, label: string) {
  const edges = await page.evaluate(() => {
    const content = document.querySelector(".admin-content")!;
    const rtl = getComputedStyle(content).direction === "rtl";
    const edge = (el: Element) => { const r = el.getBoundingClientRect(); return rtl ? r.right : r.left; };
    const textEdge = (el: Element) => { const g = document.createRange(); g.selectNodeContents(el); const r = g.getBoundingClientRect(); return rtl ? r.right : r.left; };
    const eyebrow = content.querySelector(":scope > .admin-eyebrow")!;
    const title = content.querySelector(":scope > h1")!;
    const muted = content.querySelector(":scope > .admin-muted")!;
    const panel = content.querySelector(".admin-panel")!;
    return { boxes: [edge(eyebrow), edge(title), edge(muted), edge(panel)], text: [textEdge(eyebrow), textEdge(title), textEdge(muted)] };
  });
  for (const e of edges.boxes) expect(Math.abs(e - edges.boxes[0]), `${label}: heading block box edges ${edges.boxes}`).toBeLessThan(1);
  for (const e of edges.text) expect(Math.abs(e - edges.text[0]), `${label}: heading text edges ${edges.text}`).toBeLessThan(1.5);
}

for (const variant of [
  { name: "English light", rtl: false, dark: false },
  { name: "Arabic (RTL) light", rtl: true, dark: false },
  { name: "English dark", rtl: false, dark: true },
]) {
  test.describe(`Admin workspace navigation: ${variant.name}`, () => {
    test("mobile navigation bar keeps labels inside equal padding while scrolling", async ({ page }) => {
      await openAdmin(page, variant);
      for (const width of MOBILE_WIDTHS) {
        await page.setViewportSize({ width, height: 800 });
        const label = `${variant.name} @${width}`;
        expect(await pageOverflow(page), `${label}: horizontal page overflow`).toBeLessThanOrEqual(0);

        const m = await page.evaluate(() => {
          const side = document.querySelector(".admin-sidebar")!;
          const scroller = document.querySelector<HTMLElement>(".admin-nav-scroll")!;
          const cs = getComputedStyle(side);
          const sr = side.getBoundingClientRect(), cr = scroller.getBoundingClientRect();
          const items = [...document.querySelectorAll(".admin-nav-item")].map(i => i.getBoundingClientRect());
          return {
            padL: parseFloat(cs.paddingLeft), padR: parseFloat(cs.paddingRight),
            insetL: cr.left - sr.left, insetR: sr.right - cr.right,
            overflowX: getComputedStyle(scroller).overflowX, direction: getComputedStyle(scroller).flexDirection,
            canScroll: scroller.scrollWidth > scroller.clientWidth,
            tops: items.map(r => r.top), heights: items.map(r => r.height),
          };
        });
        expect(Math.abs(m.padL - m.padR), `${label}: unequal inner padding`).toBeLessThan(0.01);
        expect(Math.abs(m.insetL - m.insetR), `${label}: scroller inset L${m.insetL} R${m.insetR}`).toBeLessThan(1.01);
        expect(m.direction, label).toBe("row");
        expect(["auto", "scroll"], label).toContain(m.overflowX);
        expect(m.canScroll, `${label}: navigation should be horizontally scrollable`).toBe(true);
        expect(m.tops.every(t => Math.abs(t - m.tops[0]) < 1), `${label}: items must form one row`).toBe(true);
        expect(m.heights.every(h => Math.abs(h - m.heights[0]) < 1), `${label}: items must share one height`).toBe(true);

        // Sweep the whole scroll range: no label may ever be painted in the left/right padding strips.
        const sweep = await page.evaluate(async (rtl) => {
          const scroller = document.querySelector<HTMLElement>(".admin-nav-scroll")!;
          scroller.style.scrollBehavior = "auto";
          const side = document.querySelector(".admin-sidebar")!.getBoundingClientRect();
          const cs = getComputedStyle(document.querySelector(".admin-sidebar")!);
          const padL = parseFloat(cs.paddingLeft), padR = parseFloat(cs.paddingRight);
          const sc = scroller.getBoundingClientRect();
          const y = sc.top + sc.height / 2;
          const max = scroller.scrollWidth - scroller.clientWidth, sign = rtl ? -1 : 1;
          const stepSize = Math.max(7, Math.floor(max / 80));
          const violations: string[] = [];
          for (let x = 0; x <= max + stepSize; x += stepSize) {
            scroller.scrollLeft = sign * Math.min(x, max);
            await new Promise(r => requestAnimationFrame(() => r(null)));
            for (const px of [side.left + padL / 2, side.right - padR / 2]) {
              const hit = document.elementFromPoint(px, y)?.closest(".admin-nav-item");
              if (hit) violations.push(`scroll ${x}: "${hit.textContent}" at x=${px}`);
            }
          }
          // ends
          const items = [...document.querySelectorAll(".admin-nav-item")];
          scroller.scrollLeft = 0;
          const s0 = scroller.getBoundingClientRect(), first = items[0].getBoundingClientRect();
          const startGap = rtl ? s0.right - first.right : first.left - s0.left;
          scroller.scrollLeft = sign * max;
          const s1 = scroller.getBoundingClientRect(), last = items[items.length - 1].getBoundingClientRect();
          const endGap = rtl ? last.left - s1.left : s1.right - last.right;
          scroller.scrollLeft = 0;
          return { violations, startGap, endGap };
        }, variant.rtl);
        expect(sweep.violations, `${label}: labels crossed the padded boundary`).toEqual([]);
        expect(Math.abs(sweep.startGap), `${label}: first item not flush with inner start boundary`).toBeLessThan(1.01);
        expect(Math.abs(sweep.endGap), `${label}: last item not flush with inner end boundary`).toBeLessThan(1.01);

        await checkHeadingAlignment(page, label);
        expect(await pageOverflow(page), `${label}: horizontal page overflow after scrolling`).toBeLessThanOrEqual(0);
      }
    });

    test("desktop navigation stays a vertical list and the heading aligns", async ({ page }) => {
      await openAdmin(page, variant);
      for (const width of DESKTOP_WIDTHS) {
        await page.setViewportSize({ width, height: 900 });
        const label = `${variant.name} @${width}`;
        expect(await pageOverflow(page), `${label}: horizontal page overflow`).toBeLessThanOrEqual(0);
        const desktopGeometry = await page.evaluate(() => {
          const side = document.querySelector<HTMLElement>(".admin-sidebar")!;
          const header = document.querySelector<HTMLElement>(".admin-header")!;
          const brand = document.querySelector<HTMLElement>(".admin-brand")!;
          const sideRect = side.getBoundingClientRect();
          const sideStyle = getComputedStyle(side);
          const innerLeft = sideRect.left + parseFloat(sideStyle.borderLeftWidth) + parseFloat(sideStyle.paddingLeft);
          const innerRight = sideRect.right - parseFloat(sideStyle.borderRightWidth) - parseFloat(sideStyle.paddingRight);
          const items = [...side.querySelectorAll<HTMLElement>(".admin-nav-item")].map(item => {
            const r = item.getBoundingClientRect();
            const style = getComputedStyle(item);
            const range = document.createRange();
            range.selectNodeContents(item);
            const text = range.getBoundingClientRect();
            return { left: r.left, right: r.right, top: r.top, textLeft: text.left, textRight: text.right, contentLeft: r.left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft), contentRight: r.right - parseFloat(style.borderRightWidth) - parseFloat(style.paddingRight), scrollWidth: item.scrollWidth, clientWidth: item.clientWidth, whiteSpace: style.whiteSpace };
          });
          const headerRect = header.getBoundingClientRect();
          const headerStyle = getComputedStyle(header);
          const brandRect = brand.getBoundingClientRect();
          const rtl = getComputedStyle(header).direction === "rtl";
          const brandInset = rtl
            ? headerRect.right - parseFloat(headerStyle.borderRightWidth) - parseFloat(headerStyle.paddingRight) - brandRect.right
            : brandRect.left - headerRect.left - parseFloat(headerStyle.borderLeftWidth) - parseFloat(headerStyle.paddingLeft);
          return { pad: [parseFloat(sideStyle.paddingLeft), parseFloat(sideStyle.paddingRight)], innerLeft, innerRight, items, brandInset };
        });
        const tops = desktopGeometry.items.map(item => item.top);
        expect(tops.every((t, i) => i === 0 || t > tops[i - 1]), `${label}: items must be stacked`).toBe(true);
        expect(Math.abs(desktopGeometry.pad[0] - desktopGeometry.pad[1]), `${label}: unequal sidebar padding`).toBeLessThan(0.01);
        expect(Math.abs(desktopGeometry.brandInset), `${label}: brand must align with header inner edge`).toBeLessThan(1.5);
        for (const [index, item] of desktopGeometry.items.entries()) {
          expect(item.left, `${label}: nav item ${index} exceeds sidebar left content edge`).toBeGreaterThanOrEqual(desktopGeometry.innerLeft - 1);
          expect(item.right, `${label}: nav item ${index} exceeds sidebar right content edge`).toBeLessThanOrEqual(desktopGeometry.innerRight + 1);
          expect(item.textLeft, `${label}: nav label ${index} exceeds button left padding`).toBeGreaterThanOrEqual(item.contentLeft - 1);
          expect(item.textRight, `${label}: nav label ${index} exceeds button right padding`).toBeLessThanOrEqual(item.contentRight + 1);
          expect(item.scrollWidth, `${label}: nav item ${index} has overflowing content`).toBeLessThanOrEqual(item.clientWidth + 1);
          expect(item.whiteSpace, `${label}: desktop labels must be allowed to wrap`).not.toBe("nowrap");
        }
        await checkHeadingAlignment(page, label);
      }
    });

    test("active item is highlighted, exposed to assistive technology and moves on selection", async ({ page }) => {
      await openAdmin(page, variant);
      await page.setViewportSize({ width: 390, height: 800 });
      const items = page.locator(".admin-nav-scroll .admin-nav-item");
      const active = page.locator(".admin-nav-item.admin-nav-active");
      await expect(active).toHaveCount(1);
      await expect(active).toHaveAttribute("aria-current", "page");
      await expect(page.locator(".admin-workspace-tabs .admin-workspace-tab")).toHaveCount(2);
      await expect(page.locator(".admin-workspace-tabs .admin-workspace-tab-active")).toHaveAttribute("aria-current", "page");
      const bg = async (loc: ReturnType<Page["locator"]>) => loc.evaluate(el => getComputedStyle(el).backgroundColor);
      const activeBg = await bg(active);
      const inactiveBg = await bg(items.nth(1));
      expect(activeBg).not.toBe("rgba(0, 0, 0, 0)");
      expect(activeBg).not.toBe(inactiveBg);
      await items.nth(1).click();
      await expect(items.nth(1)).toHaveClass(/admin-nav-active/);
      await expect(items.nth(1)).toHaveAttribute("aria-current", "page");
      await expect(items.nth(0)).not.toHaveAttribute("aria-current", "page");
      await expect(page.locator(".admin-workspace-tabs .admin-workspace-tab-active")).toHaveText("Operations Control Centre");
      // The selected item is kept inside the scroller's visible area.
      const visible = await items.nth(1).evaluate(el => {
        const b = el.closest(".admin-nav-scroll")!.getBoundingClientRect(), r = el.getBoundingClientRect();
        return r.left >= b.left - 1 && r.right <= b.right + 1;
      });
      expect(visible).toBe(true);
    });
  });
}
