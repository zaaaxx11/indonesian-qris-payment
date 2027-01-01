import { randomUUID } from "node:crypto";
import type { MerchantAccount, ProviderTransaction } from "../types.ts";
import { ProviderRateLimitError, SessionExpiredError, type ProviderAdapter } from "./types.ts";

// GoPay / GoBiz merchant adapter (read-only), written from the protocol
// facts recorded in AUDIT.md. Session blob is JSON:
// { accessToken, refreshToken, merchantId, deviceId?, expiresAt? }

const GOBIZ_BASE = "https://api.gobiz.co.id";
// Portal origin for headers. GoID auth calls go to api.gobiz.co.id:
// the portal host answered 404 for /goid/login/request in live testing
// on 2027-01-01, while api.gobiz.co.id issued the OTP.
const AUTH_BASE = "https://portal.gofoodmerchant.co.id";
const GOJEK_BASE = "https://api.gojekapi.com";
const CLIENT_ID = "go-biz-web-new";
const APP_VERSION = "platform-v3.125.0-e1923971";
const PAGE_SIZE = 100;
const MAX_PAGES = 5;

export function normalizeGoPayAmount(minorUnits: number): number {
  // Exact division: a non-whole-rupiah value stays fractional and simply
  // never matches a whole-rupiah invoice, which is the safe outcome.
  return minorUnits / 100;
}

export function normalizeGoPayStatus(raw: string): ProviderTransaction["status"] {
  switch (raw.toLowerCase()) {
    case "settlement":
    case "capture":
      return "completed";
    case "refund":
    case "partial_refund":
      return "refunded";
    case "pending":
      return "pending";
    case "deny":
    case "cancel":
    case "expire":
    case "failure":
      return "failed";
    default:
      return "unknown";
  }
}

export interface GoPaySession {
  accessToken: string;
  refreshToken: string;
  merchantId: string;
  deviceId?: string;
  expiresAt?: number;
}

export function parseGoPaySession(blob: string): GoPaySession {
  const parsed = JSON.parse(blob) as GoPaySession;
  if (!parsed.accessToken || !parsed.merchantId) {
    throw new Error("GoPay session JSON needs accessToken and merchantId");
  }
  return parsed;
}

const FALLBACK_DEVICE_ID = randomUUID();

function headers(session: GoPaySession | null, authorized: boolean): Record<string, string> {
  return {
    Accept: "application/json, text/plain, */*",
    "content-type": "application/json",
    "Authentication-Type": "go-id",
    "X-PhoneMake": "Web",
    "X-PhoneModel": "Node.js Client",
    "x-DeviceOS": "Web",
    "X-User-Locale": "id",
    "Gojek-Country-Code": "ID",
    "Gojek-Timezone": "Asia/Jakarta",
    "X-Platform": "Web",
    "X-User-Type": "merchant",
    "x-appId": "go-biz-web-dashboard",
    "X-AppVersion": APP_VERSION,
    "x-uniqueid": session?.deviceId ?? FALLBACK_DEVICE_ID,
    Origin: AUTH_BASE,
    Referer: `${AUTH_BASE}/`,
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Safari/537.36",
    Authorization: authorized && session ? `Bearer ${session.accessToken}` : "Bearer",
  };
}

interface TokenPayload {
  access_token?: string; refresh_token?: string; expires_in?: number;
}

export class GoPayAdapter implements ProviderAdapter {
  readonly name = "gopay" as const;
  private fetchFn: typeof fetch;
  private refreshed = new Map<string, string>();
  private deviceId = randomUUID();
  constructor(fetchFn: typeof fetch = fetch) { this.fetchFn = fetchFn; }

  consumeRefreshedSession(accountId: string): string | null {
    const value = this.refreshed.get(accountId) ?? null;
    this.refreshed.delete(accountId);
    return value;
  }

  // --- Login (operator's own account, OTP typed into their own panel) ---

  async requestOtp(phoneNumber: string): Promise<{ otpToken?: string }> {
    const subscriber = phoneNumber.replace(/[^0-9]/g, "").replace(/^62/, "").replace(/^0+/, "");
    const res = await this.fetchFn(`${GOBIZ_BASE}/goid/login/request`, {
      method: "POST", signal: AbortSignal.timeout(15_000),
      headers: headers({ accessToken: "", refreshToken: "", merchantId: "", deviceId: this.deviceId }, false),
      body: JSON.stringify({ client_id: CLIENT_ID, phone_number: subscriber, country_code: "62" }),
    });
    const body = await res.json() as { success?: boolean; data?: { otp_token?: string; token?: string }; errors?: { message?: string }[] };
    if (!res.ok || body.success === false) {
      throw new Error(`GoPay OTP request failed: ${body.errors?.[0]?.message ?? res.status}`);
    }
    return { otpToken: body.data?.otp_token ?? body.data?.token };
  }

  async verifyOtp(otp: string, otpToken: string): Promise<GoPaySession> {
    const tokens = await this.tokenRequest({ otp, otp_token: otpToken }, "otp");
    const partial: GoPaySession = { ...tokens, merchantId: "", deviceId: this.deviceId };
    const merchantId = await this.resolveMerchantId(partial);
    if (!merchantId) throw new Error("GoPay login ok but merchant id not found on account");
    return { ...partial, merchantId };
  }

