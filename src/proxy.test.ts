import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

vi.mock("server-only", () => ({}));

// Dobles: resolveHost (base) y updateSession (Supabase Auth). El resto es real (NextRequest, firma, Host).
const resolveHost = vi.fn();
vi.mock("@/lib/tenant/lookup", () => ({ resolveHost: (...a: unknown[]) => resolveHost(...a) }));
const updateSession = vi.fn();
vi.mock("@/lib/supabase/session", () => ({ updateSession: (...a: unknown[]) => updateSession(...a) }));

import { PLATFORM_TENANT_ID } from "@/lib/tenant/constants";
import { readSignedTenant } from "@/lib/tenant/signed-header";
import { config, proxy } from "./proxy";

const SECRET = "s".repeat(32);
const TENANT_A = "00000000-0000-4000-8000-0000000000a1";
const TENANT_B = "00000000-0000-4000-8000-0000000000b2";
const S = { id: "00000000-0000-4000-8000-0000000000c3", slug: "ong-s", name: "ONG Suspendida", host: "ong-s.miong.com.ar" };
const X = { id: "00000000-0000-4000-8000-0000000000d4", slug: "ong-x", name: "ONG Cancelada", host: "ong-x.miong.com.ar" };
const A = { id: TENANT_A, slug: "ong-a", name: "ONG Á", host: "ong-a.miong.com.ar" };

/** Request real; el Host sale de la URL salvo que se pase otro. */
const req = (url: string, headers: Record<string, string> = {}, init: { method?: string } = {}) => {
  const u = new URL(url);
  return new NextRequest(u, { headers: { host: u.host, ...headers }, method: init.method ?? "GET" });
};

/** Valor de un header de request que el proxy reenvía al render (NextResponse.next({ request: { headers } })). */
const forwardedRequestHeader = (res: Response, name: string) => res.headers.get(`x-middleware-request-${name}`);
const forwardedHeaderNames = (res: Response) => (res.headers.get("x-middleware-override-headers") ?? "").split(",").filter(Boolean);
/** Headers que vería el render, reconstruidos desde la respuesta del proxy. */
const forwardedHeaders = (res: Response) => {
  const h = new Headers();
  for (const n of forwardedHeaderNames(res)) h.set(n, forwardedRequestHeader(res, n) ?? "");
  return h;
};
const rewrittenPath = (res: Response) => {
  const r = res.headers.get("x-middleware-rewrite");
  return r ? new URL(r).pathname : null;
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("TENANT_HEADER_SECRET", SECRET);
  vi.stubEnv("MIONG_ROOT_DOMAIN", "miong.com.ar");
  vi.stubEnv("PLATFORM_HOST", "app.miong.com.ar");
  vi.stubEnv("NODE_ENV", "production");
  resolveHost.mockImplementation(async (host: string | null) => {
    if (host === "ong-a.miong.com.ar") return { kind: "tenant", tenant: A };
    if (host === "ong-s.miong.com.ar") return { kind: "inactive", tenant: S };
    if (host === "ong-x.miong.com.ar") return { kind: "inactive", tenant: X };
    if (host === "app.miong.com.ar") return { kind: "platform", host: "app.miong.com.ar" };
    if (host === "ong-a-vieja.miong.com.ar") return { kind: "redirect", location: "https://ong-a-nueva.miong.com.ar" };
    return { kind: "not_found" };
  });
  updateSession.mockImplementation(async () => NextResponse.next());
});
afterEach(() => vi.unstubAllEnvs());

