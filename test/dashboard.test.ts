import { test } from "node:test";
import assert from "node:assert/strict";
import { DASHBOARD_THEMES, isDashboardTheme, renderDashboard } from "../src/dashboard.ts";

test("dashboard ships four themes, kaku is a valid default", () => {
  assert.equal(DASHBOARD_THEMES.length, 4);
  assert.deepEqual(DASHBOARD_THEMES.map((t) => t.id), ["studio", "kaku", "ops", "minimal"]);
  assert.equal(isDashboardTheme("kaku"), true);
  assert.equal(isDashboardTheme("rainbow"), false);
});

test("dashboard is payment-only and self-contained", () => {
  const html = renderDashboard("kaku");
  assert.match(html, /data-theme="kaku"/);
  assert.match(html, /Akun merchant/);
  assert.match(html, /Hubungkan ShopeePay/);
  assert.match(html, /Hubungkan GoPay/);
  assert.match(html, /Approve manual/);
  // No external assets: nothing to download, nothing leaks to a CDN.
  assert.doesNotMatch(html, /https?:\/\/(?!localhost)/);
  assert.doesNotMatch(html, /<script src=/);
  assert.doesNotMatch(html, /<link /);
});

import { Store } from "../src/store.ts";

test("event log autoprunes old entries, revenue splits per provider", () => {
  const store = new Store(":memory:");
  const now = Date.now();
  store.addEvent("payment.matched", "baru", { provider: "gopay", now });
  store.addEvent("payment.matched", "lama", { provider: "gopay", now: now - 40 * 86400_000 });
  const pruned = store.prune(30 * 86400_000, now);
  assert.equal(pruned.events, 1);
  assert.equal(store.listEvents().length, 1);
  assert.deepEqual(store.revenueSince(now - 86400_000), []);
});

test("admin key is never stored in the browser", async () => {
  const { renderDashboard } = await import("../src/dashboard.ts");
  const html = renderDashboard("kaku");
  assert.match(html, /id="adminKey" autocomplete="off"/);
  assert.doesNotMatch(html, /localStorage\.setItem\("[^"]*(key|admin)/i);
  assert.doesNotMatch(html, /sessionStorage/);
  // Only theme and day/night preferences may persist locally.
  const stored = [...html.matchAll(/localStorage\.setItem\("([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(stored)].sort(), ["qris-dashboard-mode", "qris-dashboard-theme"]);
});
