import { test } from "node:test";
import assert from "node:assert/strict";
import { Gateway } from "../src/gateway.ts";
import { Store } from "../src/store.ts";
import { SecretBox, verifyWebhook } from "../src/crypto.ts";
import { inspectQris, toDynamic, verifyCrc } from "../src/emv.ts";
import { normalizeGoPayAmount, normalizeShopeeAmount } from "../src/index.ts";
import type { ProviderAdapter } from "../src/providers/types.ts";

// Synthetic merchant fixture (structurally identical to a real ShopeePay
// static QRIS; the dynamic conversion was verified live against a real
// merchant payload and a real payment on 2027-01-01).
const STATIC_QRIS = "00020101021126610016ID.CO.SHOPEE.WWW01189360091800000000010208000000010303UMI51440014ID.CO.QRIS.WWW0215ID10000000000010303UMI5204481453033605802ID5911Toko Contoh6004SOLO61055713862070703A01630485CD";

test("emv: inspect static and convert dynamic", () => {
  const info = inspectQris(STATIC_QRIS);
  assert.equal(info.dynamic, false);
  assert.equal(info.merchantName, "Toko Contoh");
  assert.equal(info.nmid, "ID1000000000001");
  assert.equal(info.acquirer, "ID.CO.SHOPEE.WWW");
  const dyn = toDynamic(STATIC_QRIS, 39158);
  assert.equal(verifyCrc(dyn), true);
  const dynInfo = inspectQris(dyn);
  assert.equal(dynInfo.dynamic, true);
  assert.equal(dynInfo.amount, 39158);
  assert.equal(dynInfo.nmid, "ID1000000000001");
});

test("money normalization differs per provider", () => {
  assert.equal(normalizeShopeeAmount("39.158"), 39158);
  assert.equal(normalizeGoPayAmount(3915800), 39158);
});

function makeGateway(nowRef: { now: number }) {
  const store = new Store(":memory:");
  const box = new SecretBox("00".repeat(32));
  const gw = new Gateway(store, box, { webhookSecret: "whsec_test", now: () => nowRef.now });
  return { store, gw };
}

test("invoice: unique code 100-200, idempotent, collision-free per account", () => {
  const nowRef = { now: Date.now() };
  const { gw } = makeGateway(nowRef);
  gw.addAccount({ provider: "shopeepay", label: "Toko Shopee", staticQris: STATIC_QRIS, session: "B:test" });
  const totals = new Set<number>();
  for (let i = 0; i < 50; i++) {
    const inv = gw.createInvoice({ amount: 39000, reference: `order-${i}`, idempotencyKey: `key-${i}` });
    assert.ok(inv.uniqueCode >= 100 && inv.uniqueCode <= 200);
    assert.equal(inv.totalAmount, 39000 + inv.uniqueCode);
    assert.ok(!totals.has(inv.totalAmount), "total collision");
    totals.add(inv.totalAmount);
    assert.equal(inspectQris(inv.qrPayload).amount, inv.totalAmount);
  }
  const again = gw.createInvoice({ amount: 39000, reference: "order-0", idempotencyKey: "key-0" });
  assert.equal(again.reference, "order-0");
});

test("round robin alternates accounts and respects health", () => {
  const nowRef = { now: Date.now() };
  const { store, gw } = makeGateway(nowRef);
  const a = gw.addAccount({ provider: "shopeepay", label: "A", staticQris: STATIC_QRIS, session: "B:a" });
  const b = gw.addAccount({ provider: "gopay", label: "B", staticQris: STATIC_QRIS, session: "tok-b" });
  const picks = [0, 1, 2, 3].map((i) =>
    gw.createInvoice({ amount: 10000, reference: `r${i}`, idempotencyKey: `k${i}` }).accountId);
  assert.deepEqual(picks, [a.id, b.id, a.id, b.id]);
  store.setAccountHealth(a.id, "unhealthy");
  const next = gw.createInvoice({ amount: 10000, reference: "r4", idempotencyKey: "k4" });
  assert.equal(next.accountId, b.id);
});

test("matcher: poll pays exact total once, webhook signed", async () => {
  const nowRef = { now: Date.now() };
  const { gw } = makeGateway(nowRef);
  gw.addAccount({ provider: "shopeepay", label: "A", staticQris: STATIC_QRIS, session: "B:a" });
  const inv = gw.createInvoice({
    amount: 39000, reference: "plus-1", idempotencyKey: "plus-1",
    callbackUrl: "https://example.test/webhook",
  });
  const adapter: ProviderAdapter = {
    name: "shopeepay",
    async listRecentTransactions(account) {
      return [{
        id: "tx-1", accountId: account.id, provider: "shopeepay",
        amount: inv.totalAmount, status: "completed", occurredAt: nowRef.now,
      }];
    },
    async checkSession() {},
  };
  gw.registerAdapter(adapter);
  const first = await gw.pollOnce();
  assert.equal(first.matched.length, 1);
  assert.equal(first.matched[0].status, "paid");
  const second = await gw.pollOnce();
  assert.equal(second.matched.length, 0);

  let seen: { headers: Record<string, string>; body: string } | null = null;
  await gw.dispatchWebhooks(async (_url, init) => {
    seen = { headers: init.headers as Record<string, string>, body: String(init.body) };
    return new Response("ok", { status: 200 });
  });
  assert.ok(seen);
  const s = seen as unknown as { headers: Record<string, string>; body: string };
  assert.equal(s.headers["x-qris-event"], "payment.paid");
  assert.equal(
    verifyWebhook("whsec_test", s.body, Number(s.headers["x-qris-timestamp"]), s.headers["x-qris-signature"]),
    true,
  );
});

test("expiry sweep and cancel are terminal", () => {
  const nowRef = { now: Date.now() };
  const { store, gw } = makeGateway(nowRef);
  gw.addAccount({ provider: "shopeepay", label: "A", staticQris: STATIC_QRIS, session: "B:a" });
  const inv = gw.createInvoice({ amount: 5000, reference: "x", idempotencyKey: "x", expiresInSeconds: 60 });
  nowRef.now += 61_000;
  const expired = gw.sweepExpired();
  assert.equal(expired.length, 1);
  assert.equal(store.getInvoice(inv.id)?.status, "expired");
  assert.equal(gw.cancelInvoice(inv.id).status, "expired");
});
