import { test } from "node:test";
import assert from "node:assert/strict";
import { GoPayAdapter } from "../src/providers/gopay.ts";
import type { MerchantAccount } from "../src/types.ts";

const account: MerchantAccount = {
  id: "acc_g", provider: "gopay", label: "G", merchantName: "Toko Contoh",
  nmid: null, staticQris: "", weight: 1, dailyTxCap: null, dailyAmountCap: null,
  health: "healthy", cooldownUntil: null, createdAt: 0,
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

test("gopay adapter: feed normalization from minor units", async () => {
  const urls: string[] = [];
  const adapter = new GoPayAdapter((async (url: string) => {
    urls.push(String(url));
    return json({ total: 2, transactions: [
      { id: "g1", merchant_id: "G123", transaction_status: "settlement", gross_amount: 3915800, transaction_time: "2027-01-01T01:00:00Z" },
      { id: "g2", merchant_id: "OTHER", transaction_status: "settlement", gross_amount: 100000, transaction_time: "2027-01-01T01:00:00Z" },
    ] });
  }) as typeof fetch);
  const session = JSON.stringify({ accessToken: "at", refreshToken: "rt", merchantId: "G123" });
  const txs = await adapter.listRecentTransactions(account, session, Date.now() - 3600_000);
  assert.equal(txs.length, 1);
  assert.equal(txs[0].amount, 39158);
  assert.equal(txs[0].status, "completed");
  assert.ok(urls[0].includes("merchant-analytics/v2/merchants/transactions"));
  assert.ok(urls[0].includes("merchant_ids=G123"));
});

test("gopay adapter: 401 triggers refresh and session hand-back", async () => {
  let feedCalls = 0;
  const adapter = new GoPayAdapter((async (url: string, init?: RequestInit) => {
    const u = String(url);
    if (u.endsWith("/goid/token")) {
      const body = JSON.parse(String(init?.body));
      assert.equal(body.grant_type, "refresh_token");
      assert.equal(body.data.refresh_token, "rt-old");
      return json({ access_token: "at-new", refresh_token: "rt-new", expires_in: 3600 });
    }
    feedCalls++;
    if (feedCalls === 1) return json({ error: "unauthorized" }, 401);
    return json({ total: 0, transactions: [] });
  }) as typeof fetch);
  const session = JSON.stringify({ accessToken: "at-old", refreshToken: "rt-old", merchantId: "G123" });
  const txs = await adapter.listRecentTransactions(account, session, 0);
  assert.equal(txs.length, 0);
  const refreshed = adapter.consumeRefreshedSession(account.id);
  assert.ok(refreshed);
  assert.equal(JSON.parse(refreshed).accessToken, "at-new");
  assert.equal(adapter.consumeRefreshedSession(account.id), null);
});

test("gopay adapter: OTP login resolves merchant id", async () => {
  const adapter = new GoPayAdapter((async (url: string, init?: RequestInit) => {
    const u = String(url);
    if (u.endsWith("/goid/login/request")) {
      const body = JSON.parse(String(init?.body));
      assert.equal(body.phone_number, "81234567890");
      assert.equal(body.country_code, "62");
      return json({ success: true, data: { otp_token: "otp-tok" } });
    }
    if (u.endsWith("/goid/token")) {
      const body = JSON.parse(String(init?.body));
      assert.equal(body.grant_type, "otp");
      assert.equal(body.data.otp, "123456");
      return json({ access_token: "at", refresh_token: "rt", expires_in: 3600 });
    }
    if (u.endsWith("/v1/users/me")) return json({ user: { merchant_id: "G999" } });
    throw new Error(`unexpected ${u}`);
  }) as typeof fetch);
  const { otpToken } = await adapter.requestOtp("0812-3456-7890");
  assert.equal(otpToken, "otp-tok");
  const session = await adapter.verifyOtp("123456", otpToken ?? "");
  assert.equal(session.merchantId, "G999");
  assert.equal(session.accessToken, "at");
});
