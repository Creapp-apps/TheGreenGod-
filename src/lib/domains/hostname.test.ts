import { describe, expect, test } from "vitest";
import type { HostConfig } from "@/lib/tenant/host";
import { normalizeCustomHostname } from "./hostname";

const cfg: HostConfig = { rootDomain: "miong.com.ar", platformHost: "app.miong.com.ar", devTenantSlug: null, production: true };
const n = (s: string) => normalizeCustomHostname(s, cfg);

describe("normalizeCustomHostname", () => {
  test("acepta dominios propios y normaliza mayúsculas, espacios al borde e IDN", () => {
    expect(n("ong.org")).toBe("ong.org");
    expect(n("  WWW.Mi-ONG.org.ar ")).toBe("www.mi-ong.org.ar");
    expect(n("ñandú.org")).toBe("xn--and-6ma2c.org");
    expect(n("a".repeat(63) + ".org")).toBe("a".repeat(63) + ".org");
  });

  test.each([
    ["ong-b.miong.com.ar", "subdominio de la raíz propia"],
    ["a.b.miong.com.ar", "subdominio profundo de la raíz"],
    ["miong.com.ar", "la raíz"],
    ["app.miong.com.ar", "host de plataforma"],
    ["x.vercel.app", "vercel.app"],
    ["vercel.app", "vercel.app raíz"],
    ["1.2.3.4", "IPv4"],
    ["[::1]", "IPv6"],
    ["127.1", "IP abreviada / TLD numérico"],
    ["ong.123", "TLD numérico"],
    ["localhost", "localhost"],
    ["x.localhost", "*.localhost"],
    ["ong.local", "TLD reservado .local"],
    ["ong.test", "TLD reservado .test"],
    ["www.ong.example", "TLD reservado .example"],
    ["ong.invalid", "TLD reservado .invalid"],
    ["ong.org:8080", "puerto"],
    ["ong.org/ruta", "path"],
    ["https://ong.org", "esquema"],
    ["user@ong.org", "userinfo"],
    ["*.ong.org", "comodín"],
    ["ong.org.", "punto final"],
    [".ong.org", "punto inicial"],
    ["a..org", "etiqueta vacía"],
    ["ong", "un solo nivel"],
    ["", "vacío"],
    ["xn--invalid-.org", "punycode inválido"],
    ["-ong.org", "guion inicial"],
    ["o ng.org", "espacio"],
    ["a".repeat(64) + ".org", "etiqueta > 63"],
    [Array(60).fill("abcd").join(".") + ".org", "total > 253"],
    ["ong.org?x=1", "query"],
  ])("rechaza %s (%s)", (raw) => {
    expect(n(raw)).toBeNull();
  });

  test("tope de 239: _miong-verify.<host> entra en 253", () => {
    const ok = Array(4).fill("a".repeat(59)).join(".");
    expect(ok).toHaveLength(239);
    expect(n(ok)).toBe(ok);
    expect(n("b" + ok)).toBeNull(); // 240
  });

  test("no-string → null", () => {
    expect(normalizeCustomHostname(undefined as unknown as string, cfg)).toBeNull();
  });
});