  private async tokenRequest(data: Record<string, string>, grantType: string): Promise<Omit<GoPaySession, "merchantId">> {
    const res = await this.fetchFn(`${GOBIZ_BASE}/goid/token`, {
      method: "POST", signal: AbortSignal.timeout(15_000),
      headers: headers({ accessToken: "", refreshToken: "", merchantId: "", deviceId: this.deviceId }, false),
      body: JSON.stringify({ client_id: CLIENT_ID, data, grant_type: grantType }),
    });
    const body = await res.json() as TokenPayload & {
      errors?: { code?: string; message?: string }[]; message?: string; error?: string;
    };
    if (!res.ok || !body.access_token) {
      const detail = body.errors?.[0]?.message ?? body.message ?? body.error ?? "";
      throw new SessionExpiredError(
        `GoPay token request rejected (HTTP ${res.status}${detail ? `: ${detail}` : ""})`,
      );
    }
    return {
      accessToken: body.access_token,
      refreshToken: body.refresh_token ?? "",
      expiresAt: body.expires_in ? Date.now() + body.expires_in * 1000 : undefined,
    };
  }

  private async refresh(session: GoPaySession): Promise<GoPaySession> {
    if (!session.refreshToken) throw new SessionExpiredError("GoPay session has no refresh token");
    const tokens = await this.tokenRequest({ refresh_token: session.refreshToken }, "refresh_token");
    return {
      ...session,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken || session.refreshToken,
      expiresAt: tokens.expiresAt,
    };
  }

  // --- Read-only merchant data ---

  private async get<T>(url: string, session: GoPaySession): Promise<T> {
    const res = await this.fetchFn(url, { headers: headers(session, true), signal: AbortSignal.timeout(15_000) });
    if (res.status === 429) throw new ProviderRateLimitError();
    if (res.status === 401) throw new SessionExpiredError("GoPay access token rejected");
    if (!res.ok) throw new Error(`GoPay GET ${new URL(url).pathname} HTTP ${res.status}`);
    return (await res.json()) as T;
  }

  async resolveMerchantId(session: GoPaySession): Promise<string | undefined> {
    const body = await this.get<{ user?: { merchant_id?: string } }>(`${GOBIZ_BASE}/v1/users/me`, session);
    return body.user?.merchant_id;
  }

  async listMerchants(sessionBlob: string): Promise<{ id: string; name: string; qrString?: string }[]> {
    const session = parseGoPaySession(sessionBlob);
    const res = await this.fetchFn(`${GOBIZ_BASE}/v1/merchants/search`, {
      method: "POST", signal: AbortSignal.timeout(15_000),
      headers: headers(session, true),
      body: JSON.stringify({ from: 0, size: 50, _source: ["id", "merchant_name", "outlet_name", "pops"] }),
    });
    if (res.status === 401) throw new SessionExpiredError("GoPay access token rejected");
    if (!res.ok) throw new Error(`GoPay merchant search HTTP ${res.status}`);
    const body = await res.json() as {
      hits?: { id: string; merchant_name?: string; pops?: { gopay?: { aspi_qr_string?: string } }[] }[];
    };
    return (body.hits ?? []).map((hit) => ({
      id: hit.id,
      name: hit.merchant_name ?? "",
      qrString: hit.pops?.find((p) => p.gopay?.aspi_qr_string)?.gopay?.aspi_qr_string,
    }));
  }

  async checkSession(_account: MerchantAccount, sessionBlob: string): Promise<void> {
    const session = parseGoPaySession(sessionBlob);
    await this.resolveMerchantId(session);
  }

  async listRecentTransactions(
    account: MerchantAccount, sessionBlob: string, sinceMs: number,
  ): Promise<ProviderTransaction[]> {
    let session = parseGoPaySession(sessionBlob);
    try {
      return await this.fetchFeed(account, session, sinceMs);
    } catch (err) {
      if (!(err instanceof SessionExpiredError)) throw err;
      session = await this.refresh(session);
      this.refreshed.set(account.id, JSON.stringify(session));
      return this.fetchFeed(account, session, sinceMs);
    }
  }

  private async fetchFeed(
    account: MerchantAccount, session: GoPaySession, sinceMs: number,
  ): Promise<ProviderTransaction[]> {
    const out: ProviderTransaction[] = [];
    const seen = new Set<string>();
    for (let page = 0; page < MAX_PAGES; page++) {
      const params = new URLSearchParams({
        from: String(page * PAGE_SIZE),
        size: String(PAGE_SIZE),
        start_time: new Date(sinceMs).toISOString(),
        end_time: new Date().toISOString(),
        merchant_ids: session.merchantId,
        statuses: "settlement,capture",
        payment_types: "qris,gopay",
      });
      const body = await this.get<{
        total?: number;
        transactions?: {
          id: string; merchant_id: string; transaction_status: string;
          gross_amount: number; transaction_time: string;
        }[];
      }>(`${GOJEK_BASE}/merchant-analytics/v2/merchants/transactions?${params}`, session);
      const rows = body.transactions ?? [];
      for (const raw of rows) {
        if (raw.merchant_id !== session.merchantId || seen.has(raw.id)) continue;
        seen.add(raw.id);
        out.push({
          id: raw.id,
          accountId: account.id,
          provider: "gopay",
          amount: normalizeGoPayAmount(raw.gross_amount),
          status: normalizeGoPayStatus(raw.transaction_status),
          occurredAt: Date.parse(raw.transaction_time),
          raw,
        });
      }
      if (rows.length < PAGE_SIZE) break;
    }
    return out;
  }
}
