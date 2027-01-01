// End-to-end demo: create an invoice, print its dynamic QRIS payload,
// then poll the merchant feed until the payment lands or it expires.
// Usage: SHOPEE_TOKEN='B:...' STATIC_QRIS='000201...' node scripts/demo-paid.ts [amount]
import { Gateway } from "../src/gateway.ts";
import { Store } from "../src/store.ts";
import { SecretBox } from "../src/crypto.ts";
import { ShopeePayAdapter } from "../src/providers/shopeepay.ts";

const token = process.env.SHOPEE_TOKEN;
const staticQris = process.env.STATIC_QRIS;
if (!token || !staticQris) {
  console.error("Set SHOPEE_TOKEN and STATIC_QRIS in the environment first.");
  process.exit(1);
}
const amount = Number(process.argv[2] ?? 1000);
const store = new Store(":memory:");
const gateway = new Gateway(store, new SecretBox("11".repeat(32)));
gateway.registerAdapter(new ShopeePayAdapter());
gateway.addAccount({ provider: "shopeepay", label: "demo", staticQris, session: token });
const invoice = gateway.createInvoice({
  amount, reference: `demo-${Date.now()}`, idempotencyKey: `demo-${Date.now()}`,
  expiresInSeconds: 600,
});
console.log(`invoice ${invoice.id}`);
console.log(`bayar tepat: Rp${invoice.totalAmount} (dasar Rp${invoice.baseAmount} + kode unik ${invoice.uniqueCode})`);
console.log(`payload QR dinamis:\n${invoice.qrPayload}`);
console.log(`render QR: npx -y qrcode -o qr-demo.png "${invoice.qrPayload}"`);
console.log("menunggu pembayaran, polling tiap 10 detik, Ctrl+C untuk berhenti...");

for (;;) {
  await new Promise((r) => setTimeout(r, 10_000));
  const { matched, errors } = await gateway.pollOnce();
  for (const e of errors) console.log(`poll error: ${e.error}`);
  const current = store.getInvoice(invoice.id);
  if (matched.length > 0 || current?.status === "paid") {
    console.log(`LUNAS. tx=${current?.matchedTxId} total=Rp${current?.totalAmount}`);
    break;
  }
  if (current?.status === "expired") { console.log("invoice kedaluwarsa"); break; }
  console.log(`...masih pending (${new Date().toLocaleTimeString("id-ID")})`);
}
