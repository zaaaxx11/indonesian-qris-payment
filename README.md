# Indonesian QRIS Payment (Shopee and Gojek)

Self-hosted dynamic QRIS gateway for Indonesian merchants. Turn your own
static ShopeePay or GoPay merchant QRIS into per-invoice dynamic QRIS with
a unique code, detect payment from your own merchant session (read-only),
and receive signed webhooks. One merchant account of one provider is enough to run it. Registering
more accounts optionally enables weighted round-robin load balancing
with daily caps, cooldown, and circuit breakers.

> Unofficial project. Not affiliated with Shopee, Sea Group, GoTo, GoPay,
> or GoBiz. Provider adapters read your own merchant account through
> undocumented endpoints that can change without notice and may conflict
> with provider terms. Use your own accounts, at your own risk. This
> software never withdraws, refunds, or moves money.

## Status

Framework and backend core are working: EMVCo engine, invoice state
machine, unique-code allocation, account pool, matcher, webhook queue
with HMAC signing and retries, SQLite persistence, HTTP API, simulation.
Both adapters are verified live end to end with real payments on the
maintainer's own merchant accounts (2027-01-01): dynamic QR issued,
payment detected from the merchant feed, invoice marked paid. Protocol
facts and reference audit live in AUDIT.md; roadmap in PLAN.md.

## Run

Requires Node.js 22.12 or newer. No runtime dependencies.

```bash
API_KEY=change-me ADMIN_KEY=change-me-too \
ENCRYPTION_KEY=$(openssl rand -hex 32) \
WEBHOOK_SECRET=whsec_change-me \
npm start
```

## API sketch

```bash
# register a merchant account (admin)
curl -X POST localhost:8787/v1/accounts \
  -H "authorization: Bearer $ADMIN_KEY" -H 'content-type: application/json' \
  -d '{"provider":"shopeepay","label":"My Store","static_qris":"000201...","session":"B:..."}'

# create an invoice (idempotency key required)
curl -X POST localhost:8787/v1/invoices \
  -H "authorization: Bearer $API_KEY" -H 'idempotency-key: order-123' \
  -H 'content-type: application/json' \
  -d '{"amount":39000,"reference":"order-123","callback_url":"https://your.app/webhook"}'
```

Webhook events `payment.paid`, `invoice.expired`, and `invoice.cancelled`
are signed with HMAC-SHA256 over `timestamp.rawBody` in the
`x-qris-signature` header, with `x-qris-timestamp` and a stable
`x-qris-delivery` id for deduplication.

## Try it on your own merchant account

```bash
# ShopeePay: token from the partner portal, environment only
SHOPEE_TOKEN='B:...' node scripts/check-shopee.ts

# GoPay: OTP login typed locally
node scripts/check-gopay.ts 08xxxxxxxxxx

# Full paid demo (creates a small invoice and waits for payment)
node scripts/demo-gopay.ts 08xxxxxxxxxx 1000
```

## Docker

```bash
docker build -t qris-gateway .
docker run -p 8787:8787 -v qris-data:/data \
  -e API_KEY=... -e ADMIN_KEY=... \
  -e ENCRYPTION_KEY=$(openssl rand -hex 32) \
  -e WEBHOOK_SECRET=whsec_... qris-gateway
```

## Test

```bash
npm test
```
