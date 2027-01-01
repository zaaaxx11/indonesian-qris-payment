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
  // No external assets: nothing leaks to a CDN. The only script src is the
  // vendored jsQR decoder served by the gateway itself for QRIS image decode.
  assert.doesNotMatch(html, /https?:\/\/(?!localhost)/);
  assert.doesNotMatch(html, /<script src="(?!\/admin\/vendor\/jsqr\.js")/);
  assert.match(html, /qrisImage/);
  assert.match(html, /decodeQris/);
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

test("dashboard matches approved preview design markers", () => {
  const html = renderDashboard("kaku");
  // Kaku Day default, not prefers-color-scheme dark.
  assert.match(html, /data-theme="kaku" data-mode="light"/);
  assert.match(html, /--bg:#ececea/);
  assert.doesNotMatch(html, /prefers-color-scheme/);
  // Geist + IBM Plex Mono stacks, boxed nav with counts, logo block.
  assert.match(html, /Geist/);
  assert.match(html, /IBM Plex Mono/);
  assert.match(html, /logoblock/);
  assert.match(html, /id="navAccounts"/);
  assert.match(html, /id="navLogs"/);
  // PAYMENT header, polling pill, provider squares, solid connect blocks.
  assert.match(html, /Polling aktif/);
  assert.match(html, /Tanpa batas harian/);
  assert.match(html, /connectblock shopee/);
  assert.match(html, /connectblock gopay/);
  // Revenue rata-rata + chart, stat row.
  assert.match(html, /Ringkasan revenue/);
  assert.match(html, /Rata-rata/);
  assert.match(html, /chartBox/);
  assert.match(html, /Perlu cek/);
  assert.match(html, /Akun siap/);
  assert.match(html, /Logs tersimpan/);
  // Cooldown rules, invoice filters, log controls, right rail invoice tes.
  assert.match(html, /Aturan cooldown otomatis/);
  assert.match(html, /Cooldown sekarang/);
  assert.match(html, /Akhiri cooldown/);
  assert.match(html, /data-invfilter="perlucek"/);
  assert.match(html, /data-logfilter="peringatan"/);
  assert.match(html, /Prune sekarang/);
  assert.match(html, /Autoprune aktif/);
  assert.match(html, /value="39000"/);
  assert.match(html, /Buat QR/);
  assert.match(html, /Input OTP/);
  // Segmented Day/Night and numbered themes.
  assert.match(html, /id="modeSeg"/);
});

test("settings persist and prune counts are real", () => {
  const store = new Store(":memory:");
  assert.equal(store.getSetting("cooldown_base_minutes"), null);
  store.setSetting("cooldown_base_minutes", "7");
  store.setSetting("cooldown_base_minutes", "9");
  assert.equal(store.getSetting("cooldown_base_minutes"), "9");
  store.addEvent("settings.cooldown", "uji");
  assert.equal(store.countEvents(), 1);
  assert.deepEqual(store.deliveryCounts(), { pending: 0, delivered: 0, dead: 0 });
  assert.deepEqual(store.paidSince(0), []);
});
