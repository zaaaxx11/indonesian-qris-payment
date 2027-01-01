export type ProviderName = "shopeepay" | "gopay";
export type InvoiceStatus = "pending" | "paid" | "expired" | "cancelled";
export type AccountHealth = "healthy" | "cooldown" | "unhealthy" | "disabled";

export interface MerchantAccount {
  id: string;
  provider: ProviderName;
  label: string;
  merchantName: string;
  nmid: string | null;
  staticQris: string;
  weight: number;
  dailyTxCap: number | null;
  dailyAmountCap: number | null;
  health: AccountHealth;
  cooldownUntil: number | null;
  createdAt: number;
}

export interface Invoice {
  id: string;
  reference: string;
  accountId: string;
  provider: ProviderName;
  baseAmount: number;
  uniqueCode: number;
  totalAmount: number;
  status: InvoiceStatus;
  qrPayload: string;
  callbackUrl: string | null;
  idempotencyKey: string;
  matchedTxId: string | null;
  createdAt: number;
  expiresAt: number;
  paidAt: number | null;
}

export interface ProviderTransaction {
  id: string;
  accountId: string;
  provider: ProviderName;
  amount: number; // whole rupiah, always
  status: "completed" | "pending" | "failed" | "refunded" | "unknown";
  occurredAt: number; // epoch ms
  raw?: unknown;
}

export interface CreateInvoiceInput {
  amount: number;
  reference: string;
  idempotencyKey: string;
  expiresInSeconds?: number;
  callbackUrl?: string;
  provider?: ProviderName;
}