describe("proxy: ONG suspendida o cancelada", () => {
  test.each([["https://ong-s.miong.com.ar", S], ["https://ong-x.miong.com.ar", X]] as const)("%s → 503 con la página genérica, sin sesión ni caché", async (base, t) => {
    for (const p of ["/", "/turnos", "/admin", "/admin/pacientes", "/login", "/acceso-denegado/servicio-no-disponible"]) {
      const res = await proxy(req(`${base}${p}`));
      expect(res.status).toBe(503);
      expect(rewrittenPath(res)).toBe("/acceso-denegado/servicio-no-disponible");
      expect(res.headers.get("cache-control")).toBe("private, no-store");
      expect(res.headers.get("vary") ?? "").toMatch(/host/i);
      // la página recibe solo la ONG firmada de ese Host
      expect(readSignedTenant(forwardedHeaders(res), SECRET)).toEqual(t);
    }
    expect(updateSession).not.toHaveBeenCalled();
  });

  test("A/B/A/B: la ONG firmada es siempre la del Host, nunca la de otra", async () => {
    for (const [url, t] of [["https://ong-s.miong.com.ar/", S], ["https://ong-x.miong.com.ar/", X], ["https://ong-s.miong.com.ar/", S], ["https://ong-x.miong.com.ar/", X]] as const) {
      expect(readSignedTenant(forwardedHeaders(await proxy(req(url))), SECRET)).toEqual(t);
    }
  });

  test("x-tenant-* del cliente no se cuela", async () => {
    const res = await proxy(req("https://ong-s.miong.com.ar/", { "x-tenant-id": TENANT_A, "x-tenant-sig": "falsa" }));
    expect(forwardedRequestHeader(res, "x-tenant-id")).toBe(S.id);
  });

  test("/api y los Server Actions (POST) → 503 directo de texto, sin datos ni reescritura", async () => {
    for (const r of [req("https://ong-s.miong.com.ar/api/pacientes"), req("https://ong-s.miong.com.ar/admin", { "next-action": "x" }, { method: "POST" })]) {
      const res = await proxy(r);
      expect(res.status).toBe(503);
      expect(rewrittenPath(res)).toBeNull();
      expect(res.headers.get("cache-control")).toBe("private, no-store");
      expect(await res.text()).not.toMatch(/ONG/);
    }
  });

  test("/api/webhooks y /api/cron siguen igual (no resuelven Host)", async () => {
    for (const p of ["/api/webhooks/meta", "/api/cron/inactividad"]) {
      const res = await proxy(req(`https://ong-s.miong.com.ar${p}`));
      expect(res.status).toBe(200);
      expect(resolveHost).not.toHaveBeenCalled();
    }
  });

  test("los recursos internos de Next pasan sin la firma de la ONG", async () => {
    const res = await proxy(req("https://ong-s.miong.com.ar/_next/webpack-hmr"));
    expect(res.status).toBe(200);
    expect(forwardedRequestHeader(res, "x-tenant-id")).toBeNull();
  });

  test("provisioning y host inexistente: mismo 404, misma forma", async () => {
    const a = await proxy(req("https://ong-p.miong.com.ar/turnos"));
    const b = await proxy(req("https://nadie.miong.com.ar/turnos"));
    expect([a.status, rewrittenPath(a), a.headers.get("cache-control")]).toEqual([b.status, rewrittenPath(b), b.headers.get("cache-control")]);
  });
});

