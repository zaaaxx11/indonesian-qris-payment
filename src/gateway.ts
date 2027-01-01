import { randomInt } from "node:crypto";
import { inspectQris, toDynamic } from "./emv.ts";
import { newId, signWebhook, SecretBox } from "./crypto.ts";
import { AccountPool } from "./pool.ts";
import { Store } from "./store.ts";
import { SessionExpiredError, ProviderRateLimitError, type ProviderAdapter } from "./providers/types.ts";
import type { CreateInvoiceInput, Invoice, MerchantAccount, ProviderName } from "./types.ts";

export interface GatewayOptions {
  uniqueCodeMin?: number; // default 100
  uniqueCodeMax?: number; // default 200
  defaultExpirySeconds?: number; // default 900 (15 minutes)
  webhookSecret?: string;
  now?: () => number;
}

const WEBHOOK_RETRY_DELAYS_MS = [0, 5_000, 30_000, 120_000, 600_000, 1_800_000, 3_600_000, 10_800_000, 21_600_000, 43_200_000];

export class Gateway {
  readonly store: Store;
  private pool: AccountPool;
  private adapters = new Map<ProviderName, ProviderAdapter>();
  private secretBox: SecretBox | null;
  private opts: Required<Omit<GatewayOptions, "webhookSecret">> & { webhookSecret: string };
  private pollInFlight = new Set<string>();
  private rateLimitStreak = new Map<string, number>();
  private dispatchInFlight = false;

  constructor(store: Store, secretBox: SecretBox | null, opts: GatewayOptions = {}) {
    this.store = store;
    this.secretBox = secretBox;
    this.pool = new AccountPool(store);
    this.opts = {
      uniqueCodeMin: opts.uniqueCodeMin ?? 100,
      uniqueCodeMax: opts.uniqueCodeMax ?? 200,
      defaultExpirySeconds: opts.defaultExpirySeconds ?? 900,
      webhookSecret: opts.webhookSecret ?? "",
      now: opts.now ?? (() => Date.now()),
    };
  }

  registerAdapter(adapter: ProviderAdapter): void {
    this.adapters.set(adapter.name, adapter);
  }

  addAccount(input: {
    provider: ProviderName; label: string; staticQris: string;
    session?: string; weight?: number;
  }): MerchantAccount {
    if (input.provider !== "shopeepay" && input.provider !== "gopay") {
      throw new Error("provider must be shopeepay or gopay");
    }
    if (!input.label || input.label.length > 100) throw new Error("label required, max 100 chars");
    if (input.weight !== undefined && (!Number.isInteger(input.weight) || input.weight < 1 || input.weight > 100)) {
      throw new Error("weight must be integer 1-100");
    }
    const info = inspectQris(input.staticQris);
    if (info.dynamic) throw new Error("staticQris must be a static payload (tag 01 = 11)");
    const account: MerchantAccount = {
      id: newId("acc"), provider: input.provider, label: input.label,
      merchantName: info.merchantName ?? input.label, nmid: info.nmid,
      staticQris: input.staticQris, weight: input.weight ?? 1,
      health: "healthy", cooldownUntil: null, createdAt: this.opts.now(),
    };
    const sessionEnc = input.session
      ? (this.secretBox ? this.secretBox.encrypt(input.session, account.id) : (() => { throw new Error("secret box required to store sessions"); })())
      : null;
    this.store.addAccount(account, sessionEnc);
    this.store.addEvent("account.connected", `${input.provider} account connected: ${account.merchantName}`,
      { provider: input.provider, accountId: account.id, now: this.opts.now() });
    return account;
  }

  linkSession(accountId: string, session: string): void {
    if (!this.secretBox) throw new Error("secret box required to store sessions");
    if (!this.store.getAccount(accountId)) throw new Error("account not found");
    this.store.setSessionEnc(accountId, this.secretBox.encrypt(session, accountId));
    this.store.setAccountHealth(accountId, "healthy");
  }

