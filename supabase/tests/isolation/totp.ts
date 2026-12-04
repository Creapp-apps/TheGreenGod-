import { createHmac } from "node:crypto";

// TOTP de RFC 6238 (HMAC-SHA1, 6 dígitos, paso de 30 s) para los tests de MFA. Sin dependencias.

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** Decodifica base32 (RFC 4648, sin relleno obligatorio). */
export function base32Decode(input: string): Buffer {
  let bits = "";
  for (const c of input.toUpperCase().replace(/=+$/, "")) {
    const v = B32.indexOf(c);
    if (v < 0) throw new Error("base32 inválido");
    bits += v.toString(2).padStart(5, "0");
  }
  const out: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(out);
}

/** Código TOTP del secreto (base32) en el instante `nowMs`. */
export function totp(secret: string, nowMs: number = Date.now()): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(nowMs / 30_000)));
  const h = createHmac("sha1", base32Decode(secret)).update(counter).digest();
  const o = h[h.length - 1] & 0x0f;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}
