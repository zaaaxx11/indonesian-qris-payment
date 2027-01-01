import type { MerchantAccount, ProviderName, ProviderTransaction } from "../types.ts";

// A provider adapter is READ-ONLY by contract: it may list stores/merchants
// and read the transaction feed of the operator's own merchant account.
// It must never call withdraw, refund, or account-setting endpoints.
export interface ProviderAdapter {
  readonly name: ProviderName;
  // Fetch recent transactions for one account. Session is the decrypted
  // merchant session blob (token/cookies) owned by the operator.
  listRecentTransactions(account: MerchantAccount, session: string, sinceMs: number): Promise<ProviderTransaction[]>;
  // Cheap session health probe. Throws SessionExpiredError when re-login is needed.
  checkSession(account: MerchantAccount, session: string): Promise<void>;
  // Adapters that rotate sessions (GoPay refresh tokens) hand the new
  // session blob back here so the gateway can persist it encrypted.
  consumeRefreshedSession?(accountId: string): string | null;
}

export class SessionExpiredError extends Error {}
export class ProviderRateLimitError extends Error {
  retryAfterMs: number;
  constructor(retryAfterMs = 60_000) {
    super("provider rate limited");
    this.retryAfterMs = retryAfterMs;
  }
}