  setAccountHealth(accountId: string, health: MerchantAccount["health"]): void {
    if (!this.store.getAccount(accountId)) throw new Error("account not found");
    this.store.setAccountHealth(accountId, health);
  }

  // Manual cooldown from the dashboard, and clearing it early.
  cooldownAccount(accountId: string, minutes: number): void {
    if (!Number.isFinite(minutes) || minutes > 1440) throw new Error("minutes must be a number up to 1440");
    const account = this.store.getAccount(accountId);
    if (!account) throw new Error("account not found");
    if (minutes <= 0) {
      this.store.setAccountHealth(accountId, "healthy");
      this.rateLimitStreak.delete(accountId);
      this.store.addEvent("cooldown.cleared", `${account.provider} cooldown cleared manually`,
        { provider: account.provider, accountId, now: this.opts.now() });
      return;
    }
    this.store.setAccountHealth(accountId, "cooldown", this.opts.now() + minutes * 60_000);
    this.store.addEvent("cooldown.manual", `${account.provider} manual cooldown ${minutes}m`,
      { provider: account.provider, accountId, now: this.opts.now() });
  }

  hasSession(accountId: string): boolean {
    return this.store.getSessionEnc(accountId) !== null;
  }

  createInvoice(input: CreateInvoiceInput): Invoice {
    const existing = this.store.getInvoiceByIdempotency(input.idempotencyKey);
    if (existing) {
      if (existing.baseAmount !== input.amount || existing.reference !== input.reference) {
        throw new Error("idempotency key already used with different amount or reference");
      }
      return existing;
    }
    if (input.expiresInSeconds !== undefined && !Number.isFinite(input.expiresInSeconds)) {
      throw new Error("expires_in must be a number");
    }
    if (!Number.isInteger(input.amount) || input.amount <= 0 || input.amount > 100_000_000) {
      throw new Error("amount must be positive integer rupiah, max 100000000");
    }
    if (input.provider && input.provider !== "shopeepay" && input.provider !== "gopay") {
      throw new Error("provider must be shopeepay or gopay");
    }
    if (!input.reference || input.reference.length > 128) throw new Error("reference required, max 128 chars");
    if (!input.idempotencyKey || input.idempotencyKey.length > 128) {
      throw new Error("idempotencyKey required, max 128 chars");
    }
    if (input.callbackUrl) assertSafeCallbackUrl(input.callbackUrl);
    const now = this.opts.now();
    return this.store.transaction(() => this.createInvoiceInner(input, now));
  }

  private createInvoiceInner(input: CreateInvoiceInput, now: number): Invoice {
    const account = this.pool.pick(now, input.provider);
    const pendingTotals = new Set(this.store.pendingInvoices(account.id).map((i) => i.totalAmount));
    // Pick uniformly from the codes still free for this amount, so a
    // nearly-full code space cannot fail by unlucky retries.
    const freeCodes: number[] = [];
    for (let code = this.opts.uniqueCodeMin; code <= this.opts.uniqueCodeMax; code++) {
      if (!pendingTotals.has(input.amount + code)) freeCodes.push(code);
    }
    if (freeCodes.length === 0) {
      throw new Error("unique code space exhausted for this account and amount");
    }
    const uniqueCode = freeCodes[randomInt(freeCodes.length)];
    const total = input.amount + uniqueCode;
    const invoice: Invoice = {
      id: newId("inv"), reference: input.reference, accountId: account.id,
      provider: account.provider, baseAmount: input.amount, uniqueCode,
      totalAmount: total, status: "pending",
      qrPayload: toDynamic(account.staticQris, total),
      callbackUrl: input.callbackUrl ?? null, idempotencyKey: input.idempotencyKey,
      matchedTxId: null, createdAt: now,
      expiresAt: now + Math.min(Math.max(input.expiresInSeconds ?? this.opts.defaultExpirySeconds, 60), 86400) * 1000,
      paidAt: null,
    };
    this.store.addInvoice(invoice);
    this.store.addEvent("payment.waiting", `menunggu pembayaran: invoice ${invoice.id} total Rp${total} (dasar Rp${input.amount} + kode unik ${uniqueCode}) via ${account.provider}, kedaluwarsa ${new Date(invoice.expiresAt).toISOString()}`,
      { provider: account.provider, accountId: account.id, now });
    return invoice;
  }

