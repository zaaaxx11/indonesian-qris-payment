import { test } from "node:test";
import assert from "node:assert/strict";
import { Gateway, assertSafeCallbackUrl } from "../src/gateway.ts";
import { Store } from "../src/store.ts";

const STATIC_QRIS = "00020101021126610016ID.CO.SHOPEE.WWW01189360091800000000010208000000010303UMI51440014ID.CO.QRIS.WWW0215ID10000000000010303UMI5204481453033605802ID5911Toko Contoh6004SOLO61055713862070703A01630485CD";

function freshGateway(): Gateway {
  const gateway = new Gateway(new Store(":memory:"), null, { webhookSecret: "s" });
  gateway.addAccount({ provider: "shopeepay", label: "tes", staticQris: STATIC_QRIS });
  return gateway;
}

test("callback URL SSRF shapes are rejected", () => {
  for (const bad of [
    "http://example.com/hook",
    "https://localhost/hook",
    "https://127.0.0.1/hook",
    "https://10.0.0.5/hook",
    "https://172.16.0.1/hook",
    "https://192.168.1.1/hook",
    "https://169.254.169.254/latest/meta-data",
    "https://[::1]/hook",
    "not a url",
  ]) {
    assert.throws(() => assertSafeCallbackUrl(bad), undefined, bad);
  }
  assertSafeCallbackUrl("https://azezmen.biz.id/api/billing/webhook");
});

test("invoice input validation blocks bypass shapes", () => {
  const gateway = freshGateway();
  const base = { amount: 39000, reference: "order-1", idempotencyKey: "k1" };
  assert.throws(() => gateway.createInvoice({ ...base, amount: -39000 }));
  assert.throws(() => gateway.createInvoice({ ...base, amount: 39000.5 }));
  assert.throws(() => gateway.createInvoice({ ...base, amount: 999_999_999 }));
  assert.throws(() => gateway.createInvoice({ ...base, reference: "" }));
  assert.throws(() => gateway.createInvoice({
    ...base, provider: "evil" as never,
  }));
  assert.throws(() => gateway.createInvoice({
    ...base, callbackUrl: "https://169.254.169.254/",
  }));
  assert.throws(() => gateway.addAccount({
    provider: "evil" as never, label: "x", staticQris: STATIC_QRIS,
  }));
});

test("expiry is clamped, unique codes never collide under burst", () => {
  const gateway = freshGateway();
  const invoices = Array.from({ length: 101 }, (_, i) =>
    gateway.createInvoice({ amount: 39000, reference: `r${i}`, idempotencyKey: `burst-${i}`, expiresInSeconds: 999_999 }));
  const totals = new Set(invoices.map((i) => i.totalAmount));
  assert.equal(totals.size, 101);
  for (const inv of invoices) {
    assert.ok(inv.uniqueCode >= 100 && inv.uniqueCode <= 200);
    assert.ok(inv.expiresAt - inv.createdAt <= 86400_000);
  }
  // 102nd pending invoice at same amount exhausts the code space.
  assert.throws(() => gateway.createInvoice({
    amount: 39000, reference: "overflow", idempotencyKey: "burst-overflow",
  }));
});

test("terminal transitions are single-winner (approve vs cancel race)", () => {
  const gateway = freshGateway();
  const inv = gateway.createInvoice({ amount: 1000, reference: "race", idempotencyKey: "race-1" });
  const approved = gateway.approveManually(inv.id, "test");
  const cancelled = gateway.cancelInvoice(inv.id);
  assert.equal(approved.status, "paid");
  assert.equal(cancelled.status, "paid"); // cancel after paid is a no-op
  const again = gateway.approveManually(inv.id, "test-again");
  assert.equal(again.matchedTxId, "manual:test"); // first approval wins
});

test("provider transaction can be claimed exactly once (anti-replay)", () => {
  const store = new Store(":memory:");
  assert.equal(store.claimTransaction("tx-1", "acc-1", "inv-1", Date.now()), true);
  assert.equal(store.claimTransaction("tx-1", "acc-1", "inv-2", Date.now()), false);
  assert.equal(store.claimTransaction("tx-1", "acc-2", "inv-3", Date.now()), false);
});

test("default payment timeout is 15 minutes", () => {
  const gateway = freshGateway();
  const inv = gateway.createInvoice({ amount: 1000, reference: "exp", idempotencyKey: "exp-1" });
  assert.equal(inv.expiresAt - inv.createdAt, 15 * 60_000);
  const custom = gateway.createInvoice({
    amount: 1000, reference: "exp2", idempotencyKey: "exp-2", expiresInSeconds: 300,
  });
  assert.equal(custom.expiresAt - custom.createdAt, 300_000);
});
