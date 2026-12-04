import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const T = "11111111-2222-4333-8444-555555555555";
const OTHER = "99999999-2222-4333-8444-555555555555";
const ALIAS = "u_aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee@t-111111112222.id.miong.invalid";
const DUMMY = "u_00000000-0000-4000-8000-000000000000@t-111111112222.id.miong.invalid";

const rpc = vi.fn();
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc }) }));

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

import { authenticate, ipFromForwardedFor } from "./login";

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
    expect(signOut).toHaveBeenCalled();
    expect(recordFailure).toHaveBeenCalledWith(T, "a@b.com", "1.2.3.4");
    expect(recordSuccess).not.toHaveBeenCalled();
  });

  it("sin tenant_id en app_metadata: cierra la sesión", async () => {
    signInWithPassword.mockResolvedValue({ data: { user: { id: "uid-1", app_metadata: {} }, session: {} }, error: null });
    const r = await authenticate({ email: "a@b.com", password: "pw", ip: "1.2.3.4" });
    expect(r).toEqual({ ok: false, error: "credenciales" });
    expect(signOut).toHaveBeenCalled();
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

  it("bloqueado por throttle (5 fallos): no intenta el login", async () => {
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

describe("ipFromForwardedFor", () => {
  it("toma el primer valor, recorta y quita el zone id", () => {
    expect(ipFromForwardedFor(" 1.2.3.4 , 10.0.0.1")).toBe("1.2.3.4");
    expect(ipFromForwardedFor("fe80::1%eth0, 1.1.1.1")).toBe("fe80::1");
    expect(ipFromForwardedFor("2001:db8::1")).toBe("2001:db8::1");
  });

  it("null si falta o está vacío", () => {
    expect(ipFromForwardedFor(null)).toBeNull();
    expect(ipFromForwardedFor("")).toBeNull();
    expect(ipFromForwardedFor(" , 1.2.3.4")).toBeNull();
  });
});