  cancelInvoice(id: string): Invoice {
    const inv = this.store.getInvoice(id);
    if (!inv) throw new Error("invoice not found");
    if (inv.status === "pending") {
      const updated = this.store.transaction(() => {
        if (!this.store.transitionInvoice(id, "cancelled")) return null;
        const u = { ...inv, status: "cancelled" as const };
        this.store.addEvent("payment.cancelled", `pembayaran dibatalkan: invoice ${id} total Rp${inv.totalAmount}`,
          { provider: inv.provider, accountId: inv.accountId });
        this.queueWebhook(u, "invoice.cancelled");
        return u;
      });
      if (updated) return updated;
    }
    return inv;
  }

  // Manual approval after the operator verifies the mutation themselves.
  approveManually(id: string, note: string): Invoice {
    const inv = this.store.getInvoice(id);
    if (!inv) throw new Error("invoice not found");
    if (inv.status !== "pending") return inv;
    const now = this.opts.now();
    const updated = this.store.transaction(() => {
      if (!this.store.transitionInvoice(id, "paid", { matchedTxId: `manual:${note}`, paidAt: now })) return null;
      const u = { ...inv, status: "paid" as const, paidAt: now, matchedTxId: `manual:${note}` };
      this.store.addEvent("payment.success", `pembayaran sukses (approve manual ${note}): invoice ${id} total Rp${inv.totalAmount}`,
        { provider: inv.provider, accountId: inv.accountId, now });
      this.queueWebhook(u, "payment.paid");
      return u;
    });
    if (updated) return updated;
    return this.store.getInvoice(id) ?? inv;
  }

  // Sandbox helper: mark paid without a provider transaction.
  simulatePaid(id: string): Invoice {
    return this.approveManually(id, "simulated");
  }

  sweepExpired(): Invoice[] {
    const expired = this.store.expireDue(this.opts.now());
    for (const inv of expired) {
      this.store.addEvent("payment.failed", `pembayaran gagal/kedaluwarsa: invoice ${inv.id} total Rp${inv.totalAmount} tidak dibayar sampai batas waktu`,
        { provider: inv.provider, accountId: inv.accountId });
      this.queueWebhook(inv, "invoice.expired");
    }
    return expired;
  }

