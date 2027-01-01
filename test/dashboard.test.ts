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
