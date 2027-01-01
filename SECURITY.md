# Security Policy

This gateway holds merchant session tokens that can read your transaction
feed. Treat the host and database like a wallet.

## Operator rules

- Run it yourself, on infrastructure you control. Never send your merchant
  token, OTP, or refresh token to a hosted instance run by someone else,
  including the authors of this project.
- Set a strong `ENCRYPTION_KEY` (64 hex chars), distinct `API_KEY` and
  `ADMIN_KEY`, and a `WEBHOOK_SECRET`. Rotate them if a host is compromised.
- Put the admin API behind your own network controls or reverse-proxy auth.
  The invoice API key is for your application only.
- Back up the SQLite database encrypted; it contains session blobs
  encrypted with `ENCRYPTION_KEY`, useless without that key.
- Provider adapters are read-only by design: they list stores/merchants
  and read transaction feeds. They never withdraw, refund, or change
  account settings. Withdrawals stay manual in the official apps.

## Reporting

Open a GitHub issue for non-sensitive bugs. For anything that could leak
sessions or mark unpaid invoices as paid, contact the maintainer privately
through GitHub before publishing details.