  // One polling pass for every account that has pending invoices.
  // Accounts with nothing pending cost the provider zero requests.
  async pollOnce(): Promise<{ matched: Invoice[]; errors: { accountId: string; error: string }[] }> {
    const now = this.opts.now();
    this.sweepExpired();
    const matched: Invoice[] = [];
    const errors: { accountId: string; error: string }[] = [];
    const accountIds = [...new Set(this.store.pendingInvoices().map((i) => i.accountId))];
    for (const accountId of accountIds) {
      if (this.pollInFlight.has(accountId)) continue;
      const account = this.store.getAccount(accountId);
      if (!account) continue;
      const adapter = this.adapters.get(account.provider);
      if (!adapter) { errors.push({ accountId, error: `no adapter for ${account.provider}` }); continue; }
      const sessionEnc = this.store.getSessionEnc(accountId);
      if (!sessionEnc || !this.secretBox) { errors.push({ accountId, error: "no merchant session linked" }); continue; }
      this.pollInFlight.add(accountId);
      try {
        const pending = this.store.pendingInvoices(accountId);
        const since = Math.min(...pending.map((i) => i.createdAt)) - 5 * 60_000;
        const txs = await adapter.listRecentTransactions(account, this.secretBox.decrypt(sessionEnc, accountId), since);
        this.rateLimitStreak.delete(accountId);
        for (const tx of txs) {
          if (tx.status !== "completed") continue;
          const invoice = pending.find(
            (i) => i.status === "pending" && i.totalAmount === tx.amount && tx.occurredAt >= i.createdAt - 60_000 && tx.occurredAt <= i.expiresAt + 5 * 60_000,
          );
          if (!invoice) continue;
          // Claim + transition + webhook outbox in ONE transaction:
          // a crash or a racing cancel can no longer consume the
          // provider transaction without paying the invoice.
          const updated = this.store.transaction(() => {
            const current = this.store.getInvoice(invoice.id);
            if (!current || current.status !== "pending") return null;
            if (!this.store.claimTransaction(tx.id, accountId, invoice.id, now)) return null;
            if (!this.store.transitionInvoice(invoice.id, "paid", { matchedTxId: tx.id, paidAt: now })) {
              throw new Error("transition lost after claim, rolling back");
            }
            const u = { ...invoice, status: "paid" as const, paidAt: now, matchedTxId: tx.id };
            this.store.addEvent("payment.success", `pembayaran sukses: invoice ${invoice.id} lunas Rp${invoice.totalAmount} tx ${tx.id}`,
              { provider: account.provider, accountId, now });
            this.queueWebhook(u, "payment.paid");
            return u;
          });
          if (updated) matched.push(updated);
        }
      } catch (err) {
        if (err instanceof SessionExpiredError) {
          this.store.setAccountHealth(accountId, "unhealthy");
          this.store.addEvent("limit.session_expired", `${account.provider} session expired, re-login required`,
            { provider: account.provider, accountId, now });
          errors.push({ accountId, error: "session expired, re-login required" });
        } else if (err instanceof ProviderRateLimitError) {
          // Cooldown escalation: base minutes (default 5, dashboard
          // setting), doubling per consecutive rate limit, capped at
          // max minutes (default 60). No daily caps anywhere.
          const streak = (this.rateLimitStreak.get(accountId) ?? 0) + 1;
          this.rateLimitStreak.set(accountId, streak);
          const baseMin = clampSetting(this.store.getSetting("cooldown_base_minutes"), 5);
          const maxMin = Math.max(baseMin, clampSetting(this.store.getSetting("cooldown_max_minutes"), 60));
          const cooldownMs = Math.min(baseMin * 60_000 * 2 ** (streak - 1), maxMin * 60_000);
          this.store.setAccountHealth(accountId, "cooldown", now + cooldownMs);
          this.store.addEvent("limit.rate_limited", `${account.provider} rate limited, cooldown ${Math.round(cooldownMs / 60_000)}m (streak ${streak})`,
            { provider: account.provider, accountId, now });
          errors.push({ accountId, error: "provider rate limited, cooling down" });
        } else {
          const message = err instanceof Error ? err.message : String(err);
          this.store.addEvent("payment.poll_error", `cek pembayaran gagal: ${account.provider} ${message}`,
            { provider: account.provider, accountId, now });
          errors.push({ accountId, error: message });
        }
      } finally {
        const refreshed = adapter.consumeRefreshedSession?.(accountId);
        if (refreshed && this.secretBox) {
          this.store.setSessionEnc(accountId, this.secretBox.encrypt(refreshed, accountId));
        }
        this.pollInFlight.delete(accountId);
      }
    }
    return { matched, errors };
  }

  private queueWebhook(invoice: Invoice, event: string): void {
    if (!invoice.callbackUrl) return;
    const now = this.opts.now();
    const payload = JSON.stringify({
      id: newId("evt"), event, created_at: new Date(now).toISOString(),
      data: {
        invoice_id: invoice.id, reference: invoice.reference, provider: invoice.provider,
        base_amount: invoice.baseAmount, unique_code: invoice.uniqueCode,
        total_amount: invoice.totalAmount, status: invoice.status,
        matched_tx_id: invoice.matchedTxId, paid_at: invoice.paidAt ? new Date(invoice.paidAt).toISOString() : null,
      },
    });
    this.store.addDelivery({
      id: newId("dlv"), invoiceId: invoice.id, event, url: invoice.callbackUrl,
      payload, nextAttemptAt: now, createdAt: now,
    });
  }

