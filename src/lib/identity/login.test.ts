import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const T = "11111111-2222-4333-8444-555555555555";
const OTHER = "99999999-2222-4333-8444-555555555555";
const ALIAS = "u_aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee@t-111111112222.id.miong.invalid";
const DUMMY = "u_00000000-0000-4000-8000-000000000000@t-111111112222.id.miong.invalid";

const rpc = vi.fn();
const adminMaybeSingle = vi.fn();
const adminEq = vi.fn(() => ({ maybeSingle: adminMaybeSingle }));
const adminSelect = vi.fn(() => ({ eq: adminEq }));
const adminFrom = vi.fn(() => ({ select: adminSelect }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc, from: adminFrom }) }));

const signInWithPassword = vi.fn();
const signOut = vi.fn();
const maybeSingle = vi.fn();
const eq = vi.fn(() => ({ maybeSingle }));
const select = vi.fn(() => ({ eq }));
const from = vi.fn(() => ({ select }));
vi.mock("@/lib/supabase/server", () => ({
  createServerClient: async () => ({ auth: { signInWithPassword, signOut }, from }),
}));

const checkThrottle = vi.fn();
const recordFailure = vi.fn();
const recordSuccess = vi.fn();
vi.mock("./throttle", () => ({
  checkThrottle: (...a: unknown[]) => checkThrottle(...a),
  recordFailure: (...a: unknown[]) => recordFailure(...a),
  recordSuccess: (...a: unknown[]) => recordSuccess(...a),
}));

const resolveRequestTenant = vi.fn();
vi.mock("@/lib/tenant/resolve", () => ({ resolveRequestTenant: () => resolveRequestTenant() }));

import { authenticate, clientIp, failTiming } from "./login";

const realSleep = failTiming.sleep;

function okSignIn(tenantId: string = T) {
  signInWithPassword.mockResolvedValue({
    data: { user: { id: "uid-1", app_metadata: { tenant_id: tenantId } }, session: {} },
    error: null,
  });
}

