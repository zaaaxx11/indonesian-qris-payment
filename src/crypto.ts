import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

// AES-256-GCM encryption for merchant session tokens at rest.
export class SecretBox {
  private key: Buffer;
  constructor(keyHex: string) {
    const key = Buffer.from(keyHex, "hex");
    if (key.length !== 32) throw new Error("encryption key must be 32 bytes hex (64 chars)");
    this.key = key;
  }
  // AAD binds ciphertext to its account: a session blob copied to
  // another account row will not decrypt there. v1 blobs (no AAD)
  // still decrypt for migration.
  encrypt(plain: string, aad?: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.key, iv);
    if (aad) cipher.setAAD(Buffer.from(aad));
    const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
    const body = [iv, cipher.getAuthTag(), enc].map((b) => b.toString("base64url")).join(".");
    return aad ? `v2.${body}` : body;
  }
  decrypt(blob: string, aad?: string): string {
    const v2 = blob.startsWith("v2.");
    const [iv, tag, enc] = (v2 ? blob.slice(3) : blob).split(".").map((s) => Buffer.from(s, "base64url"));
    const decipher = createDecipheriv("aes-256-gcm", this.key, iv);
    if (v2 && aad) decipher.setAAD(Buffer.from(aad));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(enc), decipher.final()]).toString("utf8");
  }
}

export function signWebhook(secret: string, rawBody: string, timestamp: number): string {
  return "sha256=" + createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
}

export function verifyWebhook(secret: string, rawBody: string, timestamp: number, signature: string): boolean {
  const expected = signWebhook(secret, rawBody, timestamp);
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function newId(prefix: string): string {
  return `${prefix}_${randomBytes(12).toString("base64url")}`;
}
