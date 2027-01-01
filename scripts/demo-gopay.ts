// End-to-end GoPay demo: OTP login, create invoice on the merchant's own
// static QRIS, print dynamic payload, poll until paid or expired.
// Usage: node scripts/demo-gopay.ts 08xxxxxxxxxx [amount]
import { createInterface } from "node:readline/promises";
import { Gateway } from "../src/gateway.ts";
import { Store } from "../src/store.ts";
import { SecretBox } from "../src/crypto.ts";
import { GoPayAdapter } from "../src/providers/gopay.ts";

const phone = process.argv[2];
const amount = Number(process.argv[3] ?? 1000);
if (!phone) {
  console.error("Usage: node scripts/demo-gopay.ts 08xxxxxxxxxx [amount]");
  process.exit(1);
}
const adapter = new GoPayAdapter();
const { otpToken } = await adapter.requestOtp(phone);
if (!otpToken) throw new Error("OTP request returned no otp_token");
const rl = createInterface({ input: process.stdin, output: process.stdout });
const otp = (await rl.question("Masukkan OTP: ")).trim();
rl.close();
const session = await adapter.verifyOtp(otp, otpToken);
const merchants = await adapter.listMerchants(JSON.stringify(session));
const merchant = merchants.find((m) => m.qrString);
if (!merchant?.qrString) throw new Error("merchant has no static QRIS");
console.log(`login ok: ${merchant.id} ${merchant.name}`);

const store = new Store(":memory:");
const gateway = new Gateway(store, new SecretBox("22".repeat(32)));
gateway.registerAdapter(adapter);
gateway.addAccount({
  provider: "gopay", label: merchant.name,
  staticQris: merchant.qrString, session: JSON.stringify(session),
});
const invoice = gateway.createInvoice({
  amount, reference: `demo-gopay-${Date.now()}`,
  idempotencyKey: `demo-gopay-${Date.now()}`, expiresInSeconds: 600,
});
console.log(`invoice ${invoice.id}`);
console.log(`bayar tepat: Rp${invoice.totalAmount} (dasar Rp${invoice.baseAmount} + kode unik ${invoice.uniqueCode})`);
console.log(`payload QR dinamis:\n${invoice.qrPayload}`);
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