describe("authenticate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resolveRequestTenant.mockResolvedValue({ id: T, slug: "tgg", name: "TGG" });
    checkThrottle.mockResolvedValue({ allowed: true });
    rpc.mockResolvedValue({ data: ALIAS, error: null });
    maybeSingle.mockResolvedValue({ data: { active: true }, error: null });
    signOut.mockResolvedValue({ error: null });
    vi.spyOn(console, "error").mockImplementation(() => {});
    // el relleno de tiempo se prueba aparte (describe "tiempo mínimo en fallos")
    vi.spyOn(failTiming, "sleep").mockResolvedValue(undefined);
    vi.spyOn(failTiming, "jitter").mockReturnValue(0);
  });

  it("login OK: usa el alias, verifica la ONG y registra éxito", async () => {
    okSignIn();
    await expect(authenticate({ email: "a@b.com", password: "pw", ip: "1.2.3.4" })).resolves.toEqual({ ok: true });
    expect(rpc).toHaveBeenCalledWith("tenant_user_for_login", { p_tenant: T, p_email: "a@b.com" });
    expect(signInWithPassword).toHaveBeenCalledWith({ email: ALIAS, password: "pw" });
    expect(recordSuccess).toHaveBeenCalledWith(T, "a@b.com", "1.2.3.4");
    expect(recordFailure).not.toHaveBeenCalled();
    expect(signOut).not.toHaveBeenCalled();
  });

  it("normaliza mayúsculas y espacios del email", async () => {
    okSignIn();
    await authenticate({ email: "  A@B.Com ", password: "pw", ip: "1.2.3.4" });
    expect(checkThrottle).toHaveBeenCalledWith(T, "a@b.com", "1.2.3.4");
    expect(rpc).toHaveBeenCalledWith("tenant_user_for_login", { p_tenant: T, p_email: "a@b.com" });
  });

  it("email desconocido y contraseña mala devuelven lo mismo; el desconocido igual intenta contra un alias ficticio", async () => {
    signInWithPassword.mockResolvedValue({ data: { user: null, session: null }, error: { message: "Invalid login credentials" } });
    const bad = await authenticate({ email: "a@b.com", password: "mala", ip: "1.2.3.4" });

    rpc.mockResolvedValue({ data: null, error: null });
    const unknown = await authenticate({ email: "nadie@b.com", password: "pw", ip: "1.2.3.4" });

    expect(bad).toEqual({ ok: false, error: "credenciales" });
    expect(unknown).toEqual(bad);
    expect(signInWithPassword).toHaveBeenCalledTimes(2);
    expect(signInWithPassword).toHaveBeenLastCalledWith({ email: DUMMY, password: "pw" });
    expect(recordFailure).toHaveBeenCalledTimes(2);
  });

  it("email desconocido con login 'exitoso' contra el alias ficticio igual devuelve credenciales", async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    okSignIn();
    await expect(authenticate({ email: "nadie@b.com", password: "pw", ip: "1.2.3.4" })).resolves.toEqual({
      ok: false,
      error: "credenciales",
    });
  });

  it("email con formato inválido: no consulta alias, intenta el ficticio y devuelve credenciales", async () => {
    signInWithPassword.mockResolvedValue({ data: { user: null, session: null }, error: { message: "x" } });
    await expect(authenticate({ email: "no-es-email", password: "pw", ip: "1.2.3.4" })).resolves.toEqual({
      ok: false,
      error: "credenciales",
    });
    expect(rpc).not.toHaveBeenCalled();
    expect(signInWithPassword).toHaveBeenCalledWith({ email: DUMMY, password: "pw" });
  });

  it("error de la base al buscar el alias se trata como desconocido", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "boom" } });
    signInWithPassword.mockResolvedValue({ data: { user: null, session: null }, error: { message: "x" } });
    await expect(authenticate({ email: "a@b.com", password: "pw", ip: "1.2.3.4" })).resolves.toEqual({
      ok: false,
      error: "credenciales",
    });
    expect(signInWithPassword).toHaveBeenCalledWith({ email: DUMMY, password: "pw" });
  });

  it("sesión de otra ONG: cierra la sesión y devuelve credenciales (cuenta como fallo)", async () => {
    okSignIn(OTHER);
    await expect(authenticate({ email: "a@b.com", password: "pw", ip: "1.2.3.4" })).resolves.toEqual({
      ok: false,
      error: "credenciales",
    });
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(recordFailure).toHaveBeenCalledWith(T, "a@b.com", "1.2.3.4");
    expect(recordSuccess).not.toHaveBeenCalled();
  });

  it("sin tenant_id en app_metadata: cierra la sesión", async () => {
    signInWithPassword.mockResolvedValue({ data: { user: { id: "uid-1", app_metadata: {} }, session: {} }, error: null });
    const r = await authenticate({ email: "a@b.com", password: "pw", ip: "1.2.3.4" });
    expect(r).toEqual({ ok: false, error: "credenciales" });
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("perfil inactivo o ausente: cierra la sesión y devuelve credenciales", async () => {
    okSignIn();
    maybeSingle.mockResolvedValueOnce({ data: { active: false }, error: null });
    const r1 = await authenticate({ email: "a@b.com", password: "pw", ip: "1.2.3.4" });
    maybeSingle.mockResolvedValueOnce({ data: null, error: null });
    const r2 = await authenticate({ email: "a@b.com", password: "pw", ip: "1.2.3.4" });
    expect(r1).toEqual({ ok: false, error: "credenciales" });
    expect(r2).toEqual(r1);
    expect(from).toHaveBeenCalledWith("profiles");
    expect(eq).toHaveBeenCalledWith("id", "uid-1");
    expect(signOut).toHaveBeenCalledTimes(2);
    expect(recordFailure).toHaveBeenCalledTimes(2);
  });

  it("checkThrottle (mock) dice bloqueado: devuelve bloqueado sin intentar el login", async () => {
    checkThrottle.mockResolvedValue({ allowed: false, retryAfterSec: 900 });
    await expect(authenticate({ email: "a@b.com", password: "pw", ip: "1.2.3.4" })).resolves.toEqual({
      ok: false,
      error: "bloqueado",
      retryAfterSec: 900,
    });
    expect(signInWithPassword).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("tenantId explícito no resuelve la ONG de la request", async () => {
    okSignIn(OTHER);
    await expect(authenticate({ email: "a@b.com", password: "pw", ip: "1.2.3.4", tenantId: OTHER })).resolves.toEqual({
      ok: true,
    });
    expect(resolveRequestTenant).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledWith("tenant_user_for_login", { p_tenant: OTHER, p_email: "a@b.com" });
  });

  it("nunca loguea el alias ni el email", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "boom" } });
    signInWithPassword.mockResolvedValue({ data: { user: null, session: null }, error: { message: "x" } });
    await authenticate({ email: "a@b.com", password: "pw", ip: "1.2.3.4" });
    okSignIn(OTHER);
    rpc.mockResolvedValue({ data: ALIAS, error: null });
    await authenticate({ email: "a@b.com", password: "pw", ip: "1.2.3.4" });
    const logged = JSON.stringify((console.error as unknown as { mock: { calls: unknown[] } }).mock.calls);
    expect(logged).not.toContain("miong.invalid");
    expect(logged).not.toContain("a@b.com");
  });
});

