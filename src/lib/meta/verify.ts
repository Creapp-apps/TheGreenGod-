import crypto from "node:crypto";

// Verifica la firma del webhook de Meta con el App Secret de la ONG.
// Header: X-Hub-Signature-256: sha256=<hmac del body crudo con el App Secret>.
// Se compara con timingSafeEqual para evitar timing attacks. Sin secreto falla cerrado.
export function verifySignature(raw: string, header: string | null, appSecret: string): boolean {
  if (!appSecret || !header) return false;
  const expected = "sha256=" + crypto.createHmac("sha256", appSecret).update(raw).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(header);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