describe("proxy: resolución por Host", () => {
  test("host desconocido → 404 aunque X-Forwarded-Host/Forwarded/X-Original-Host digan una ONG real", async () => {
    const res = await proxy(
      req("https://desconocido.com/", {
        "x-forwarded-host": "ong-a.miong.com.ar",
        forwarded: "host=ong-a.miong.com.ar",
        "x-original-host": "ong-a.miong.com.ar",
      }),
    );
    expect(res.status).toBe(404);
    expect(rewrittenPath(res)).toBe("/_not-found");
    // se resolvió por Host, no por los headers reenviados
    expect(resolveHost).toHaveBeenCalledWith("desconocido.com", expect.anything());
    // ni sesión ni firma
    expect(updateSession).not.toHaveBeenCalled();
    expect(forwardedRequestHeader(res, "x-tenant-id")).toBeNull();
  });

  test("x-tenant-* del cliente nunca llega al render: se reemplaza por la firma del proxy", async () => {
    const res = await proxy(req("https://ong-a.miong.com.ar/", { "x-tenant-id": TENANT_B, "x-tenant-sig": "falsa", "x-tenant-extra": "x" }));
    expect(res.status).toBe(200);
    expect(forwardedRequestHeader(res, "x-tenant-id")).toBe(TENANT_A);
    expect(forwardedHeaderNames(res)).not.toContain("x-tenant-extra");
    // la firma reenviada es válida para ese Host
    expect(readSignedTenant(forwardedHeaders(res), SECRET)).toEqual(A);
  });

  test("dominio propio sin verificar → 404", async () => {
    // resolveHost ya filtra los no verificados: devuelve not_found
    const res = await proxy(req("https://ong-a-pendiente.org/"));
    expect(res.status).toBe(404);
  });

  test("ONG en provisioning (not_found) → el mismo 404 que un host desconocido", async () => {
    const a = await proxy(req("https://ong-c.miong.com.ar/turnos"));
    const b = await proxy(req("https://nadie.miong.com.ar/turnos"));
    expect([a.status, b.status]).toEqual([404, 404]);
    expect(rewrittenPath(a)).toBe(rewrittenPath(b));
    expect(await a.text()).toBe(await b.text());
  });

  test("POST (Server Action) a un host desconocido → 404 directo, sin reescribir (Next no intenta ejecutar la acción)", async () => {
    const res = await proxy(req("https://desconocido.com/admin", { "next-action": "abc" }, { method: "POST" }));
    expect(res.status).toBe(404);
    expect(rewrittenPath(res)).toBeNull();
    expect(res.headers.get("x-middleware-next")).toBeNull();
  });

  test("slug viejo → 308 a https://ong-a-nueva.miong.com.ar/turnos?x=1", async () => {
    const res = await proxy(req("https://ong-a-vieja.miong.com.ar/turnos?x=1"));
    expect(res.status).toBe(308);
    expect(res.headers.get("location")).toBe("https://ong-a-nueva.miong.com.ar/turnos?x=1");
    expect(updateSession).not.toHaveBeenCalled();
  });

  test("el 308 de slug viejo no se cachea (Cache-Control: private, no-store) y conserva Vary: Host", async () => {
    const res = await proxy(req("https://ong-a-vieja.miong.com.ar/turnos"));
    expect(res.status).toBe(308);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(res.headers.get("vary") ?? "").toMatch(/host/i);
  });

  test("error de la base al resolver → 503 genérico, sin el mensaje y sin caer a otra ONG", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    resolveHost.mockRejectedValueOnce(new Error("resolveHost: connection refused 10.0.0.1"));
    const res = await proxy(req("https://ong-a.miong.com.ar/"));
    expect(res.status).toBe(503);
    expect(await res.text()).not.toMatch(/connection|10\.0\.0\.1/);
    expect(updateSession).not.toHaveBeenCalled();
    expect(err).toHaveBeenCalledWith("[proxy] no se pudo resolver el Host");
    err.mockRestore();
  });
});

