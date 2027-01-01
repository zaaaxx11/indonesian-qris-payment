import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { Gateway } from "./gateway.ts";
import { Store } from "./store.ts";
import { SecretBox } from "./crypto.ts";
import { ShopeePayAdapter } from "./providers/shopeepay.ts";
import { GoPayAdapter } from "./providers/gopay.ts";
import { isDashboardTheme, renderDashboard, type DashboardTheme } from "./dashboard.ts";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";

// Vendored jsQR (Apache-2.0, see src/vendor/jsqr.LICENSE) so the dashboard
// can decode an uploaded QRIS image locally in any browser.
const jsqrSource = readFileSync(new URL("./vendor/jsqr.js", import.meta.url), "utf8");

// Environment:
//   PORT                listen port (default 8787)
//   DATABASE_PATH       SQLite file (default ./qris-gateway.db)
//   API_KEY             key for invoice API callers (required)
//   ADMIN_KEY           key for account management (required, different from API_KEY)
//   ENCRYPTION_KEY      64-char hex AES-256 key for merchant sessions
//   WEBHOOK_SECRET      HMAC secret for outbound webhooks
//   POLL_INTERVAL_MS    provider polling interval while invoices pending (default 10000)
//   DASHBOARD_THEME     studio | kaku | ops | minimal (default kaku)
//   LOG_RETENTION_DAYS  event log autoprune window (default 30)
//   HOST                bind address (default 127.0.0.1, put a reverse proxy in front)
//   ENABLE_SIMULATE_PAID  "true" enables the sandbox simulate-paid endpoint (default off)
//   INVOICE_EXPIRY_MINUTES  default payment timeout in minutes (default 15)

const apiKey = process.env.API_KEY ?? "";
const adminKey = process.env.ADMIN_KEY ?? "";
if (!apiKey || !adminKey || apiKey === adminKey) {
  console.error("API_KEY and ADMIN_KEY are required and must differ");
  process.exit(1);
}
if (!process.env.ENCRYPTION_KEY || !process.env.WEBHOOK_SECRET) {
  console.error("ENCRYPTION_KEY and WEBHOOK_SECRET are required (sessions and signed webhooks)");
  process.exit(1);
}
const simulateEnabled = process.env.ENABLE_SIMULATE_PAID === "true";

const store = new Store(process.env.DATABASE_PATH ?? "./qris-gateway.db");
const secretBox = process.env.ENCRYPTION_KEY ? new SecretBox(process.env.ENCRYPTION_KEY) : null;
const expiryMinutes = Number(process.env.INVOICE_EXPIRY_MINUTES ?? 15);
const gateway = new Gateway(store, secretBox, {
  webhookSecret: process.env.WEBHOOK_SECRET ?? "",
  defaultExpirySeconds: Number.isFinite(expiryMinutes) && expiryMinutes > 0 ? expiryMinutes * 60 : 900,
});
const shopeeAdapter = new ShopeePayAdapter();
gateway.registerAdapter(shopeeAdapter);
const gopayAdapter = new GoPayAdapter();
gateway.registerAdapter(gopayAdapter);
const dashboardTheme: DashboardTheme = isDashboardTheme(process.env.DASHBOARD_THEME)
  ? process.env.DASHBOARD_THEME : "kaku";
const adminSessions = new Map<string, number>(); // token -> expiry epoch ms

// Dashboard settings persisted in the store; env only seeds retention.
function readSettings() {
  const num = (key: string, fallback: number) => {
    const n = Number(store.getSetting(key));
    return Number.isFinite(n) && n >= 1 && n <= 1440 ? n : fallback;
  };
  const cooldownBaseMinutes = num("cooldown_base_minutes", 5);
  return {
    cooldownBaseMinutes,
    cooldownMaxMinutes: Math.max(cooldownBaseMinutes, num("cooldown_max_minutes", 60)),
    logRetentionDays: num("log_retention_days", Number(process.env.LOG_RETENTION_DAYS ?? 30) || 30),
  };
}
const loginAttempts = new Map<string, { count: number; lockedUntil: number }>();

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {
    "content-type": "application/json",
    "x-content-type-options": "nosniff",
    "cache-control": "no-store",
  });
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > 64 * 1024) throw new Error("body too large");
    chunks.push(chunk as Buffer);
  }
  if (chunks.length === 0) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
}

