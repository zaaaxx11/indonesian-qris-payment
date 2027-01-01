import type { Store } from "./store.ts";
import type { MerchantAccount, ProviderName } from "./types.ts";

// Weighted round-robin over the operator's own merchant accounts.
// No daily caps by design: an account leaves rotation only when
// disabled/unhealthy or in cooldown after the provider pushes back.
// Invoices stay sticky to the account that issued their QR.
export class AccountPool {
  private cursor = 0;
  private store: Store;
  constructor(store: Store) { this.store = store; }

  eligible(now: number, provider?: ProviderName): MerchantAccount[] {
    return this.store.listAccounts(provider).filter((a) => {
      if (a.health === "disabled" || a.health === "unhealthy") return false;
      if (a.health === "cooldown" && a.cooldownUntil !== null && a.cooldownUntil > now) return false;
      return true;
    });
  }

  pick(now: number, provider?: ProviderName): MerchantAccount {
    const accounts = this.eligible(now, provider);
    if (accounts.length === 0) throw new Error("no eligible merchant account");
    const weighted: MerchantAccount[] = [];
    for (const a of accounts) for (let i = 0; i < Math.max(1, a.weight); i++) weighted.push(a);
    const chosen = weighted[this.cursor % weighted.length];
    this.cursor = (this.cursor + 1) % Number.MAX_SAFE_INTEGER;
    return chosen;
  }
}