  async dispatchWebhooks(fetchFn: typeof fetch = fetch): Promise<void> {
    if (this.dispatchInFlight) return; // overlapping loops must not double-send
    this.dispatchInFlight = true;
    try {
      await this.dispatchWebhooksInner(fetchFn);
    } finally {
      this.dispatchInFlight = false;
    }
  }

  private async dispatchWebhooksInner(fetchFn: typeof fetch): Promise<void> {
    const now = this.opts.now();
    for (const d of this.store.dueDeliveries(now)) {
      const attempts = Number(d.attempts) + 1;
      const timestamp = Math.floor(now / 1000);
      try {
        const res = await fetchFn(String(d.url), {
          method: "POST",
          redirect: "manual",
          signal: AbortSignal.timeout(10_000),
          headers: {
            "content-type": "application/json",
            "x-qris-event": String(d.event),
            "x-qris-delivery": String(d.id),
            "x-qris-timestamp": String(timestamp),
            "x-qris-signature": signWebhook(this.opts.webhookSecret, String(d.payload), timestamp),
          },
          body: String(d.payload),
        });
        if (res.ok) {
          this.store.updateDelivery(String(d.id), { attempts, status: "delivered", nextAttemptAt: now, lastError: null });
          this.store.addEvent("webhook.delivered", `webhook ${d.event} terkirim untuk invoice ${d.invoice_id} (percobaan ${attempts})`);
        } else {
          throw new Error(`HTTP ${res.status}`);
        }
      } catch (err) {
        const exhausted = attempts >= WEBHOOK_RETRY_DELAYS_MS.length;
        this.store.addEvent(exhausted ? "webhook.dead" : "webhook.failed",
          `webhook ${d.event} gagal untuk invoice ${d.invoice_id} (percobaan ${attempts}${exhausted ? ", menyerah" : ", akan dicoba lagi"}): ${err instanceof Error ? err.message : String(err)}`);
        this.store.updateDelivery(String(d.id), {
          attempts, status: exhausted ? "dead" : "pending",
          nextAttemptAt: now + (WEBHOOK_RETRY_DELAYS_MS[attempts] ?? 43_200_000),
          lastError: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }
}

// Webhook targets must be public HTTPS. This blocks the classic SSRF
// shapes (cloud metadata, localhost, private ranges) at invoice
// creation; DNS rebinding remains a deployment concern, so run the
// gateway where outbound traffic to internal services is firewalled.
export function assertSafeCallbackUrl(raw: string): void {
  let url: URL;
  try { url = new URL(raw); } catch { throw new Error("callback_url must be a valid URL"); }
  if (url.protocol !== "https:") throw new Error("callback_url must use https");
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new Error("callback_url host not allowed");
  }
  const v4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    if (a === 10 || a === 127 || a === 0 || (a === 172 && b >= 16 && b <= 31) ||
        (a === 192 && b === 168) || (a === 169 && b === 254) || a >= 224 ||
        (a === 100 && b >= 64 && b <= 127) || (a === 198 && (b === 18 || b === 19)) ||
        (a === 192 && b === 0)) {
      throw new Error("callback_url host not allowed");
    }
  }
  if (host.includes(":") && (host === "::1" || host === "::" || host.startsWith("fe80") ||
      host.startsWith("fc") || host.startsWith("fd") || host.startsWith("::ffff:"))) {
    throw new Error("callback_url host not allowed");
  }
}


function clampSetting(raw: string | null, fallback: number): number {
  const n = Number(raw);
  return Number.isFinite(n) && n >= 1 && n <= 1440 ? n : fallback;
}
