import { test } from "node:test";
import assert from "node:assert/strict";
import { ShopeePayAdapter, parseShopeeSession } from "../src/providers/shopeepay.ts";
import { SessionExpiredError } from "../src/providers/types.ts";
import type { MerchantAccount } from "../src/types.ts";

const account: MerchantAccount = {
  id: "acc_1", provider: "shopeepay", label: "A", merchantName: "Toko Contoh",
  nmid: null, staticQris: "", weight: 1, dailyTxCap: null, dailyAmountCap: null,
  health: "healthy", cooldownUntil: null, createdAt: 0,
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

test("shopee adapter: feed normalization, scope filter, cursor", async () => {
  const calls: { url: string; body: Record<string, unknown> }[] = [];
  const fetchFn = async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), body: JSON.parse(String(init?.body)) });
    const page = calls.length;
    if (page === 1) {
      return jsonResponse({ code: 0, data: { next_position: "cur2", list: [
        { transactionId: "t1", createTime: 1767225600, storeId: 7, merchantId: 9, amount: "39.158", status: 3 },
        { transactionId: "t2", createTime: 1767225600, storeId: 8, merchantId: 9, amount: "10.000", status: 3 },
        { transactionId: "t3", createTime: 1767225600, storeId: 7, merchantId: 9, amount: "5.000", status: 1 },
      ] } });
    }
    return jsonResponse({ code: 0, data: { next_position: "", list: [
      { transactionId: "t1", createTime: 1767225600, storeId: 7, merchantId: 9, amount: "39.158", status: 3 },
    ] } });
  };
  const adapter = new ShopeePayAdapter(fetchFn as typeof fetch);
  const session = JSON.stringify({ token: "B:secret", merchantId: "9", storeId: "7" });
  const txs = await adapter.listRecentTransactions(account, session, 1767225000_000);
  assert.equal(txs.length, 2); // t2 out of scope, t1 deduped across pages
  assert.equal(txs[0].amount, 39158);
  assert.equal(txs[0].status, "completed");
  assert.equal(txs[1].status, "unknown");
  assert.equal(calls.length, 2);
  const firstBody = calls[0].body as { data: { metadata: { token: string } } };
  assert.equal(firstBody.data.metadata.token, "B:secret");
  assert.ok(calls[0].url.endsWith("/merchant/v1/partner-web/get-transaction-list"));
});

test("shopee adapter: invalid token code becomes SessionExpiredError", async () => {
  const adapter = new ShopeePayAdapter((async () =>
    jsonResponse({ code: 200020, msg: "invalid token" })) as typeof fetch);
  await assert.rejects(
    () => adapter.listRecentTransactions(account, "B:old", 0),
    SessionExpiredError,
  );
});

test("shopee session parsing: raw token and JSON", () => {
  assert.deepEqual(parseShopeeSession("B:abc"), { token: "B:abc" });
  assert.equal(parseShopeeSession('{"token":"B:x","storeId":"7"}').storeId, "7");
});
