/** AES-256-GCM envelope encryption for secrets stored in the database (source credentials). */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { env } from "@/server/config/env";

const VERSION = "v1";

function key(): Buffer {
  return Buffer.from(env().APP_ENCRYPTION_KEY, "hex");
}

export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString("base64"), tag.toString("base64"), enc.toString("base64")].join(":");
}

export function decryptSecret(envelope: string): string {
  const [version, iv, tag, data] = envelope.split(":");
  if (version !== VERSION || !iv || !tag || !data) throw new Error("Unsupported secret envelope");
  const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64"));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64")), decipher.final()]).toString("utf8");
}

export function encryptJson(obj: Record<string, unknown>): string {
  return encryptSecret(JSON.stringify(obj));
}
export function decryptJson<T = Record<string, string>>(envelope: string | null | undefined): T | null {
  if (!envelope) return null;
  return JSON.parse(decryptSecret(envelope)) as T;
}

export function sha256(data: string | Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}
