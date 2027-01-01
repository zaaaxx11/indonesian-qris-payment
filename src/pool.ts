import type { Store } from "./store.ts";
import type { MerchantAccount, ProviderName } from "./types.ts";

// Weighted round-robin over the operator's own merchant accounts.
// An account leaves rotation when disabled/unhealthy, in cooldown, or at
// its daily cap. Invoices stay sticky to the account that issued their QR.
export class AccountPool {
  private cursor = 0;
  private store: Store;
  constructor(store: Store) { this.store = store; }

  eligible(now: number, provider?: ProviderName): MerchantAccount[] {
    return this.store.listAccounts(provider).filter((a) => {
      if (a.health === "disabled" || a.health === "unhealthy") return false;
      if (a.health === "cooldown" && a.cooldownUntil !== null && a.cooldownUntil > now) return false;
      if (a.dailyTxCap !== null || a.dailyAmountCap !== null) {
        const usage = this.store.todayUsage(a.id, now);
        if (a.dailyTxCap !== null && usage.txCount >= a.dailyTxCap) return false;
        if (a.dailyAmountCap !== null && usage.amount >= a.dailyAmountCap) return false;
      }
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