describe("proxy: rutas por tipo de host", () => {
  test("/plataforma en host de ONG → 404; /admin en host de plataforma → 404", async () => {
    for (const p of ["/plataforma", "/plataforma/login"]) {
      expect((await proxy(req(`https://ong-a.miong.com.ar${p}`))).status, p).toBe(404);
    }
    for (const p of ["/admin", "/login", "/turnos", "/api/admin/badges"]) {
      expect((await proxy(req(`https://app.miong.com.ar${p}`))).status, p).toBe(404);
    }
    expect(updateSession).not.toHaveBeenCalled();
  });

  test("Task 23: invitación y recuperación del superadmin solo en el host de plataforma; las de ONG, solo en hosts de ONG", async () => {
    for (const p of ["/plataforma/recuperar", "/plataforma/invitacion/tok"]) {
      expect((await proxy(req(`https://ong-a.miong.com.ar${p}`))).status, `ONG ${p}`).toBe(404);
    }
    for (const p of ["/recuperar", "/invitacion/tok"]) {
      expect((await proxy(req(`https://app.miong.com.ar${p}`))).status, `plataforma ${p}`).toBe(404);
    }
    expect(updateSession).not.toHaveBeenCalled();
    for (const p of ["/plataforma/recuperar", "/plataforma/invitacion/tok"]) {
      const res = await proxy(req(`https://app.miong.com.ar${p}`));
      expect(res.status, p).toBe(200);
      expect(forwardedRequestHeader(res, "x-tenant-id")).toBe(PLATFORM_TENANT_ID);
      expect(res.headers.get("cache-control")).toBe("private, no-store");
    }
  });

  test("/plataformas (otro prefijo) en host de ONG no es plataforma", async () => {
    const res = await proxy(req("https://ong-a.miong.com.ar/plataformas"));
    expect(res.status).toBe(200);
  });

  test("/ en host de plataforma → rewrite a /plataforma, firmado como _platform", async () => {
    const res = await proxy(req("https://app.miong.com.ar/"));
    expect(res.status).toBe(200);
    expect(rewrittenPath(res)).toBe("/plataforma");
    expect(readSignedTenant(forwardedHeaders(res), SECRET)).toEqual({
      id: PLATFORM_TENANT_ID,
      slug: "_platform",
      name: "MiONG",
      host: "app.miong.com.ar",
    });
    expect(updateSession).toHaveBeenCalledWith(expect.anything(), { tenantId: PLATFORM_TENANT_ID, platform: true });
  });

  test("/plataforma/* en host de plataforma pasa, firmado y con la sesión chequeada contra _platform", async () => {
    const res = await proxy(req("https://app.miong.com.ar/plataforma/ongs"));
    expect(res.status).toBe(200);
    expect(forwardedRequestHeader(res, "x-tenant-id")).toBe(PLATFORM_TENANT_ID);
    expect(updateSession).toHaveBeenCalledWith(expect.anything(), { tenantId: PLATFORM_TENANT_ID, platform: true });
  });

  test("host de ONG: updateSession recibe la ONG resuelta", async () => {
    await proxy(req("https://ong-a.miong.com.ar/admin"));
    expect(updateSession).toHaveBeenCalledWith(expect.anything(), { tenantId: TENANT_A, platform: false });
  });

  test("si updateSession redirige, se devuelve esa redirección (con sus cookies) y no se firma", async () => {
    updateSession.mockImplementation(async (r: NextRequest) => {
      const res = NextResponse.redirect(new URL("/login", r.url));
      res.cookies.set("sb-auth", "");
      return res;
    });
    const res = await proxy(req("https://ong-a.miong.com.ar/admin"));
    expect(res.status).toBe(307);
    expect(new URL(res.headers.get("location")!).pathname).toBe("/login");
    expect(res.cookies.get("sb-auth")?.value).toBe("");
    expect(forwardedRequestHeader(res, "x-tenant-id")).toBeNull();
  });

  test("las cookies que refresca updateSession viajan en la respuesta y al render", async () => {
    updateSession.mockImplementation(async (r: NextRequest) => {
      r.cookies.set("sb-auth", "nuevo");
      const res = NextResponse.next({ request: r });
      res.cookies.set("sb-auth", "nuevo");
      return res;
    });
    const res = await proxy(req("https://ong-a.miong.com.ar/admin", { cookie: "sb-auth=viejo" }));
    expect(res.cookies.get("sb-auth")?.value).toBe("nuevo");
    expect(forwardedRequestHeader(res, "cookie")).toContain("sb-auth=nuevo");
    expect(forwardedRequestHeader(res, "x-tenant-id")).toBe(TENANT_A);
  });

  test("Server Action (POST con header next-action) en /admin pasa por el proxy y queda firmada", async () => {
    const res = await proxy(req("https://ong-a.miong.com.ar/admin/leads", { "next-action": "abc123", "x-tenant-id": TENANT_B }, { method: "POST" }));
    expect(res.status).toBe(200);
    expect(readSignedTenant(forwardedHeaders(res), SECRET)).toEqual(A);
    expect(updateSession).toHaveBeenCalledTimes(1);
  });
});

