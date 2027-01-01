import type { MerchantAccount, ProviderTransaction } from "../types.ts";
import { ProviderRateLimitError, SessionExpiredError, type ProviderAdapter } from "./types.ts";

// ShopeePay partner portal adapter (read-only), written from the protocol
// facts recorded in AUDIT.md. Session blob is either a raw merchant token
// (starts with "B:") or JSON: { token, merchantId?, storeId? }.

const PAY_BASE = "https://shopeepay.shopee.co.id";
const TX_PATH = "/merchant/v1/partner-web/get-transaction-list";
const STORE_PATH = "/merchant/v1/partner-web/get-store-list";
const INVALID_TOKEN_CODES = new Set(["200020", "2010000"]);
const COMPLETED_STATUS = 3;
const PAGE_SIZE = 10;
const MAX_PAGES = 5;

export function normalizeShopeeAmount(raw: string | number): number {
  if (typeof raw === "number") return Math.round(raw);
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed) && !/^\d{1,3}(\.\d{3})+$/.test(trimmed)) {
    throw new Error(`unparseable ShopeePay amount: ${raw}`);
  }
  return Number(trimmed.replace(/\./g, ""));
}

interface ShopeeSession { token: string; merchantId?: string; storeId?: string }

export function parseShopeeSession(blob: string): ShopeeSession {
  const trimmed = blob.trim();
  if (trimmed.startsWith("{")) {
    const parsed = JSON.parse(trimmed) as ShopeeSession;
    if (!parsed.token) throw new Error("Shopee session JSON missing token");
    return parsed;
  }
  return { token: trimmed };
}

interface Envelope<T> { code?: number; msg?: string; data?: T }
interface RawTx {
  transactionId?: string; createTime?: number; storeId?: number;
  merchantId?: number; amount?: string; status?: number;
}

export class ShopeePayAdapter implements ProviderAdapter {
  readonly name = "shopeepay" as const;
  private fetchFn: typeof fetch;
  constructor(fetchFn: typeof fetch = fetch) { this.fetchFn = fetchFn; }

  private async post<T>(path: string, session: ShopeeSession, data: Record<string, unknown>): Promise<T> {
    const res = await this.fetchFn(PAY_BASE + path, {
      method: "POST",
      signal: AbortSignal.timeout(15_000),
      headers: {
        "content-type": "application/json",
        Origin: "https://partner.shopee.co.id",
        Referer: "https://partner.shopee.co.id/",
        "X-Timestamp-Ms": String(Date.now()),
        "X-Token": "",
      },
      body: JSON.stringify({
        data: {
          metadata: { token: session.token, language: "id", timezone: "Asia/Jakarta" },
          ...data,
        },
      }),
    });
    if (res.status === 429) throw new ProviderRateLimitError();
    if (!res.ok) throw new Error(`ShopeePay ${path} HTTP ${res.status}`);
    const envelope = (await res.json()) as Envelope<T>;
    if (envelope.code !== 0 || envelope.data === undefined) {
      const code = String(envelope.code ?? "");
      if (INVALID_TOKEN_CODES.has(code) || /token|auth|login|session/i.test(envelope.msg ?? "")) {
        throw new SessionExpiredError(`ShopeePay session rejected (${code || envelope.msg || "unknown"})`);
      }
      throw new Error(`ShopeePay ${path} error ${code}: ${envelope.msg ?? ""}`.trim());
    }
    return envelope.data;
  }

  async checkSession(_account: MerchantAccount, sessionBlob: string): Promise<void> {
    const session = parseShopeeSession(sessionBlob);
    await this.post(STORE_PATH, session, { storeName: "", lastStoreId: 0, pageSize: 1, serviceList: [1, 10] });
  }

  async listStores(sessionBlob: string): Promise<{ id: string; name: string }[]> {
    const session = parseShopeeSession(sessionBlob);
    const data = await this.post<{ list?: { storeId?: number; storeName?: string }[] }>(
      STORE_PATH, session, { storeName: "", lastStoreId: 0, pageSize: 30, serviceList: [1, 10] },
    );
    return (data.list ?? [])
      .filter((s) => s.storeId !== undefined)
      .map((s) => ({ id: String(s.storeId), name: s.storeName ?? "" }));
  }

  async listRecentTransactions(
    account: MerchantAccount, sessionBlob: string, sinceMs: number,
  ): Promise<ProviderTransaction[]> {
    const session = parseShopeeSession(sessionBlob);
    const out: ProviderTransaction[] = [];
    const seen = new Set<string>();
    let cursor = "";
    for (let page = 0; page < MAX_PAGES; page++) {
      const data = await this.post<{ list?: RawTx[]; next_position?: string }>(TX_PATH, session, {
        pageSize: PAGE_SIZE,
        filter: {
          startTime: Math.floor(sinceMs / 1000),
          endTime: Math.floor(Date.now() / 1000),
          serviceList: [1, 3],
        },
        sorter: { field: "createTime", order: "descend" },
        next_position: cursor,
      });
      for (const raw of data.list ?? []) {
        const tx = this.normalize(account, session, raw);
        if (tx && !seen.has(tx.id)) { seen.add(tx.id); out.push(tx); }
      }
      const next = data.next_position ?? "";
      if (!next || next === cursor) break;
      cursor = next;
    }
    return out;
  }

  private normalize(
    account: MerchantAccount, session: ShopeeSession, raw: RawTx,
  ): ProviderTransaction | null {
    if (!raw.transactionId || typeof raw.createTime !== "number" || typeof raw.amount !== "string") return null;
    if (session.merchantId && String(raw.merchantId) !== session.merchantId) return null;
    if (session.storeId && String(raw.storeId) !== session.storeId) return null;
    let amount: number;
    try { amount = normalizeShopeeAmount(raw.amount); } catch { return null; }
    return {
      id: raw.transactionId,
      accountId: account.id,
      provider: "shopeepay",
      amount,
      status: raw.status === COMPLETED_STATUS ? "completed" : "unknown",
      occurredAt: raw.createTime * 1000,
      raw,
    };
  }
}