function keyMatches(given: string, expected: string): boolean {
  const a = Buffer.from(given); const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function authorized(req: IncomingMessage, key: string): boolean {
  const header = req.headers.authorization ?? "";
  return header.startsWith("Bearer ") && keyMatches(header.slice(7), key);
}

function adminAuthorized(req: IncomingMessage): boolean {
  if (authorized(req, adminKey)) return true;
  const cookie = req.headers.cookie ?? "";
  const match = cookie.match(/(?:^|;\s*)qris_admin=([^;]+)/);
  if (!match) return false;
  const expiry = adminSessions.get(match[1]);
  if (!expiry || expiry < Date.now()) { adminSessions.delete(match[1]); return false; }
  return true;
}

function accountView(account: ReturnType<Store["listAccounts"]>[number]) {
  const { staticQris: _staticQris, ...rest } = account;
  return { ...rest, hasSession: gateway.hasSession(account.id) };
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  const path = url.pathname;
  try {
    if (path === "/healthz") return json(res, 200, { ok: true });

    if ((path === "/admin" || path === "/") && req.method === "GET") {
      res.writeHead(200, {
        "content-type": "text/html; charset=utf-8", "cache-control": "no-store",
        "x-content-type-options": "nosniff", "x-frame-options": "DENY",
        "referrer-policy": "no-referrer",
        "content-security-policy": "default-src 'none'; script-src 'unsafe-inline' 'self'; style-src 'unsafe-inline'; connect-src 'self'; img-src data: blob:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
      });
      return res.end(renderDashboard(dashboardTheme));
    }

    if (path === "/admin/vendor/jsqr.js" && req.method === "GET") {
      res.writeHead(200, {
        "content-type": "text/javascript; charset=utf-8",
        "cache-control": "private, max-age=86400",
        "x-content-type-options": "nosniff",
      });
      return res.end(jsqrSource);
    }

    if (path === "/admin/api/login" && req.method === "POST") {
      const ip = req.socket.remoteAddress ?? "unknown";
      const attempt = loginAttempts.get(ip);
      if (attempt && attempt.lockedUntil > Date.now()) {
        return json(res, 429, { error: "terlalu banyak percobaan, coba lagi nanti" });
      }
      const b = await readBody(req);
      if (!keyMatches(String(b.admin_key ?? ""), adminKey)) {
        const base = attempt && attempt.lockedUntil > 0 && attempt.lockedUntil <= Date.now() ? 0 : (attempt?.count ?? 0);
        const count = base + 1;
        loginAttempts.set(ip, { count, lockedUntil: count >= 5 ? Date.now() + 15 * 60_000 : 0 });
        store.addEvent("auth.login_failed", `admin login failed from ${ip}`);
        return json(res, 401, { error: "admin key salah" });
      }
      loginAttempts.delete(ip);
      const token = randomBytes(32).toString("hex");
      adminSessions.set(token, Date.now() + 86400_000);
      const secure = req.headers["x-forwarded-proto"] === "https" ? "; Secure" : "";
      res.setHeader("set-cookie", `qris_admin=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=86400${secure}`);
      return json(res, 200, { ok: true });
    }

    if (path.startsWith("/admin/api/")) {
      if (!adminAuthorized(req)) return json(res, 401, { error: "unauthorized" });
      if (path === "/admin/api/logout" && req.method === "POST") {
        const match = (req.headers.cookie ?? "").match(/(?:^|;\s*)qris_admin=([^;]+)/);
        if (match) adminSessions.delete(match[1]);
        res.setHeader("set-cookie", "qris_admin=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0");
        return json(res, 200, { ok: true });
      }
      if (path === "/admin/api/overview" && req.method === "GET") {
        const accounts = store.listAccounts();
        const invoices = store.listInvoices(50);
        const dayStart = Math.floor((Date.now() + 7 * 3600_000) / 86400_000) * 86400_000 - 7 * 3600_000;
        const revenue = (since: number) => {
          const rows = store.revenueSince(since);
          const byProvider: Record<string, { txCount: number; amount: number }> = {
            shopeepay: { txCount: 0, amount: 0 }, gopay: { txCount: 0, amount: 0 },
          };
          for (const row of rows) byProvider[row.provider] = { txCount: row.txCount, amount: row.amount };
          return {
            total: rows.reduce((sum, r) => sum + r.amount, 0),
            txCount: rows.reduce((sum, r) => sum + r.txCount, 0),
            byProvider,
          };
        };
        const todayRevenue = revenue(dayStart);
        const nowMs = Date.now();
        const perluCek = (i: (typeof invoices)[number]) =>
          i.status === "pending" && nowMs > i.createdAt + (i.expiresAt - i.createdAt) / 2;
        // Revenue chart buckets from real paid invoices: hourly (WIB)
        // for today, daily for 7/30 days, split all/shopeepay/gopay.
        const chartFor = (since: number, buckets: number, bucketMs: number) => {
          const paid = store.paidSince(since);
          const make = () => Array.from({ length: buckets }, (_, i) => ({
            label: bucketMs === 3600_000
              ? String(new Date(since + i * bucketMs + 7 * 3600_000).getUTCHours()).padStart(2, "0")
              : new Date(since + i * bucketMs + 7 * 3600_000).toISOString().slice(5, 10),
            amount: 0, txCount: 0,
          }));
          const out: Record<string, ReturnType<typeof make>> = {
            all: make(), shopeepay: make(), gopay: make(),
          };
          for (const row of paid) {
            const idx = Math.min(buckets - 1, Math.max(0, Math.floor((row.paidAt - since) / bucketMs)));
            for (const key of ["all", row.provider]) {
              if (!out[key]) continue;
              out[key][idx].amount += row.totalAmount;
              out[key][idx].txCount += 1;
            }
          }
          return out;
        };
        return json(res, 200, {
          accounts: accounts.map(accountView), invoices,
          events: store.listEvents(100),
          settings: readSettings(),
          chart: {
            today: chartFor(dayStart, 24, 3600_000),
            last7Days: chartFor(dayStart - 6 * 86400_000, 7, 86400_000),
            last30Days: chartFor(dayStart - 29 * 86400_000, 30, 86400_000),
          },
          stats: {
            accounts: accounts.length,
            healthyAccounts: accounts.filter((a) => a.health === "healthy").length,
            pending: store.pendingInvoices().length,
            perluCek: invoices.filter(perluCek).length,
            events: store.countEvents(),
            webhook: store.deliveryCounts(),
            paidToday: todayRevenue.txCount,
            paidAmountToday: todayRevenue.total,
            revenue: {
              today: revenue(dayStart),
              last7Days: revenue(dayStart - 6 * 86400_000),
              last30Days: revenue(dayStart - 29 * 86400_000),
            },
          },
        });
      }
      if (path === "/admin/api/accounts" && req.method === "POST") {
        const b = await readBody(req);
        let session = b.session ? String(b.session) : undefined;
        // Bind ShopeePay sessions to one store so payments to other
        // stores on the same token cannot settle this account's invoices.
        if (b.provider === "shopeepay" && session && !session.trim().startsWith("{")) {
          const stores = await shopeeAdapter.listStores(session);
          const wanted = b.store_id ? String(b.store_id) : stores.length === 1 ? stores[0].id : "";
          if (!wanted) {
            throw new Error(`token has ${stores.length} stores (${stores.map((x) => x.id).join(", ")}), pass store_id`);
          }
          session = JSON.stringify({ token: session.trim(), storeId: wanted });
        }
        const account = gateway.addAccount({
          provider: b.provider as "shopeepay" | "gopay",
          label: String(b.label ?? ""), staticQris: String(b.static_qris ?? ""),
          session,
        });
        return json(res, 201, { account: accountView(account) });
      }
      const healthMatch = path.match(/^\/admin\/api\/accounts\/([^/]+)\/health$/);
      if (healthMatch && req.method === "POST") {
        const b = await readBody(req);
        const health = String(b.health ?? "");
        if (health !== "healthy" && health !== "disabled") return json(res, 400, { error: "health must be healthy or disabled" });
        gateway.setAccountHealth(healthMatch[1], health);
        return json(res, 200, { ok: true });
      }
      const cooldownMatch = path.match(/^\/admin\/api\/accounts\/([^/]+)\/cooldown$/);
      if (cooldownMatch && req.method === "POST") {
        const b = await readBody(req);
        gateway.cooldownAccount(cooldownMatch[1], Number(b.minutes ?? 5));
        return json(res, 200, { ok: true });
      }
      if (path === "/admin/api/gopay/otp" && req.method === "POST") {
        const b = await readBody(req);
        const result = await gopayAdapter.requestOtp(String(b.phone ?? ""));
        return json(res, 200, { otp_token: result.otpToken ?? "" });
      }
      if (path === "/admin/api/gopay/verify" && req.method === "POST") {
        const b = await readBody(req);
        const session = await gopayAdapter.verifyOtp(String(b.otp ?? ""), String(b.otp_token ?? ""));
        const merchants = await gopayAdapter.listMerchants(JSON.stringify(session));
        const merchant = merchants.find((m) => m.qrString);
        if (!merchant?.qrString) throw new Error("GoPay login ok but no static QRIS found on merchant");
        const existing = store.listAccounts("gopay").find((a) => a.merchantName === merchant.name);
        if (existing) {
          gateway.linkSession(existing.id, JSON.stringify(session));
          return json(res, 200, { account: accountView(store.getAccount(existing.id) ?? existing) });
        }
        const account = gateway.addAccount({
          provider: "gopay", label: merchant.name || "GoPay",
          staticQris: merchant.qrString, session: JSON.stringify(session),
        });
        return json(res, 201, { account: accountView(account) });
      }
      if (path === "/admin/api/invoices" && req.method === "POST") {
        const b = await readBody(req);
        const invoice = gateway.createInvoice({
          amount: Number(b.amount), reference: "dashboard-test",
          expiresInSeconds: b.expiry_minutes ? Number(b.expiry_minutes) * 60 : undefined,
          idempotencyKey: `dashboard-${Date.now()}-${randomBytes(4).toString("hex")}`,
          provider: b.provider as "shopeepay" | "gopay" | undefined,
        });
        return json(res, 201, { invoice });
      }
      const approveMatch = path.match(/^\/admin\/api\/invoices\/([^/]+)\/approve$/);
      if (approveMatch && req.method === "POST") {
        return json(res, 200, { invoice: gateway.approveManually(approveMatch[1], "dashboard") });
      }
      if (path === "/admin/api/settings" && req.method === "GET") {
        return json(res, 200, { settings: readSettings() });
      }
      if (path === "/admin/api/settings" && req.method === "POST") {
        const b = await readBody(req);
        const valid = (v: unknown) => Number.isInteger(Number(v)) && Number(v) >= 1 && Number(v) <= 1440;
        if (b.cooldown_base_minutes !== undefined || b.cooldown_max_minutes !== undefined) {
          const base = Number(b.cooldown_base_minutes ?? readSettings().cooldownBaseMinutes);
          const max = Number(b.cooldown_max_minutes ?? readSettings().cooldownMaxMinutes);
          if (!valid(base) || !valid(max) || max < base) {
            return json(res, 400, { error: "cooldown harus 1-1440 menit dan maksimum >= awal" });
          }
          store.setSetting("cooldown_base_minutes", String(base));
          store.setSetting("cooldown_max_minutes", String(max));
          store.addEvent("settings.cooldown", `aturan cooldown diubah: awal ${base}m maksimum ${max}m`);
        }
        if (b.log_retention_days !== undefined) {
          if (!valid(b.log_retention_days)) {
            return json(res, 400, { error: "retensi log harus 1-1440 hari" });
          }
          store.setSetting("log_retention_days", String(Number(b.log_retention_days)));
          store.addEvent("settings.retention", `retensi log diubah: ${Number(b.log_retention_days)} hari`);
        }
        return json(res, 200, { settings: readSettings() });
      }
      if (path === "/admin/api/logs/prune" && req.method === "POST") {
        const b = await readBody(req);
        if (b.log_retention_days !== undefined) {
          const days = Number(b.log_retention_days);
          if (!Number.isInteger(days) || days < 1 || days > 1440) {
            return json(res, 400, { error: "retensi log harus 1-1440 hari" });
          }
          store.setSetting("log_retention_days", String(days));
        }
        const days = readSettings().logRetentionDays;
        const pruned = store.prune(days * 86400_000, Date.now());
        store.addEvent("logs.pruned", `prune manual: ${pruned.events} log, ${pruned.deliveries} webhook selesai dihapus (retensi ${days} hari)`);
        return json(res, 200, { pruned, settings: readSettings(), events: store.countEvents() });
      }
      if (path === "/admin/api/poll" && req.method === "POST") {
        const result = await gateway.pollOnce();
        return json(res, 200, { matched: result.matched.length, errors: result.errors.map((e) => e.error) });
      }
      return json(res, 404, { error: "not found" });
    }


    if (path === "/v1/accounts" && req.method === "POST") {
      if (!authorized(req, adminKey)) return json(res, 401, { error: "unauthorized" });
      const b = await readBody(req);
      const account = gateway.addAccount({
        provider: b.provider as "shopeepay" | "gopay",
        label: String(b.label ?? ""), staticQris: String(b.static_qris ?? ""),
        session: b.session ? String(b.session) : undefined,
        weight: b.weight ? Number(b.weight) : undefined,
      });
      return json(res, 201, { account });
    }

    if (path === "/v1/accounts" && req.method === "GET") {
      if (!authorized(req, adminKey)) return json(res, 401, { error: "unauthorized" });
      return json(res, 200, { accounts: store.listAccounts() });
    }

    if (path === "/v1/invoices" && req.method === "POST") {
      if (!authorized(req, apiKey)) return json(res, 401, { error: "unauthorized" });
      const idempotencyKey = req.headers["idempotency-key"];
      if (!idempotencyKey || Array.isArray(idempotencyKey)) {
        return json(res, 400, { error: "Idempotency-Key header required" });
      }
      const b = await readBody(req);
      try {
        const invoice = gateway.createInvoice({
          amount: Number(b.amount), reference: String(b.reference ?? ""),
          idempotencyKey, expiresInSeconds: b.expires_in ? Number(b.expires_in) : undefined,
          callbackUrl: b.callback_url ? String(b.callback_url) : undefined,
          provider: b.provider as "shopeepay" | "gopay" | undefined,
        });
        return json(res, 201, { invoice });
      } catch (err) {
        store.addEvent("payment.create_failed",
          `buat invoice gagal: reference ${String(b.reference ?? "-")} amount ${String(b.amount ?? "-")}: ${err instanceof Error ? err.message : String(err)}`);
        throw err;
      }
    }

    const invoiceMatch = path.match(/^\/v1\/invoices\/([^/]+)(\/cancel|\/simulate-paid)?$/);
    if (invoiceMatch) {
      const [, id, action] = invoiceMatch;
      if (action === "/simulate-paid") {
        if (!simulateEnabled) return json(res, 403, { error: "simulate-paid disabled (ENABLE_SIMULATE_PAID)" });
        if (!authorized(req, adminKey)) return json(res, 401, { error: "unauthorized" });
        return json(res, 200, { invoice: gateway.simulatePaid(id) });
      }
      if (!authorized(req, apiKey)) return json(res, 401, { error: "unauthorized" });
      if (action === "/cancel" && req.method === "POST") {
        return json(res, 200, { invoice: gateway.cancelInvoice(id) });
      }
      if (!action && req.method === "GET") {
        const invoice = store.getInvoice(id);
        return invoice ? json(res, 200, { invoice }) : json(res, 404, { error: "invoice not found" });
      }
    }

    return json(res, 404, { error: "not found" });
  } catch (err) {
    return json(res, 400, { error: err instanceof Error ? err.message : String(err) });
  }
});

const port = Number(process.env.PORT ?? 8787);
const host = process.env.HOST ?? "127.0.0.1";
server.listen(port, host, () => console.log(`qris-gateway listening on ${host}:${port}`));

const pollMs = Number(process.env.POLL_INTERVAL_MS ?? 10_000);
// Retention is a persisted dashboard setting; env seeds the default.
setInterval(async () => {
  try {
    if (store.pendingInvoices().length > 0) await gateway.pollOnce();
    else gateway.sweepExpired();
    await gateway.dispatchWebhooks();
    store.prune(readSettings().logRetentionDays * 86400_000, Date.now());
  } catch (err) {
    console.error("poll loop error", err);
  }
}, pollMs).unref();
