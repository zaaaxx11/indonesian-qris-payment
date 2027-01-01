# Contributing

Thanks for helping. Ground rules:

- Node.js 22.12+, TypeScript with erasable syntax only, zero runtime
  dependencies. `npm test` must stay green.
- Provider adapters are read-only. Pull requests that add withdraw, refund,
  balance mutation, or account-setting calls will be rejected.
- Only your own merchant accounts. No features for fake accounts, evading
  provider limits, or hiding automation from providers.
- Protocol changes need evidence: a redacted capture shape, status codes,
  and a mock test. Never commit real tokens, OTPs, phone numbers, or
  merchant payloads; fixtures must be synthetic.
- Keep money handling exact. ShopeePay amounts are grouped whole rupiah;
  GoPay feed amounts are minor units. Never accept both scales in matching.
