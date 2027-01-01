// EMVCo Merchant Presented Mode (QRIS profile) payload engine.
// TLV format: 2-char tag, 2-char decimal length, value. Tag 63 is
// CRC16-CCITT-FALSE over everything up to and including the literal "6304".

export interface Tlv { tag: string; value: string }

export function parseTlv(payload: string): Tlv[] {
  const out: Tlv[] = [];
  let i = 0;
  while (i < payload.length) {
    const tag = payload.slice(i, i + 2);
    const len = Number(payload.slice(i + 2, i + 4));
    if (!/^\d{2}$/.test(tag) || !Number.isInteger(len)) throw new Error(`invalid TLV at ${i}`);
    const value = payload.slice(i + 4, i + 4 + len);
    if (value.length !== len) throw new Error(`truncated TLV tag ${tag}`);
    out.push({ tag, value });
    i += 4 + len;
  }
  if (i !== payload.length) throw new Error("trailing bytes in payload");
  return out;
}

export function crc16(data: string): string {
  let crc = 0xffff;
  for (let i = 0; i < data.length; i++) {
    crc ^= data.charCodeAt(i) << 8;
    for (let b = 0; b < 8; b++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

export function verifyCrc(payload: string): boolean {
  return payload.length > 4 && crc16(payload.slice(0, -4)) === payload.slice(-4).toUpperCase();
}

export interface QrisInfo {
  dynamic: boolean;
  merchantName: string | null;
  city: string | null;
  nmid: string | null;
  acquirer: string | null;
  mcc: string | null;
  currency: string | null;
  amount: number | null;
  terminalId: string | null;
}

export function inspectQris(payload: string): QrisInfo {
  if (!verifyCrc(payload)) throw new Error("CRC mismatch");
  const tags = parseTlv(payload);
  const get = (t: string) => tags.find((x) => x.tag === t)?.value ?? null;
  let nmid: string | null = null;
  let acquirer: string | null = null;
  for (const t of tags) {
    if (t.tag >= "26" && t.tag <= "51") {
      try {
        const sub = parseTlv(t.value);
        const guid = sub.find((s) => s.tag === "00")?.value ?? null;
        if (guid === "ID.CO.QRIS.WWW") nmid = sub.find((s) => s.tag === "02")?.value ?? nmid;
        else if (guid) acquirer = guid;
      } catch { /* non-TLV merchant template, ignore */ }
    }
  }
  let terminalId: string | null = null;
  const additional = get("62");
  if (additional) {
    try { terminalId = parseTlv(additional).find((s) => s.tag === "07")?.value ?? null; } catch { /* ignore */ }
  }
  const amountRaw = get("54");
  return {
    dynamic: get("01") === "12",
    merchantName: get("59"),
    city: get("60"),
    nmid,
    acquirer,
    mcc: get("52"),
    currency: get("53"),
    amount: amountRaw === null ? null : Number(amountRaw),
    terminalId,
  };
}

// Convert a static QRIS payload into a dynamic one with a locked amount.
// Tag 01: 11 -> 12, insert tag 54 in ascending order, recompute CRC.
export function toDynamic(staticPayload: string, amount: number): string {
  if (!Number.isInteger(amount) || amount <= 0) throw new Error("amount must be a positive integer rupiah");
  if (!verifyCrc(staticPayload)) throw new Error("static payload CRC mismatch");
  const tags = parseTlv(staticPayload).filter((t) => t.tag !== "63" && t.tag !== "54");
  for (const t of tags) if (t.tag === "01") t.value = "12";
  const amountStr = String(amount);
  const idx = tags.findIndex((t) => t.tag > "54");
  const entry: Tlv = { tag: "54", value: amountStr };
  if (idx === -1) tags.push(entry); else tags.splice(idx, 0, entry);
  const body = tags.map((t) => `${t.tag}${String(t.value.length).padStart(2, "0")}${t.value}`).join("") + "6304";
  return body + crc16(body);
}
