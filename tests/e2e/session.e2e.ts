import { beforeAll, describe, expect, it } from "vitest";
import { seedEmail } from "../../supabase/tests/isolation/fixtures";
import { clearsCookie, dbFingerprint, expiredSessionCookie, get, hdr, loginCookies, noStore, type Res } from "./helpers";
import { EMAIL, HOSTS, MARK, PLATFORM_USER_EMAIL } from "./markers";

type Login = Awaited<ReturnType<typeof loginCookies>>;
let a: Login;
let b: Login;
let platform: Login;

const noData = (r: Res) => ![MARK.A, MARK.B, EMAIL.A, EMAIL.B, "presidente A", "presidente B", seedEmail("A", "presidente"), seedEmail("B", "presidente")].some((s) => r.body.includes(s));
const sessionCleared = (r: Res) => r.setCookies.some((c) => /^sb-[^=]*-auth-token/.test(c) && clearsCookie(c));
const noDomain = (r: Res) => r.setCookies.every((c) => !/;\s*domain=/i.test(c));

beforeAll(async () => {
  a = await loginCookies(seedEmail("A", "presidente"));
  b = await loginCookies(seedEmail("B", "presidente"));
  platform = await loginCookies(PLATFORM_USER_EMAIL);
});

describe("(4) sesión entre ONG", () => {
  it("control: la sesión de A en su host entra a /admin (200) y no se borra", async () => {
    const r = await get(HOSTS.A, "/admin", { cookie: a.header });
    expect(r.status).toBe(200);
    expect(sessionCleared(r)).toBe(false);
    expect(noStore(r)).toBe(true);
    const rb = await get(HOSTS.B, "/admin", { cookie: b.header });
    expect(rb.status).toBe(200);
  });

  it("cookie de A en ong-b.localhost/admin → 307 a /login, Set-Cookie que borra la sesión, sin datos de A ni B", async () => {
    for (const p of ["/admin", "/admin/socios", "/", "/catalogo"]) {
      const r = await get(HOSTS.B, p, { cookie: a.header });
      expect(r.status, p).toBe(307);
      expect(hdr(r, "location"), p).toMatch(/\/login$/);
      expect(sessionCleared(r), `${p} debe borrar la sesión`).toBe(true);
      expect(noData(r), p).toBe(true);
      expect(noDomain(r)).toBe(true);
      expect(noStore(r), p).toBe(p.startsWith("/admin"));
    }
  });
  it("y al revés: cookie de B en el host de A", async () => {
    const r = await get(HOSTS.A, "/admin", { cookie: b.header });
    expect(r.status).toBe(307);
    expect(hdr(r, "location")).toMatch(/\/login$/);
    expect(sessionCleared(r)).toBe(true);
    expect(noData(r)).toBe(true);
  });
  it("cookie de A en un dominio propio de B / ONG C suspendida: nada", async () => {
    expect((await get(HOSTS.C, "/admin", { cookie: a.header })).status).toBe(503); // suspendida: página genérica, sin sesión ni datos
    expect((await get(HOSTS.customPending, "/admin", { cookie: a.header })).status).toBe(404);
  });
  it("cookie de A en el host de plataforma → denegada (a /plataforma/login) y borrada", async () => {
    for (const p of ["/plataforma", "/"]) {
      const r = await get(HOSTS.platform, p, { cookie: a.header });
      expect(r.status, p).toBe(307);
      expect(hdr(r, "location"), p).toMatch(/\/plataforma\/login$/);
      expect(sessionCleared(r), p).toBe(true);
      expect(noData(r)).toBe(true);
    }
  });
  it("sesión `_platform` en host de ONG → denegada y borrada, sin datos", async () => {
    for (const h of [HOSTS.A, HOSTS.B]) {
      const r = await get(h, "/admin", { cookie: platform.header });
      expect(r.status, h).toBe(307);
      expect(hdr(r, "location")).toMatch(/\/login$/);
      expect(sessionCleared(r), h).toBe(true);
      expect(noData(r)).toBe(true);
    }
  });
  it("sesión de `_platform` en SU host no se borra (control); sin ser superadmin no ve nada de ONG", async () => {
    const r = await get(HOSTS.platform, "/plataforma", { cookie: platform.header });
    expect(sessionCleared(r)).toBe(false);
    expect(noData(r)).toBe(true);
  });
  it("Server Action del panel de B con la cookie de A → redirect a /login, sin efectos en A ni B", async () => {
    const tables = ["profiles", "business_settings", "leads", "lead_events", "conversations", "messages", "asociacion_borradores"];
    const before = await dbFingerprint(tables);
    for (const [host, path] of [[HOSTS.B, "/admin/ajustes"], [HOSTS.B, "/admin"], [HOSTS.B, "/admin/socios"]] as const) {
      const r = await get(host, path, {
        method: "POST",
        cookie: a.header,
        headers: { "Next-Action": "00".repeat(20), "Content-Type": "text/plain;charset=UTF-8", Accept: "text/x-component" },
        body: "[]",
      });
      expect(r.status, path).toBe(307);
      expect(hdr(r, "location")).toMatch(/\/login$/);
      expect(sessionCleared(r)).toBe(true);
      expect(noData(r)).toBe(true);
    }
    expect(await dbFingerprint(tables)).toEqual(before);
    // y B sigue siendo B: su perfil/ajustes intactos
    expect((await get(HOSTS.B, "/admin", { cookie: b.header })).status).toBe(200);
  });
});

describe("(4b) cookies sin Domain", () => {
  it("las cookies de login (@supabase/ssr con las opciones de la app) no llevan Domain", () => {
    for (const c of [...a.cookies, ...b.cookies, ...platform.cookies]) {
      expect(c.options.domain, c.name).toBeUndefined();
      expect(c.options.path).toBe("/");
      expect(c.options.sameSite).toBe("lax");
    }
  });
  it("refresh real: sesión vencida en el host de A → el proxy renueva con Set-Cookie sin Domain (y sin borrar)", async () => {
    const fresh = await loginCookies(seedEmail("A", "administracion"));
    const r = await get(HOSTS.A, "/admin", { cookie: expiredSessionCookie(fresh.cookies) });
    expect(sessionCleared(r)).toBe(false);
    const auth = r.setCookies.filter((c) => /^sb-[^=]*-auth-token/.test(c));
    expect(auth.length, "debe emitir la sesión refrescada").toBeGreaterThan(0);
    expect(noDomain(r)).toBe(true);
    expect(auth.every((c) => /;\s*path=\//i.test(c) && /samesite=lax/i.test(c))).toBe(true);
  });
  it("ninguna respuesta de este E2E puso Domain= (cualquier host, con o sin sesión)", async () => {
    const cases: [string, string, string | undefined][] = [
      [HOSTS.A, "/", undefined], [HOSTS.A, "/admin", undefined], [HOSTS.B, "/admin", a.header], [HOSTS.platform, "/plataforma", a.header],
      [HOSTS.A, "/login", b.header], [HOSTS.A, "/admin", platform.header],
    ];
    for (const [h, p, c] of cases) expect(noDomain(await get(h, p, { cookie: c })), `${h}${p}`).toBe(true);
  });
});
