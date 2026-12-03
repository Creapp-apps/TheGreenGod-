// SPIKE S5 (descartable): resolución de ONG por Host + header firmado (HMAC) verificable en el servidor.
import { createHmac, timingSafeEqual } from "node:crypto";
import assert from "node:assert/strict";

const SECRET = "secreto-del-servidor";
const ROOT = "miong.com.ar";
const DOMAINS = new Map([["ong-a.org", "tenant-A"]]);
const SUBS = new Map([["ong-b", "tenant-B"]]);
const sig = (id) => createHmac("sha256", SECRET).update(id).digest("base64url");

// Lo que haría proxy.ts: normaliza el host, descarta x-tenant-* entrantes, resuelve y firma.
function proxy(headers) {
  const out = new Headers(headers);
  out.delete("x-tenant-id"); out.delete("x-tenant-sig");
  const host = (headers.get("x-forwarded-host") ? null : headers.get("host") ?? "").toLowerCase().replace(/:\d+$/, "");
  let id = DOMAINS.get(host);
  if (!id && host.endsWith(`.${ROOT}`)) id = SUBS.get(host.slice(0, -(ROOT.length + 1)));
  if (!id) return { status: 404 };
  out.set("x-tenant-id", id); out.set("x-tenant-sig", sig(id));
  return { status: 200, headers: out };
}
// Lo que haría getTenant() en un Server Component / Server Action.
function getTenant(h) {
  const id = h.get("x-tenant-id"), s = h.get("x-tenant-sig");
  if (!id || !s) return null;
  const a = Buffer.from(s), b = Buffer.from(sig(id));
  return a.length === b.length && timingSafeEqual(a, b) ? id : null;
}
const H = (o) => new Headers(o);
assert.equal(getTenant(proxy(H({ host: "ong-a.org" })).headers), "tenant-A");
assert.equal(getTenant(proxy(H({ host: "ong-b.miong.com.ar:443" })).headers), "tenant-B");
assert.equal(proxy(H({ host: "desconocido.com" })).status, 404);
assert.equal(proxy(H({ host: "x.miong.com.ar" })).status, 404);
// Header falsificado por el cliente: se descarta y se vuelve a resolver por Host.
assert.equal(getTenant(proxy(H({ host: "ong-b.miong.com.ar", "x-tenant-id": "tenant-A", "x-tenant-sig": "falsa" })).headers), "tenant-B");
// Si el header llegara a la app sin pasar por el proxy, la firma no valida.
assert.equal(getTenant(H({ "x-tenant-id": "tenant-A", "x-tenant-sig": "falsa" })), null);
assert.equal(getTenant(H({ "x-tenant-id": "tenant-A" })), null);
console.log("OK: host→ONG, 404 desconocido, headers entrantes descartados, firma HMAC obligatoria");
