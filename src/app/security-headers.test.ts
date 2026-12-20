import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import nextConfig from "../../next.config";

describe("cabeceras de seguridad globales", () => {
  it("no anuncia el framework (x-powered-by)", () => {
    expect(nextConfig.poweredByHeader).toBe(false);
  });

  it("todo el sitio lleva nosniff, Referrer-Policy, X-Frame-Options, Permissions-Policy y CSP solo-reporte", async () => {
    const list = (await nextConfig.headers?.()) ?? [];
    const rule = list.find((r) => r.source === "/:path*");
    expect(rule).toBeTruthy();
    const h = Object.fromEntries(rule!.headers.map((x) => [x.key, x.value]));
    expect(h["X-Content-Type-Options"]).toBe("nosniff");
    expect(h["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
    expect(h["X-Frame-Options"]).toBe("SAMEORIGIN");
    expect(h["Permissions-Policy"]).toContain("geolocation=()");
    // Solo reporte: una CSP que bloquee sin probar rompería la landing.
    expect(h["Content-Security-Policy"]).toBeUndefined();
    expect(h["Content-Security-Policy-Report-Only"]).toContain("object-src 'none'");
  });

  it("la regla global va primera: /recuperar sigue pisando Referrer-Policy con no-referrer", async () => {
    const list = (await nextConfig.headers?.()) ?? [];
    expect(list[0].source).toBe("/:path*");
    const i = list.findIndex((r) => r.source === "/recuperar");
    expect(i).toBeGreaterThan(0);
  });
});
