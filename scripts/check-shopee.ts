// Live-check a ShopeePay merchant token without printing it.
// Usage: SHOPEE_TOKEN='B:...' node scripts/check-shopee.ts
import { ShopeePayAdapter } from "../src/providers/shopeepay.ts";
import type { MerchantAccount } from "../src/types.ts";

const token = process.env.SHOPEE_TOKEN;
if (!token) {
  console.error("Set SHOPEE_TOKEN in the environment first. Never pass it as an argument.");
  process.exit(1);
}
const adapter = new ShopeePayAdapter();
const stores = await adapter.listStores(token);
console.log(`stores: ${stores.length}`);
for (const s of stores) console.log(`- ${s.id} ${s.name}`);

const account: MerchantAccount = {
  id: "check", provider: "shopeepay", label: "check", merchantName: "",
  nmid: null, staticQris: "", weight: 1, dailyTxCap: null, dailyAmountCap: null,
  health: "healthy", cooldownUntil: null, createdAt: 0,
};
const since = Date.now() - 7 * 24 * 3600_000;
const txs = await adapter.listRecentTransactions(account, token, since);
console.log(`transactions last 7d: ${txs.length}`);
for (const tx of txs.slice(0, 10)) {
  console.log(`- ${new Date(tx.occurredAt).toISOString()} Rp${tx.amount} ${tx.status} ${tx.id}`);
}
