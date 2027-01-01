import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { Gateway } from "./gateway.ts";
import { Store } from "./store.ts";
import { SecretBox } from "./crypto.ts";
import { ShopeePayAdapter } from "./providers/shopeepay.ts";
import { GoPayAdapter } from "./providers/gopay.ts";

// Environment:
//   PORT                listen port (default 8787)
//   DATABASE_PATH       SQLite file (default ./qris-gateway.db)
//   API_KEY             key for invoice API callers (required)
//   ADMIN_KEY           key for account management (required, different from API_KEY)
//   ENCRYPTION_KEY      64-char hex AES-256 key for merchant sessions
//   WEBHOOK_SECRET      HMAC secret for outbound webhooks
//   POLL_INTERVAL_MS    provider polling interval while invoices pending (default 10000)

const apiKey = process.env.API_KEY ?? "";
const adminKey = process.env.ADMIN_KEY ?? "";
if (!apiKey || !adminKey || apiKey === adminKey) {
  console.error("API_KEY and ADMIN_KEY are required and must differ");
  process.exit(1);
}

const store = new Store(process.env.DATABASE_PATH ?? "./qris-gateway.db");
const secretBox = process.env.ENCRYPTION_KEY ? new SecretBox(process.env.ENCRYPTION_KEY) : null;
const gateway = new Gateway(store, secretBox, { webhookSecret: process.env.WEBHOOK_SECRET ?? "" });
gateway.registerAdapter(new ShopeePayAdapter());
gateway.registerAdapter(new GoPayAdapter());

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json" });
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

function authorized(req: IncomingMessage, key: string): boolean {
  return req.headers.authorization === `Bearer ${key}`;
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  const path = url.pathname;
  try {
    if (path === "/healthz") return json(res, 200, { ok: true });

    if (path === "/v1/accounts" && req.method === "POST") {
      if (!authorized(req, adminKey)) return json(res, 401, { error: "unauthorized" });
      const b = await readBody(req);
      const account = gateway.addAccount({
        provider: b.provider as "shopeepay" | "gopay",
        label: String(b.label ?? ""), staticQris: String(b.static_qris ?? ""),
        session: b.session ? String(b.session) : undefined,
        weight: b.weight ? Number(b.weight) : undefined,
        dailyTxCap: b.daily_tx_cap ? Number(b.daily_tx_cap) : undefined,
        dailyAmountCap: b.daily_amount_cap ? Number(b.daily_amount_cap) : undefined,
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
      const invoice = gateway.createInvoice({
        amount: Number(b.amount), reference: String(b.reference ?? ""),
        idempotencyKey, expiresInSeconds: b.expires_in ? Number(b.expires_in) : undefined,
        callbackUrl: b.callback_url ? String(b.callback_url) : undefined,
        provider: b.provider as "shopeepay" | "gopay" | undefined,
      });
      return json(res, 201, { invoice });
    }

    const invoiceMatch = path.match(/^\/v1\/invoices\/([^/]+)(\/cancel|\/simulate-paid)?$/);
    if (invoiceMatch) {
      const [, id, action] = invoiceMatch;
      if (action === "/simulate-paid") {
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
server.listen(port, () => console.log(`qris-gateway listening on :${port}`));

const pollMs = Number(process.env.POLL_INTERVAL_MS ?? 10_000);
setInterval(async () => {
  try {
    if (store.pendingInvoices().length > 0) await gateway.pollOnce();
    else gateway.sweepExpired();
    await gateway.dispatchWebhooks();
  } catch (err) {
    console.error("poll loop error", err);
  }
}, pollMs).unref();
