import { describe, expect, it } from "vitest";
import {
  TENANT_HEADERS,
  readSignedTenant,
  signTenant,
  stripTenantHeaders,
  tenantHeaderSecret,
  writeTenantHeaders,
} from "./signed-header";

const TENANT_A = "00000000-0000-4000-8000-0000000000a1";
const secret = "s".repeat(32);
const A = { id: TENANT_A, slug: "ong-a", host: "ong-a.miong.com.ar", name: "ONG Á" };

const signed = (host = A.host) => {
  const h = new Headers({ host });
  writeTenantHeaders(h, A, secret);
  return h;
};

describe("TENANT_HEADERS", () => {
  it("tiene los nombres acordados", () => {
    expect(TENANT_HEADERS).toEqual({
      id: "x-tenant-id",
      slug: "x-tenant-slug",
      host: "x-tenant-host",
      name: "x-tenant-name",
      sig: "x-tenant-sig",
    });
  });
});

describe("signTenant", () => {
  it("es HMAC-SHA256 base64url de v1|id|slug|host|encodeURIComponent(name)", async () => {
    const { createHmac } = await import("node:crypto");
    const expected = createHmac("sha256", secret)
      .update(`v1|${A.id}|${A.slug}|${A.host}|${encodeURIComponent(A.name)}`)
      .digest("base64url");
    expect(signTenant(A, secret)).toBe(expected);
  });

  it("cambia con otro secreto", () => {
    expect(signTenant(A, secret)).not.toBe(signTenant(A, "t".repeat(32)));
  });

  // `|` separa los campos firmados: `a|b` + `c` firmaría igual que `a` + `b|c`.
  it.each(["id", "slug", "host"] as const)("lanza si %s trae `|`", (field) => {
    expect(() => signTenant({ ...A, [field]: `${A[field]}|x` }, secret)).toThrow();
  });

  it("el nombre puede traer `|` (viaja codificado)", () => {
    expect(() => signTenant({ ...A, name: "A | B" }, secret)).not.toThrow();
  });
});

describe("readSignedTenant con `|` inyectado", () => {
  it("devuelve null (no lanza) si el cliente manda un id con `|`", () => {
    const h = signed();
    h.set(TENANT_HEADERS.id, `${A.id}|x`);
    expect(readSignedTenant(h, secret)).toBeNull();
  });
});

