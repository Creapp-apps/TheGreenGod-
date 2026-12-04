import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import nextConfig from "../../../next.config";
import { config as proxyConfig } from "../../proxy";

describe("panel de plataforma: cabeceras y proxy", () => {
  it("/plataforma/:path* lleva X-Robots-Tag noindex, nofollow y Cache-Control no-store", async () => {
    const list = (await nextConfig.headers?.()) ?? [];
    for (const source of ["/plataforma", "/plataforma/:path*"]) {
      const rule = list.find((r) => r.source === source);
      expect(rule, source).toBeTruthy();
      const h = Object.fromEntries(rule!.headers.map((x) => [x.key, x.value]));
      expect(h["X-Robots-Tag"]).toBe("noindex, nofollow");
      expect(h["Cache-Control"]).toBe("no-store");
      expect(h["Referrer-Policy"]).toBe("no-referrer");
    }
  });

  it("todo archivo de public/ queda fuera del proxy (se sirve sin chequear Host)", () => {
    const re = new RegExp(`^${proxyConfig.matcher[0]}$`);
    const walk = (d: string): string[] =>
      fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
    const pub = path.join(process.cwd(), "public");
    for (const f of walk(pub)) {
      const url = "/" + path.relative(pub, f).split(path.sep).join("/");
      expect(re.test(url), url).toBe(false);
    }
  });

  it("las cabeceras de los enlaces de un solo uso siguen igual", async () => {
    const list = (await nextConfig.headers?.()) ?? [];
    expect(list.map((r) => r.source)).toEqual(expect.arrayContaining(["/recuperar", "/invitacion/:token*"]));
  });

  it("el proxy cubre /admin y /plataforma (matcher negativo: todo menos estáticos)", () => {
    expect(proxyConfig.matcher).toHaveLength(1);
    // El patrón `/(...)` de Next equivale a esta regex anclada.
    const re = new RegExp(`^${proxyConfig.matcher[0]}$`);
    for (const p of ["/admin", "/admin/leads", "/plataforma", "/plataforma/login", "/", "/api/cron/x"]) expect(re.test(p), p).toBe(true);
    for (const p of ["/_next/static/x.js", "/_next/image", "/favicon.ico", "/logo-horizontal.png", "/landing/hero.webp"]) expect(re.test(p), p).toBe(false);
    // Rutas dinámicas con extensión: SÍ pasan por el proxy (si no, renderizarían sin Host ni firma).
    for (const p of ["/guias/x.png", "/asociarme/firmar/x.xml", "/invitacion/a.txt", "/robots.txt", "/catalogo.svg"]) expect(re.test(p), p).toBe(true);
  });
});
