import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * Cifrado de credenciales de integraciones por ONG (AES-256-GCM).
 * Formato de los bytes: iv(12) | tag(16) | ciphertext. AAD = "<tenant_id>|<provider>": un valor cifrado para
 * una ONG o proveedor no descifra en otro. Las claves (KEK) vienen de INTEGRATIONS_KEK_<n> (base64, 32 bytes);
 * INTEGRATIONS_KEK_CURRENT elige la versión para cifrar. Los errores nunca incluyen claves ni texto plano.
 */

export type IntegrationProvider = "meta" | "mercadopago" | "whatsapp" | "instagram";
/** Además de los proveedores, el cifrado se usa para guardar el enlace de firma de la declaración jurada. */
export type SecretScope = IntegrationProvider | "dj_link" | "solicitud_link" | "dj_lead_link";
export type SecretPayload = Record<string, string>;

const IV_LEN = 12;
const TAG_LEN = 16;

function versionsDefined(): number[] {
  const out: number[] = [];
  for (const [k, v] of Object.entries(process.env)) {
    const m = /^INTEGRATIONS_KEK_(\d+)$/.exec(k);
    if (m && v) out.push(Number(m[1]));
  }
  return out;
}

export function currentKeyVersion(): number {
  const cur = process.env.INTEGRATIONS_KEK_CURRENT;
  if (cur) {
    const n = Number(cur);
    if (Number.isInteger(n) && n > 0) return n;
    throw new Error("integrations_kek_invalid");
  }
  const all = versionsDefined();
  if (all.length === 0) throw new Error("integrations_kek_missing");
  return Math.max(...all);
}

function kekFor(version: number): Buffer {
  const raw = process.env[`INTEGRATIONS_KEK_${version}`];
  if (!raw) throw new Error(`integrations_kek_missing_${version}`);
  // base64 estricto de exactamente 32 bytes (44 caracteres con un "="): una clave mal pegada que justo decodifique no pasa
  const trimmed = raw.trim();
  if (!/^[A-Za-z0-9+/]{43}=$/.test(trimmed)) throw new Error("integrations_kek_invalid");
  const key = Buffer.from(trimmed, "base64");
  if (key.length !== 32 || key.toString("base64") !== trimmed) throw new Error("integrations_kek_invalid");
  return key;
}

const aad = (tenantId: string, provider: SecretScope) => Buffer.from(`${tenantId}|${provider}`);

export function encryptSecrets(
  tenantId: string,
  provider: SecretScope,
  secrets: SecretPayload,
): { bytes: Buffer; keyVersion: number } {
  const keyVersion = currentKeyVersion();
  const key = kekFor(keyVersion);
  const iv = randomBytes(IV_LEN);
  const cipher = createCipheriv("aes-256-gcm", key, iv, { authTagLength: TAG_LEN });
  cipher.setAAD(aad(tenantId, provider));
  const ct = Buffer.concat([cipher.update(JSON.stringify(secrets), "utf8"), cipher.final()]);
  return { bytes: Buffer.concat([iv, cipher.getAuthTag(), ct]), keyVersion };
}

export function decryptSecrets(
  tenantId: string,
  provider: SecretScope,
  bytes: Buffer,
  keyVersion: number,
): SecretPayload {
  const key = kekFor(keyVersion);
  if (bytes.length < IV_LEN + TAG_LEN) throw new Error("integrations_secret_invalid");
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, IV_LEN), { authTagLength: TAG_LEN });
    decipher.setAAD(aad(tenantId, provider));
    decipher.setAuthTag(bytes.subarray(IV_LEN, IV_LEN + TAG_LEN));
    const pt = Buffer.concat([decipher.update(bytes.subarray(IV_LEN + TAG_LEN)), decipher.final()]);
    const parsed: unknown = JSON.parse(pt.toString("utf8"));
    if (
      parsed === null ||
      typeof parsed !== "object" ||
      Array.isArray(parsed) ||
      !Object.values(parsed).every((v) => typeof v === "string")
    ) {
      throw new Error("shape");
    }
    return parsed as SecretPayload;
  } catch {
    // sin el error original: puede traer fragmentos del material
    throw new Error("integrations_decrypt_failed");
  }
}

export function reencryptSecrets(
  tenantId: string,
  provider: IntegrationProvider,
  bytes: Buffer,
  fromVersion: number,
): { bytes: Buffer; keyVersion: number } {
  return encryptSecrets(tenantId, provider, decryptSecrets(tenantId, provider, bytes, fromVersion));
}

/** Últimos 4 caracteres para mostrar "…1234", solo si el secreto tiene 12 o más (si no, mostrarlos revelaría demasiado): devuelve un marcador. */
export function last4(value: string): string {
  return value.length >= 12 ? value.slice(-4) : "••••";
}

/** bytea por PostgREST: texto hexadecimal con prefijo \x. */
export function toPgBytea(b: Buffer): string {
  return `\\x${b.toString("hex")}`;
}

export function fromPgBytea(v: string): Buffer {
  if (!v.startsWith("\\x")) throw new Error("integrations_bytea_invalid");
  const hex = v.slice(2);
  if (!/^(?:[0-9a-fA-F]{2})*$/.test(hex)) throw new Error("integrations_bytea_invalid");
  return Buffer.from(hex, "hex");
}
