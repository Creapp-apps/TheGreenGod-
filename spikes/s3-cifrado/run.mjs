// SPIKE S3 (descartable): AES-256-GCM a nivel de aplicación con rotación por key_version.
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import assert from "node:assert/strict";

const KEYS = { 1: randomBytes(32), 2: randomBytes(32) }; // en producción: INTEGRATIONS_KEK_<n> (env)
const seal = (obj, version, aad) => {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", KEYS[version], iv);
  c.setAAD(Buffer.from(aad)); // el AAD ata el secreto a (tenant, provider): no se puede copiar a otra ONG
  const ct = Buffer.concat([c.update(JSON.stringify(obj), "utf8"), c.final()]);
  return { version, blob: Buffer.concat([iv, c.getAuthTag(), ct]) };
};
const open = ({ version, blob }, aad) => {
  const d = createDecipheriv("aes-256-gcm", KEYS[version], blob.subarray(0, 12));
  d.setAAD(Buffer.from(aad));
  d.setAuthTag(blob.subarray(12, 28));
  return JSON.parse(Buffer.concat([d.update(blob.subarray(28)), d.final()]).toString("utf8"));
};
const secret = { app_secret: "s3cr3t", token: "EAAB…" };
const a = seal(secret, 1, "tenantA|meta");
assert.deepEqual(open(a, "tenantA|meta"), secret);
assert.throws(() => open(a, "tenantB|meta"), "debe fallar con el AAD de otra ONG");
const t = { ...a, blob: Buffer.from(a.blob) }; t.blob[40] ^= 1;
assert.throws(() => open(t, "tenantA|meta"), "debe detectar alteración");
const rotated = seal(open(a, "tenantA|meta"), 2, "tenantA|meta"); // rotación: re-cifrar con la clave nueva
assert.deepEqual(open(rotated, "tenantA|meta"), secret);
console.log("OK: roundtrip, AAD por (ONG, proveedor), detección de alteración y rotación v1→v2");
