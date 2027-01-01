<div align="center">

<img src="assets/hero-rigid.webp" alt="Indonesian QRIS Payment" width="100%">

# Indonesian QRIS Payment

### Shopee and Gojek, one self-hosted gateway

Turn your own static ShopeePay or GoPay merchant QRIS into per-invoice
dynamic QRIS, detect payment from your own merchant session, and receive
signed webhooks. No payment-gateway approval queue. No per-transaction
platform fee. Your money settles to your own merchant account, as always.

[![CI](https://github.com/zaaaxx11/indonesian-qris-payment/actions/workflows/ci.yml/badge.svg)](https://github.com/zaaaxx11/indonesian-qris-payment/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D22.12-339933.svg)](https://nodejs.org)
[![Dependencies](https://img.shields.io/badge/runtime%20deps-0-brightgreen.svg)](package.json)
[![TypeScript](https://img.shields.io/badge/TypeScript-erasable-3178c6.svg)](tsconfig.json)

</div>

---

## Why this exists

Indonesian merchants can get a QRIS in a day. What they cannot get quickly
is an API: official gateway onboarding means commercial agreements, and
approval can take months. Meanwhile the merchant dashboard already knows
when money arrives.

This project bridges that gap for your **own** merchant accounts:

1. Your static QRIS becomes a dynamic QRIS per invoice, amount locked,
   with a small unique code added so payments match themselves.
2. The gateway polls your merchant transaction feed, read-only, only
   while invoices are pending. Zero requests when idle.
3. An exact-amount match marks the invoice paid exactly once and fires a
   signed webhook to your application.

Both providers are verified live end to end with real payments on the
maintainer's own merchant accounts: dynamic QR issued, paid from another
wallet, detected from the feed, invoice marked paid.

## Features

| Area | What you get |
| --- | --- |
| Providers | ShopeePay Merchant and GoPay / GoBiz, one invoice API |
| Dynamic QRIS | EMVCo engine: TLV parser, CRC16, static-to-dynamic conversion |
| Matching | Unique code `+100` to `+200` (configurable), collision-checked per account |
| Accounts | One account is enough. More accounts optionally enable weighted round robin with cooldown and circuit breakers, no daily caps |
| Invoices | Idempotency keys, expiry, cancel, manual approval, simulation mode |
| Webhooks | HMAC-SHA256 signed, stable delivery IDs, persisted retry queue |
| Sessions | AES-256-GCM encrypted at rest, GoPay refresh-token rotation handled |
| Runtime | Node 22.12+, TypeScript, SQLite, **zero runtime dependencies** |
| Safety | Read-only adapters. No withdraw, refund, or settings calls, ever |
| Dashboard | Built-in payment-only admin at `/admin`, four themes, no build step |

## How it works

```text
Your app ──POST /v1/invoices──▶ Gateway ──dynamic QRIS──▶ Buyer scans & pays
                                   │                            │
                                   │ polls merchant feed        ▼
                                   │ (only while pending)   ShopeePay / GoPay
                                   ▼                            │
                            exact match? ◀── transaction ───────┘
                                   │
                                   └──webhook payment.paid──▶ Your app
```

Round robin is a feature, not a requirement. Register a single ShopeePay
account, a single GoPay account, or several of each. Invoices can also be
pinned to a provider per request.

## Quick start

Requires Node.js 22.12 or newer. Nothing to install.

```bash
git clone https://github.com/zaaaxx11/indonesian-qris-payment.git
cd indonesian-qris-payment

API_KEY=change-me ADMIN_KEY=change-me-too \
ENCRYPTION_KEY=$(openssl rand -hex 32) \
WEBHOOK_SECRET=whsec_change_me \
npm start
```

Or with Docker:

```bash
docker build -t indonesian-qris-payment .
docker run -p 8787:8787 -v qris-data:/data \
  -e API_KEY=... -e ADMIN_KEY=... \
  -e ENCRYPTION_KEY=$(openssl rand -hex 32) \
  -e WEBHOOK_SECRET=whsec_... indonesian-qris-payment
```

### Verify your merchant account first

Before wiring anything, prove your own account reads correctly. Tokens
and OTPs stay on your machine.

```bash
# ShopeePay: session token from the partner portal, environment only
SHOPEE_TOKEN='B:...' node scripts/check-shopee.ts

# GoPay: OTP login typed locally
node scripts/check-gopay.ts 08xxxxxxxxxx

# Full paid demo: creates a small invoice and waits for your payment
node scripts/demo-gopay.ts 08xxxxxxxxxx 1000
```

## API

### Register a merchant account (admin key)

```bash
curl -X POST localhost:8787/v1/accounts \
  -H "authorization: Bearer $ADMIN_KEY" -H 'content-type: application/json' \
  -d '{
    "provider": "shopeepay",
    "label": "My Store",
    "static_qris": "00020101021126...",
    "session": "B:..."
  }'
```

For GoPay, `session` is the JSON session produced by OTP login
(access token, refresh token, merchant ID). It is stored encrypted and
refreshed automatically; OTP is needed again only if the refresh token
is revoked or expires.

### Create an invoice (API key, idempotency required)

```bash
curl -X POST localhost:8787/v1/invoices \
  -H "authorization: Bearer $API_KEY" \
  -H 'idempotency-key: order-123' \
  -H 'content-type: application/json' \
  -d '{
    "amount": 39000,
    "reference": "order-123",
    "callback_url": "https://your.app/webhook"
  }'
```

Response carries the locked total and the dynamic QR payload to render:

```json
{
  "invoice": {
    "id": "inv_...",
    "reference": "order-123",
    "provider": "shopeepay",
    "baseAmount": 39000,
    "uniqueCode": 158,
    "totalAmount": 39158,
    "status": "pending",
    "qrPayload": "00020101021226...540539158...6304....",
    "expiresAt": 1798780000000
  }
}
```

Show the buyer the breakdown transparently: base price, unique
verification code, total. The unique code is not a fee; it is how the
payment identifies itself.

### Webhooks

Full website integration guide with webhook receivers in Node.js, PHP,
and Python: [docs/INTEGRATION.md](docs/INTEGRATION.md) (Bahasa Indonesia).

Events: `payment.paid`, `invoice.expired`, `invoice.cancelled`.
Deliveries are persisted and retried with backoff. Verify before trusting:

```text
x-qris-event: payment.paid
x-qris-delivery: dlv_...          (dedupe on this)
x-qris-timestamp: 1798779000
x-qris-signature: sha256=HMAC(secret, "<timestamp>.<rawBody>")
```

```ts
import { verifyWebhook } from "./src/crypto.ts";

const ok = verifyWebhook(
  process.env.WEBHOOK_SECRET,
  rawBody,
  Number(req.headers["x-qris-timestamp"]),
  req.headers["x-qris-signature"],
);
```

### Other endpoints

| Endpoint | Key | Purpose |
| --- | --- | --- |
| `GET /healthz` | none | Liveness |
| `GET /v1/accounts` | admin | List accounts and health |
| `GET /v1/invoices/:id` | API | Invoice status |
| `POST /v1/invoices/:id/cancel` | API | Cancel a pending invoice |
| `POST /v1/invoices/:id/simulate-paid` | admin | Sandbox: mark paid, only with `ENABLE_SIMULATE_PAID=true` |

## Dashboard

Open `/admin` on the gateway itself and sign in with `ADMIN_KEY`.
It is payment-only and deliberately simple: merchant accounts and
session health, recent invoices, manual approval, poll-now, connect
ShopeePay by pasting the merchant token, connect GoPay with an OTP
(the static QRIS is pulled from GoBiz automatically), and a test
invoice form. Sessions are stored encrypted and never shown again.
Revenue summary switches between today, 7 days, and 30 days, with
ShopeePay and GoPay filter buttons, average ticket, and a revenue
chart from real paid invoices. Cooldown rules (base and maximum
minutes, default 5 and 60) and log retention are editable in the
dashboard and persisted in the gateway database; logs can also be
pruned manually. Operational events (invoice
created, payment matched, manual approval, session expired, rate
limited) are stored in an event log and autopruned after
`LOG_RETENTION_DAYS` (default 30); invoices are never pruned.
Provider limits are recognized from signals, not guessed: HTTP 429
puts the account into cooldown, an expired session marks it
unhealthy. There are deliberately no daily caps: accounts run until
the provider pushes back, then cooldown takes them out of rotation
until it expires.

Four themes ship for everyone, switchable in the top bar and
remembered per browser: **Studio** (light, shadcn-style), **Kaku
QRIS** (boxed, sharp corners, hard shadows, orange and green blocks,
Day by default, the default theme),
**Dark Ops** (monospace monitoring), and **Minimal** (top bar, no
sidebar). Set the default for your deployment with `DASHBOARD_THEME`.
The dashboard is server-rendered by the gateway process itself:
no frontend build, no extra dependencies, no external assets.

## Configuration

| Variable | Required | Default | Meaning |
| --- | --- | --- | --- |
| `API_KEY` | yes | | Invoice API key for your application |
| `ADMIN_KEY` | yes | | Account management key, must differ from `API_KEY` |
| `ENCRYPTION_KEY` | yes | | 64 hex chars, AES-256-GCM session encryption |
| `WEBHOOK_SECRET` | yes | | HMAC secret for outbound webhooks |
| `HOST` | | `127.0.0.1` | Bind address, reverse proxy in front for public access |
| `ENABLE_SIMULATE_PAID` | | off | Sandbox simulate-paid endpoint switch |
| `INVOICE_EXPIRY_MINUTES` | | `15` | Default payment timeout in minutes, per-invoice `expires_in` overrides |
| `DATABASE_PATH` | | `./qris-gateway.db` | SQLite file |
| `PORT` | | `8787` | Listen port |
| `POLL_INTERVAL_MS` | | `10000` | Feed polling interval while invoices pending |
| `DASHBOARD_THEME` | | `kaku` | Default dashboard theme: `studio`, `kaku`, `ops`, or `minimal` |
| `LOG_RETENTION_DAYS` | | `30` | Event log autoprune window in days |

## Design decisions worth knowing

- **Exact money, per provider.** ShopeePay amounts arrive as grouped
  whole-rupiah strings (`"39.158"`). GoPay feed amounts are minor units
  (`3915800`). Conversion is explicit and exact; a fractional result
  simply never matches an invoice. The matcher never accepts both scales,
  because that would let a Rp391.580 payment settle a Rp39.158 invoice.
- **Anti-replay by construction.** A provider transaction ID is claimed
  atomically before an invoice can transition, and invoice transitions
  are compare-and-swap from `pending`. Duplicate polls and duplicate
  webhooks cannot double-activate anything.
- **Polite polling.** Accounts with no pending invoices cost the provider
  zero requests. Rate limits cool an account down and out of rotation;
  expired sessions mark it unhealthy until re-login. Pending invoices on
  a sick account remain manually approvable after you check the mutation.
- **Self-hosted custody.** Sessions live encrypted on your host. There is
  no central service holding other people's tokens, by design.
- **Protocol facts, own code.** [AUDIT.md](AUDIT.md) records the reference
  audit: licenses checked, token destinations verified, endpoint shapes
  documented. [PLAN.md](PLAN.md) holds the roadmap.

## Project layout

```text
src/
  emv.ts            EMVCo / QRIS payload engine
  gateway.ts        invoice service, matcher, webhook queue
  pool.ts           weighted round robin with cooldown
  store.ts          SQLite persistence
  crypto.ts         AES-256-GCM sessions, HMAC webhooks
  server.ts         HTTP API, admin routes, polling loop
  dashboard.ts      payment-only admin dashboard, four themes
  providers/
    shopeepay.ts    partner-web store list and transaction feed
    gopay.ts        GoID OTP login, refresh, merchant analytics feed
scripts/            live account checks and paid demos
test/               node:test suites, synthetic fixtures only
```

## Testing

```bash
npm test
```

Twenty tests cover EMV conversion, unique-code allocation without
collisions, round robin and health, exact matching with anti-replay,
signed webhooks, expiry, and both provider adapters against mock feeds
including GoPay token refresh.

## Security notes

- Run **one instance** per database. Allocation and matching are
  atomic inside SQLite transactions, but two processes polling the
  same provider account still double the provider load.
- Callback URLs must be public HTTPS. Private, loopback, CGNAT and
  IPv6-mapped hosts are rejected and redirects are not followed.
  DNS rebinding is a deployment concern: firewall outbound traffic
  from the gateway to internal services.
- A payment refunded at the provider after matching does not
  un-pay the invoice. The feed model cannot see chargebacks, so
  reconcile refunds manually for high-value plans.
- The admin key can approve payments manually. Treat it like a
  bank credential, keep the dashboard behind your reverse proxy,
  and leave `ENABLE_SIMULATE_PAID` off in production.

## Roadmap

- Reconciliation queue for unmatched payments in the dashboard
- SDKs for TypeScript, PHP/Laravel, and Python
- Optional PostgreSQL store for multi-instance deployments

## Disclaimer

Unofficial project. Not affiliated with Shopee, Sea Group, GoTo, GoPay,
GoBiz, or Bank Indonesia. Provider adapters read your own merchant
account through undocumented endpoints that can change without notice
and may conflict with provider terms. Use your own accounts, at your own
risk, and move to official APIs when your onboarding completes. This
software never withdraws, refunds, or moves money.

## Contributing

- **Bug report:** [open an issue](https://github.com/zaaaxx11/indonesian-qris-payment/issues/new?template=bug_report.md) with steps to reproduce. Never paste merchant tokens, OTPs, or API keys.
- **Contribute:** read [CONTRIBUTING.md](CONTRIBUTING.md), then send a pull request. Provider feed changes and adapter fixes are especially welcome.
- **Security:** see [SECURITY.md](SECURITY.md) for private reporting.

## License

[MIT](LICENSE) © 2027 Mafaza Bagas Pratista

---

<div align="center">

Built in Indonesia, for Indonesian merchants who cannot wait two months
for a payment API.

If this gateway saved you the wait, consider supporting the maintainer:

### [☕ saweria.co/zaaaxx](https://saweria.co/zaaaxx)

</div>
