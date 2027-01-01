import { DatabaseSync } from "node:sqlite";
import type { Invoice, MerchantAccount, ProviderName } from "./types.ts";

export class Store {
  private db: DatabaseSync;
  constructor(path = ":memory:") {
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS accounts (
        id TEXT PRIMARY KEY, provider TEXT NOT NULL, label TEXT NOT NULL,
        merchant_name TEXT NOT NULL, nmid TEXT, static_qris TEXT NOT NULL,
        session_enc TEXT, weight INTEGER NOT NULL DEFAULT 1,
        health TEXT NOT NULL DEFAULT 'healthy', cooldown_until INTEGER,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS invoices (
        id TEXT PRIMARY KEY, reference TEXT NOT NULL, account_id TEXT NOT NULL,
        provider TEXT NOT NULL, base_amount INTEGER NOT NULL, unique_code INTEGER NOT NULL,
        total_amount INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
        qr_payload TEXT NOT NULL, callback_url TEXT,
        idempotency_key TEXT NOT NULL UNIQUE, matched_tx_id TEXT,
        created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, paid_at INTEGER
      );
      CREATE INDEX IF NOT EXISTS idx_invoices_pending
        ON invoices (account_id, status, total_amount);
      CREATE TABLE IF NOT EXISTS seen_transactions (
        tx_id TEXT PRIMARY KEY, account_id TEXT NOT NULL,
        invoice_id TEXT, seen_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS events (
        id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL,
        provider TEXT, account_id TEXT, message TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_events_created ON events (created_at);
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY, value TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS webhook_deliveries (
        id TEXT PRIMARY KEY, invoice_id TEXT NOT NULL, event TEXT NOT NULL,
        url TEXT NOT NULL, payload TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'pending', next_attempt_at INTEGER NOT NULL,
        last_error TEXT, created_at INTEGER NOT NULL
      );
    `);
  }

  // Atomic unit: claim + transition + webhook outbox commit together
  // or not at all. BEGIN IMMEDIATE also serializes multi-instance use.
  transaction<T>(fn: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      this.db.exec("COMMIT");
      return result;
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
  }

  addAccount(a: MerchantAccount, sessionEnc: string | null): void {
    this.db.prepare(`INSERT INTO accounts
      (id, provider, label, merchant_name, nmid, static_qris, session_enc, weight,
       health, cooldown_until, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(a.id, a.provider, a.label, a.merchantName, a.nmid, a.staticQris, sessionEnc,
        a.weight, a.health, a.cooldownUntil, a.createdAt);
  }

  listAccounts(provider?: ProviderName): MerchantAccount[] {
    const rows = provider
      ? this.db.prepare("SELECT * FROM accounts WHERE provider = ?").all(provider)
      : this.db.prepare("SELECT * FROM accounts").all();
    return (rows as Record<string, unknown>[]).map(rowToAccount);
  }

  getAccount(id: string): MerchantAccount | null {
    const row = this.db.prepare("SELECT * FROM accounts WHERE id = ?").get(id) as Record<string, unknown> | undefined;
    return row ? rowToAccount(row) : null;
  }

  setAccountHealth(id: string, health: MerchantAccount["health"], cooldownUntil: number | null = null): void {
    this.db.prepare("UPDATE accounts SET health = ?, cooldown_until = ? WHERE id = ?").run(health, cooldownUntil, id);
  }

  getSessionEnc(id: string): string | null {
    const row = this.db.prepare("SELECT session_enc FROM accounts WHERE id = ?").get(id) as { session_enc: string | null } | undefined;
    return row?.session_enc ?? null;
  }

  setSessionEnc(id: string, sessionEnc: string): void {
    this.db.prepare("UPDATE accounts SET session_enc = ? WHERE id = ?").run(sessionEnc, id);
  }

  addInvoice(inv: Invoice): void {
    this.db.prepare(`INSERT INTO invoices
      (id, reference, account_id, provider, base_amount, unique_code, total_amount, status,
       qr_payload, callback_url, idempotency_key, matched_tx_id, created_at, expires_at, paid_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(inv.id, inv.reference, inv.accountId, inv.provider, inv.baseAmount, inv.uniqueCode,
        inv.totalAmount, inv.status, inv.qrPayload, inv.callbackUrl, inv.idempotencyKey,
        inv.matchedTxId, inv.createdAt, inv.expiresAt, inv.paidAt);
  }

  getInvoice(id: string): Invoice | null {
    const row = this.db.prepare("SELECT * FROM invoices WHERE id = ?").get(id) as Record<string, unknown> | undefined;
    return row ? rowToInvoice(row) : null;
  }

  getInvoiceByIdempotency(key: string): Invoice | null {
    const row = this.db.prepare("SELECT * FROM invoices WHERE idempotency_key = ?").get(key) as Record<string, unknown> | undefined;
    return row ? rowToInvoice(row) : null;
  }

  listInvoices(limit = 50): Invoice[] {
    const rows = this.db.prepare("SELECT * FROM invoices ORDER BY created_at DESC LIMIT ?").all(limit);
    return (rows as Record<string, unknown>[]).map(rowToInvoice);
  }

  pendingInvoices(accountId?: string): Invoice[] {
    const rows = accountId
      ? this.db.prepare("SELECT * FROM invoices WHERE status = 'pending' AND account_id = ?").all(accountId)
      : this.db.prepare("SELECT * FROM invoices WHERE status = 'pending'").all();
    return (rows as Record<string, unknown>[]).map(rowToInvoice);
  }

  // Atomic claim: only one caller can move an invoice out of pending.
  transitionInvoice(id: string, to: Invoice["status"], patch: { matchedTxId?: string; paidAt?: number } = {}): boolean {
    const res = this.db.prepare(
      "UPDATE invoices SET status = ?, matched_tx_id = COALESCE(?, matched_tx_id), paid_at = COALESCE(?, paid_at) WHERE id = ? AND status = 'pending'",
    ).run(to, patch.matchedTxId ?? null, patch.paidAt ?? null, id);
    return Number(res.changes) === 1;
  }

  expireDue(now: number): Invoice[] {
    const due = this.db.prepare("SELECT * FROM invoices WHERE status = 'pending' AND expires_at <= ?").all(now) as Record<string, unknown>[];
    const expired: Invoice[] = [];
    for (const row of due) {
      const inv = rowToInvoice(row);
      if (this.transitionInvoice(inv.id, "expired")) expired.push({ ...inv, status: "expired" });
    }
    return expired;
  }

  // Returns false when the provider transaction was already consumed.
  claimTransaction(txId: string, accountId: string, invoiceId: string | null, now: number): boolean {
    try {
      this.db.prepare("INSERT INTO seen_transactions (tx_id, account_id, invoice_id, seen_at) VALUES (?, ?, ?, ?)")
        .run(txId, accountId, invoiceId, now);
      return true;
    } catch (err) {
      if (String(err).includes("UNIQUE") || String(err).includes("constraint")) return false;
      throw err; // disk full / locked must surface, not look like replay
    }
  }

  addDelivery(d: { id: string; invoiceId: string; event: string; url: string; payload: string; nextAttemptAt: number; createdAt: number }): void {
    this.db.prepare(`INSERT INTO webhook_deliveries
      (id, invoice_id, event, url, payload, attempts, status, next_attempt_at, created_at)
      VALUES (?, ?, ?, ?, ?, 0, 'pending', ?, ?)`)
      .run(d.id, d.invoiceId, d.event, d.url, d.payload, d.nextAttemptAt, d.createdAt);
  }

  dueDeliveries(now: number, limit = 20): Record<string, unknown>[] {
    return this.db.prepare(
      "SELECT * FROM webhook_deliveries WHERE status = 'pending' AND next_attempt_at <= ? ORDER BY next_attempt_at LIMIT ?",
    ).all(now, limit) as Record<string, unknown>[];
  }

  addEvent(kind: string, message: string, opts: { provider?: string; accountId?: string; now?: number } = {}): void {
    this.db.prepare("INSERT INTO events (kind, provider, account_id, message, created_at) VALUES (?, ?, ?, ?, ?)")
      .run(kind, opts.provider ?? null, opts.accountId ?? null, message, opts.now ?? Date.now());
  }

  listEvents(limit = 50): Record<string, unknown>[] {
    return this.db.prepare("SELECT * FROM events ORDER BY id DESC LIMIT ?").all(limit) as Record<string, unknown>[];
  }

  // Autoprune: operational logs and finished webhook deliveries older
  // than the retention window. Invoices and seen_transactions are
  // financial records and are never pruned here.
  prune(retentionMs: number, now: number): { events: number; deliveries: number } {
    const cutoff = now - retentionMs;
    const events = this.db.prepare("DELETE FROM events WHERE created_at < ?").run(cutoff);
    const deliveries = this.db.prepare(
      "DELETE FROM webhook_deliveries WHERE status IN ('delivered', 'dead') AND created_at < ?",
    ).run(cutoff);
    return { events: Number(events.changes), deliveries: Number(deliveries.changes) };
  }

  // Paid revenue since a timestamp, split per provider.
  revenueSince(since: number): { provider: string; txCount: number; amount: number }[] {
    const rows = this.db.prepare(
      `SELECT provider, COUNT(*) AS c, COALESCE(SUM(total_amount), 0) AS s
       FROM invoices WHERE status = 'paid' AND paid_at >= ? GROUP BY provider`,
    ).all(since) as Record<string, unknown>[];
    return rows.map((r) => ({ provider: String(r.provider), txCount: Number(r.c), amount: Number(r.s) }));
  }

  getSetting(key: string): string | null {
    const row = this.db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as { value: string } | undefined;
    return row?.value ?? null;
  }

  setSetting(key: string, value: string): void {
    this.db.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
      .run(key, value);
  }

  countEvents(): number {
    const row = this.db.prepare("SELECT COUNT(*) AS c FROM events").get() as { c: number };
    return Number(row.c);
  }

  deliveryCounts(): { pending: number; delivered: number; dead: number } {
    const rows = this.db.prepare(
      "SELECT status, COUNT(*) AS c FROM webhook_deliveries GROUP BY status",
    ).all() as Record<string, unknown>[];
    const out = { pending: 0, delivered: 0, dead: 0 };
    for (const r of rows) {
      if (r.status === "pending" || r.status === "delivered" || r.status === "dead") {
        out[r.status] = Number(r.c);
      }
    }
    return out;
  }

  // Paid invoices since a timestamp for the dashboard revenue chart.
  paidSince(since: number): { provider: string; totalAmount: number; paidAt: number }[] {
    const rows = this.db.prepare(
      `SELECT provider, total_amount, paid_at FROM invoices
       WHERE status = 'paid' AND paid_at >= ? ORDER BY paid_at`,
    ).all(since) as Record<string, unknown>[];
    return rows.map((r) => ({
      provider: String(r.provider), totalAmount: Number(r.total_amount), paidAt: Number(r.paid_at),
    }));
  }

  updateDelivery(id: string, patch: { attempts: number; status: string; nextAttemptAt: number; lastError: string | null }): void {
    this.db.prepare("UPDATE webhook_deliveries SET attempts = ?, status = ?, next_attempt_at = ?, last_error = ? WHERE id = ?")
      .run(patch.attempts, patch.status, patch.nextAttemptAt, patch.lastError, id);
  }
}

function rowToAccount(r: Record<string, unknown>): MerchantAccount {
  return {
    id: String(r.id), provider: r.provider as ProviderName, label: String(r.label),
    merchantName: String(r.merchant_name), nmid: (r.nmid as string) ?? null,
    staticQris: String(r.static_qris), weight: Number(r.weight),
    health: r.health as MerchantAccount["health"],
    cooldownUntil: r.cooldown_until === null ? null : Number(r.cooldown_until),
    createdAt: Number(r.created_at),
  };
}

function rowToInvoice(r: Record<string, unknown>): Invoice {
  return {
    id: String(r.id), reference: String(r.reference), accountId: String(r.account_id),
    provider: r.provider as ProviderName, baseAmount: Number(r.base_amount),
    uniqueCode: Number(r.unique_code), totalAmount: Number(r.total_amount),
    status: r.status as Invoice["status"], qrPayload: String(r.qr_payload),
    callbackUrl: (r.callback_url as string) ?? null,
    idempotencyKey: String(r.idempotency_key),
    matchedTxId: (r.matched_tx_id as string) ?? null,
    createdAt: Number(r.created_at), expiresAt: Number(r.expires_at),
    paidAt: r.paid_at === null ? null : Number(r.paid_at),
  };
}
