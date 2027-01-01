// Live-check a GoPay/GoBiz merchant login on the operator's own machine.
// OTP is typed locally and never printed or sent anywhere except GoID.
// Usage: node scripts/check-gopay.ts 08xxxxxxxxxx
import { createInterface } from "node:readline/promises";
import { GoPayAdapter } from "../src/providers/gopay.ts";
import type { MerchantAccount } from "../src/types.ts";

const phone = process.argv[2];
if (!phone) {
  console.error("Usage: node scripts/check-gopay.ts 08xxxxxxxxxx");
  process.exit(1);
}
const adapter = new GoPayAdapter();
const { otpToken } = await adapter.requestOtp(phone);
if (!otpToken) throw new Error("OTP request returned no otp_token");
console.log("OTP terkirim ke nomor merchant. Cek WhatsApp/SMS.");
const rl = createInterface({ input: process.stdin, output: process.stdout });
const otp = (await rl.question("Masukkan OTP: ")).trim();
rl.close();
const session = await adapter.verifyOtp(otp, otpToken);
console.log(`login ok, merchantId=${session.merchantId}`);

const merchants = await adapter.listMerchants(JSON.stringify(session));
console.log(`merchants: ${merchants.length}`);
for (const m of merchants) {
  console.log(`- ${m.id} ${m.name} qr=${m.qrString ? "ada" : "tidak ada"}`);
  if (m.qrString) console.log(`  static QRIS: ${m.qrString}`);
}

const account: MerchantAccount = {
  id: "check", provider: "gopay", label: "check", merchantName: "",
  nmid: null, staticQris: "", weight: 1, dailyTxCap: null, dailyAmountCap: null,
  health: "healthy", cooldownUntil: null, createdAt: 0,
};
const txs = await adapter.listRecentTransactions(
  account, JSON.stringify(session), Date.now() - 7 * 24 * 3600_000,
);
console.log(`transactions last 7d: ${txs.length}`);
for (const tx of txs.slice(0, 10)) {
  console.log(`- ${new Date(tx.occurredAt).toISOString()} Rp${tx.amount} ${tx.status} ${tx.id}`);
}
console.log("Simpan sesi ini ke gateway lewat endpoint admin bila mau dipakai permanen.");