describe("authenticate: tenant _platform (superadmin)", () => {
  const P = "00000000-0000-4000-8000-0000000000ff";
  const input = { email: "root@b.com", password: "pw", ip: "1.2.3.4", tenantId: P };

  beforeEach(() => {
    vi.clearAllMocks();
    checkThrottle.mockResolvedValue({ allowed: true });
    rpc.mockResolvedValue({ data: ALIAS, error: null });
    signOut.mockResolvedValue({ error: null });
    adminMaybeSingle.mockResolvedValue({ data: { role: "owner" }, error: null });
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(failTiming, "sleep").mockResolvedValue(undefined);
    vi.spyOn(failTiming, "jitter").mockReturnValue(0);
  });

  it("con fila en platform_admins entra sin mirar profiles (el superadmin no tiene perfil)", async () => {
    okSignIn(P);
    await expect(authenticate(input)).resolves.toEqual({ ok: true });
    expect(adminFrom).toHaveBeenCalledWith("platform_admins");
    expect(adminEq).toHaveBeenCalledWith("auth_user_id", "uid-1");
    expect(from).not.toHaveBeenCalled();
    expect(checkThrottle).toHaveBeenCalledWith(P, "root@b.com", "1.2.3.4");
    expect(recordSuccess).toHaveBeenCalledWith(P, "root@b.com", "1.2.3.4");
  });

  it("sin fila en platform_admins: cierra la sesión y devuelve credenciales", async () => {
    okSignIn(P);
    adminMaybeSingle.mockResolvedValue({ data: null, error: null });
    await expect(authenticate(input)).resolves.toEqual({ ok: false, error: "credenciales" });
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(recordFailure).toHaveBeenCalledWith(P, "root@b.com", "1.2.3.4");
  });

  it("error al consultar platform_admins: cierra la sesión y devuelve credenciales", async () => {
    okSignIn(P);
    adminMaybeSingle.mockResolvedValue({ data: null, error: { code: "XX000" } });
    await expect(authenticate(input)).resolves.toEqual({ ok: false, error: "credenciales" });
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("un usuario de una ONG no entra por el login de plataforma (su JWT no es de _platform)", async () => {
    okSignIn(T);
    await expect(authenticate(input)).resolves.toEqual({ ok: false, error: "credenciales" });
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(adminFrom).not.toHaveBeenCalled();
  });

  it("el login de una ONG no consulta platform_admins", async () => {
    okSignIn(T);
    maybeSingle.mockResolvedValue({ data: { active: true }, error: null });
    await expect(authenticate({ ...input, tenantId: T })).resolves.toEqual({ ok: true });
    expect(adminFrom).not.toHaveBeenCalled();
  });
});

describe("authenticate: cierre de sesión", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resolveRequestTenant.mockResolvedValue({ id: T, slug: "tgg", name: "TGG" });
    checkThrottle.mockResolvedValue({ allowed: true });
    rpc.mockResolvedValue({ data: ALIAS, error: null });
    maybeSingle.mockResolvedValue({ data: { active: true }, error: null });
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(failTiming, "sleep").mockResolvedValue(undefined);
    vi.spyOn(failTiming, "jitter").mockReturnValue(0);
  });

  it("usa signOut con scope local (borra la sesión antes del request de red)", async () => {
    okSignIn(OTHER);
    signOut.mockResolvedValue({ error: null });
    await authenticate({ email: "a@b.com", password: "pw", ip: "1.2.3.4" });
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("signOut devuelve {error}: igual responde credenciales", async () => {
    okSignIn(OTHER);
    signOut.mockResolvedValue({ error: { message: "503" } });
    await expect(authenticate({ email: "a@b.com", password: "pw", ip: "1.2.3.4" })).resolves.toEqual({
      ok: false,
      error: "credenciales",
    });
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("signOut lanza: igual responde credenciales y registra el fallo", async () => {
    okSignIn();
    maybeSingle.mockResolvedValue({ data: { active: false }, error: null });
    signOut.mockRejectedValue(new Error("red"));
    await expect(authenticate({ email: "a@b.com", password: "pw", ip: "1.2.3.4" })).resolves.toEqual({
      ok: false,
      error: "credenciales",
    });
    expect(recordFailure).toHaveBeenCalled();
  });

  it("error después de un signIn OK (consulta de perfil lanza): cierra la sesión y relanza", async () => {
    okSignIn();
    signOut.mockResolvedValue({ error: null });
    maybeSingle.mockRejectedValue(new Error("boom"));
    await expect(authenticate({ email: "a@b.com", password: "pw", ip: "1.2.3.4" })).rejects.toThrow("boom");
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(recordSuccess).not.toHaveBeenCalled();
  });
});

describe("authenticate: tiempo mínimo en fallos", () => {
  const input = { email: "a@b.com", password: "pw", ip: "1.2.3.4" };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    resolveRequestTenant.mockResolvedValue({ id: T, slug: "tgg", name: "TGG" });
    checkThrottle.mockResolvedValue({ allowed: true });
    rpc.mockResolvedValue({ data: ALIAS, error: null });
    maybeSingle.mockResolvedValue({ data: { active: true }, error: null });
    signOut.mockResolvedValue({ error: null });
    signInWithPassword.mockResolvedValue({ data: { user: null, session: null }, error: { message: "x" } });
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(failTiming, "sleep").mockImplementation(realSleep);
    vi.spyOn(failTiming, "jitter").mockReturnValue(0);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** Lanza sin await y devuelve si terminó tras avanzar `ms` del reloj falso. */
  async function settledAfter(run: () => Promise<unknown>, ms: number[]) {
    let done = false;
    run().then(
      () => (done = true),
      () => (done = true),
    );
    const out: boolean[] = [];
    for (const step of ms) {
      await vi.advanceTimersByTimeAsync(step);
      out.push(done);
    }
    return out;
  }

  const cases: [string, () => void, Partial<typeof input>?][] = [
    ["contraseña mala", () => {}],
    ["email inexistente", () => rpc.mockResolvedValue({ data: null, error: null }), { email: "nadie@b.com" }],
    ["email mal formado", () => {}, { email: "no-es-email" }],
    ["bloqueado por throttle", () => checkThrottle.mockResolvedValue({ allowed: false, retryAfterSec: 900 })],
    ["sesión de otra ONG", () => okSignIn(OTHER)],
    [
      "perfil inactivo",
      () => {
        okSignIn();
        maybeSingle.mockResolvedValue({ data: { active: false }, error: null });
      },
    ],
    ["RPC de alias lanza", () => rpc.mockRejectedValue(new Error("boom"))],
  ];

  for (const [name, setup, over] of cases) {
    it(`${name}: no resuelve antes de 300 ms`, async () => {
      setup();
      expect(await settledAfter(() => authenticate({ ...input, ...over }), [299, 1])).toEqual([false, true]);
    });
  }

  it("resolveRequestTenant lanza: rechaza, pero recién a los 300 ms", async () => {
    resolveRequestTenant.mockRejectedValue(new Error("sin ONG"));
    let rejected = false;
    const p = authenticate(input).catch(() => (rejected = true));
    await vi.advanceTimersByTimeAsync(299);
    expect(rejected).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await p;
    expect(rejected).toBe(true);
  });

  it("con jitter 50 espera al menos 350 ms", async () => {
    vi.mocked(failTiming.jitter).mockReturnValue(50);
    expect(await settledAfter(() => authenticate(input), [349, 1])).toEqual([false, true]);
  });

  it("el éxito no se rellena", async () => {
    okSignIn();
    expect(await settledAfter(() => authenticate(input), [0])).toEqual([true]);
    expect(failTiming.sleep).not.toHaveBeenCalled();
  });
});

describe("clientIp", () => {
  const h = (o: Record<string, string>) => new Headers(o);

  it("x-forwarded-for: primer valor, recortado y sin zone id", () => {
    expect(clientIp(h({ "x-forwarded-for": " 1.2.3.4 , 10.0.0.1" }))).toBe("1.2.3.4");
    expect(clientIp(h({ "x-forwarded-for": "fe80::1%eth0, 1.1.1.1" }))).toBe("fe80::1");
    expect(clientIp(h({ "x-forwarded-for": "2001:db8::1" }))).toBe("2001:db8::1");
  });

  it("prefiere x-vercel-forwarded-for y después x-real-ip", () => {
    const all = { "x-vercel-forwarded-for": "9.9.9.9", "x-real-ip": "8.8.8.8", "x-forwarded-for": "1.2.3.4" };
    expect(clientIp(h(all))).toBe("9.9.9.9");
    expect(clientIp(h({ "x-real-ip": "8.8.8.8", "x-forwarded-for": "1.2.3.4" }))).toBe("8.8.8.8");
  });

  it("null si falta, está vacío o no es una IP válida", () => {
    expect(clientIp(h({}))).toBeNull();
    expect(clientIp(h({ "x-forwarded-for": "" }))).toBeNull();
    expect(clientIp(h({ "x-forwarded-for": " , 1.2.3.4" }))).toBeNull();
    expect(clientIp(h({ "x-forwarded-for": "no-es-ip" }))).toBeNull();
    expect(clientIp(h({ "x-real-ip": "1.2.3.4; drop" }))).toBeNull();
  });
});