describe("proxy: cabeceras de caché", () => {
  test("Cache-Control private, no-store en /admin y /login; Vary incluye Host en /", async () => {
    for (const p of ["/admin", "/admin/leads", "/login", "/recuperar", "/invitacion/tok", "/acceso-denegado"]) {
      const res = await proxy(req(`https://ong-a.miong.com.ar${p}`));
      expect(res.headers.get("cache-control"), p).toBe("private, no-store");
    }
    const home = await proxy(req("https://ong-a.miong.com.ar/"));
    expect(home.headers.get("vary") ?? "").toMatch(/\bHost\b/i);
    expect(home.headers.get("cache-control")).toBeNull();
  });

  test("cada ruta de primer nivel de src/app está clasificada: privada (no-store) o pública (Vary: Host)", async () => {
    const appDir = path.join(process.cwd(), "src/app");
    const dirs = (d: string) => fs.readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
    const PRIVATE = new Set(["admin", "plataforma", "login", "recuperar", "invitacion", "acceso-denegado", "paciente"]);
    const NOT_PROXIED_OR_DEV = new Set(["api", "ui-mobile"]); // api: cron/webhooks/badges sin Host; ui-mobile: galería de desarrollo
    const groups = dirs(appDir).filter((n) => n.startsWith("("));
    const publicRoutes = groups.flatMap((g) => dirs(path.join(appDir, g)));
    const privateRoutes = dirs(appDir).filter((n) => !n.startsWith("(") && !n.startsWith(".") && !NOT_PROXIED_OR_DEV.has(n)); // `.well-known`: metadatos públicos de OAuth (Vary: Host)
    // una ruta nueva de primer nivel fuera de (public) tiene que declararse privada acá y en el proxy
    expect(privateRoutes.sort()).toEqual([...PRIVATE].sort());
    for (const r of privateRoutes) {
      const host = r === "plataforma" ? "app.miong.com.ar" : "ong-a.miong.com.ar";
      const res = await proxy(req(`https://${host}/${r}`));
      expect(res.headers.get("cache-control"), r).toBe("private, no-store");
    }
    for (const r of publicRoutes) {
      const res = await proxy(req(`https://ong-a.miong.com.ar/${r}`));
      expect(res.headers.get("vary") ?? "", r).toMatch(/\bHost\b/i);
      expect(res.headers.get("cache-control"), r).toBeNull();
    }
  });

  test("Vary: Host se agrega sin pisar el Vary que ya traía la respuesta", async () => {
    updateSession.mockImplementation(async () => {
      const r = NextResponse.next();
      r.headers.set("Vary", "Accept-Encoding");
      return r;
    });
    const res = await proxy(req("https://ong-a.miong.com.ar/turnos"));
    const vary = (res.headers.get("vary") ?? "").toLowerCase();
    expect(vary).toContain("accept-encoding");
    expect(vary).toContain("host");
  });

  test("host de plataforma: todo es privado", async () => {
    for (const p of ["/", "/plataforma", "/plataforma/login"]) {
      const res = await proxy(req(`https://app.miong.com.ar${p}`));
      expect(res.headers.get("cache-control"), p).toBe("private, no-store");
    }
  });

  test("las redirecciones de sesión en el panel también son privadas", async () => {
    updateSession.mockImplementation(async (r: NextRequest) => NextResponse.redirect(new URL("/login", r.url)));
    const res = await proxy(req("https://ong-a.miong.com.ar/admin"));
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });
});

describe("proxy: rutas técnicas y configuración", () => {
  test("/api/cron/x y /api/webhooks/meta: no resuelve Host pero sí borra x-tenant-*", async () => {
    for (const p of ["/api/cron/x", "/api/webhooks/meta"]) {
      const res = await proxy(req(`https://cualquiera.vercel.app${p}`, { "x-tenant-id": TENANT_B, "x-tenant-sig": "falsa" }));
      expect(res.status, p).toBe(200);
      expect(forwardedHeaderNames(res).some((n) => n.startsWith("x-tenant-")), p).toBe(false);
    }
    expect(resolveHost).not.toHaveBeenCalled();
    expect(updateSession).not.toHaveBeenCalled();
  });

  test("/api/cronjob (otro prefijo) sí resuelve Host", async () => {
    await proxy(req("https://desconocido.com/api/cronjob"));
    expect(resolveHost).toHaveBeenCalled();
  });

  test("sin TENANT_HEADER_SECRET → 503 sin cuerpo con datos", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubEnv("TENANT_HEADER_SECRET", "");
    const res = await proxy(req("https://ong-a.miong.com.ar/"));
    expect(res.status).toBe(503);
    const body = await res.text();
    expect(body).not.toMatch(/TENANT_HEADER_SECRET|secret|ong-a/i);
    expect(resolveHost).not.toHaveBeenCalled();
    expect(err).toHaveBeenCalledWith("[proxy] falta configuración de ruteo");
    err.mockRestore();
  });

  test("sin PLATFORM_HOST → 503", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubEnv("PLATFORM_HOST", "");
    const res = await proxy(req("https://ong-a.miong.com.ar/"));
    expect(res.status).toBe(503);
  });

  test("matcher negativo de proxy.md", () => {
    expect(config.matcher).toEqual(["/((?!_next/static|_next/image|favicon\\.ico$|sw\\.js$|offline\\.html$|landing/|miong/|tarjetas/|reprocann/).*)"]);
  });
});