describe("writeTenantHeaders / readSignedTenant", () => {
  it("ida y vuelta con el mismo host", () => {
    expect(readSignedTenant(signed(), secret)).toEqual(A);
  });

  it("el nombre viaja codificado (encodeURIComponent)", () => {
    expect(signed().get(TENANT_HEADERS.name)).toBe(encodeURIComponent("ONG Á"));
  });

  it("acepta el Host con mayúsculas, puerto o punto final (se normaliza)", () => {
    expect(readSignedTenant(signed("ONG-A.miong.com.ar:443"), secret)).toEqual(A);
    expect(readSignedTenant(signed("ong-a.miong.com.ar."), secret)).toEqual(A);
  });

  it("header firmado para A presentado con Host de B → null", () => {
    expect(readSignedTenant(signed("ong-b.miong.com.ar"), secret)).toBeNull();
  });

  it("sin Host o con Host inválido → null", () => {
    const h = signed();
    h.delete("host");
    expect(readSignedTenant(h, secret)).toBeNull();
    const bad = signed("bad host");
    expect(readSignedTenant(bad, secret)).toBeNull();
  });

  it("cambiar id, slug, nombre o host firmado invalida la firma", () => {
    const cases: Array<[string, string]> = [
      [TENANT_HEADERS.id, "00000000-0000-4000-8000-0000000000b2"],
      [TENANT_HEADERS.slug, "ong-b"],
      [TENANT_HEADERS.name, encodeURIComponent("Otra ONG")],
    ];
    for (const [name, value] of cases) {
      const h = signed();
      h.set(name, value);
      expect(readSignedTenant(h, secret), name).toBeNull();
    }
    // Host firmado distinto, aunque coincida con el Host real: la firma no cierra.
    const h = signed("ong-b.miong.com.ar");
    h.set(TENANT_HEADERS.host, "ong-b.miong.com.ar");
    expect(readSignedTenant(h, secret)).toBeNull();
  });

  it("firmado con otro secreto → null", () => {
    const h = new Headers({ host: A.host });
    writeTenantHeaders(h, A, "t".repeat(32));
    expect(readSignedTenant(h, secret)).toBeNull();
  });

  it("sin firma, firma vacía o de otro largo → null (sin lanzar)", () => {
    const sin = signed();
    sin.delete(TENANT_HEADERS.sig);
    expect(readSignedTenant(sin, secret)).toBeNull();

    const vacia = signed();
    vacia.set(TENANT_HEADERS.sig, "");
    expect(readSignedTenant(vacia, secret)).toBeNull();

    const corta = signed();
    corta.set(TENANT_HEADERS.sig, "abc");
    expect(readSignedTenant(corta, secret)).toBeNull();

    const larga = signed();
    larga.set(TENANT_HEADERS.sig, `${larga.get(TENANT_HEADERS.sig)}AA`);
    expect(readSignedTenant(larga, secret)).toBeNull();
  });

  it("falta cualquier campo → null", () => {
    for (const name of [TENANT_HEADERS.id, TENANT_HEADERS.slug, TENANT_HEADERS.host, TENANT_HEADERS.name]) {
      const h = signed();
      h.delete(name);
      expect(readSignedTenant(h, secret), name).toBeNull();
    }
  });

  it("nombre con codificación rota → null (sin lanzar)", () => {
    const h = new Headers({ host: A.host });
    const broken = { ...A };
    writeTenantHeaders(h, broken, secret);
    h.set(TENANT_HEADERS.name, "%E0%A4%A");
    expect(() => readSignedTenant(h, secret)).not.toThrow();
    expect(readSignedTenant(h, secret)).toBeNull();
  });

  it("writeTenantHeaders borra antes todo x-tenant-* (los inyectados por el cliente no sobreviven)", () => {
    const h = new Headers({ host: A.host, "X-Tenant-Id": "falso", "x-tenant-role": "admin", "x-tenant-sig": "falsa" });
    writeTenantHeaders(h, A, secret);
    expect(h.get("x-tenant-role")).toBeNull();
    expect(h.get(TENANT_HEADERS.id)).toBe(A.id);
    expect(readSignedTenant(h, secret)).toEqual(A);
  });
});

describe("stripTenantHeaders", () => {
  it("borra X-Tenant-Id en cualquier capitalización y x-tenant-lo-que-sea", () => {
    const h = new Headers({
      host: A.host,
      "X-Tenant-Id": "1",
      "X-TENANT-SIG": "2",
      "x-tenant-lo-que-sea": "3",
      "x-tenantid": "se queda",
      "x-forwarded-host": "se queda",
    });
    stripTenantHeaders(h);
    const keys = [...h.keys()];
    expect(keys.filter((k) => k.startsWith("x-tenant-"))).toEqual([]);
    expect(h.get("x-tenantid")).toBe("se queda");
    expect(h.get("x-forwarded-host")).toBe("se queda");
    expect(h.get("host")).toBe(A.host);
  });
});

describe("tenantHeaderSecret", () => {
  it("devuelve el secreto si mide al menos 32", () => {
    expect(tenantHeaderSecret({ TENANT_HEADER_SECRET: secret })).toBe(secret);
  });

  it("lanza si falta o mide 31", () => {
    expect(() => tenantHeaderSecret({})).toThrow(/TENANT_HEADER_SECRET/);
    expect(() => tenantHeaderSecret({ TENANT_HEADER_SECRET: "" })).toThrow(/TENANT_HEADER_SECRET/);
    expect(() => tenantHeaderSecret({ TENANT_HEADER_SECRET: "s".repeat(31) })).toThrow(/TENANT_HEADER_SECRET/);
  });
});
