import { beforeEach, describe, expect, it, vi } from "vitest";
import { hashToken } from "../identity/tokens";
import { assertLocalSupabaseUrl, createPlatformAdmin, inviteBaseUrl, parseAdminArgs } from "./create-admin";

const P = "00000000-0000-4000-8000-0000000000ff";

type Row = Record<string, unknown>;
let tables: Record<string, Row[]>;
let failInsert: string | null;
const createUser = vi.fn();
const deleteUser = vi.fn();

/** Cliente admin mínimo: auth.admin.createUser/deleteUser y from(t).select/eq/maybeSingle/insert. */
function fakeDb() {
  return {
    auth: { admin: { createUser, deleteUser } },
    from: (name: string) => {
      const filters: ((r: Row) => boolean)[] = [];
      const b = {
        select: () => b,
        eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), b),
        maybeSingle: async () => ({ data: (tables[name] ?? []).find((r) => filters.every((f) => f(r))) ?? null, error: null }),
        insert: async (row: Row) => {
          if (failInsert === name) return { error: { code: "XX000" } };
          (tables[name] ??= []).push(row);
          return { error: null };
        },
      };
      return b;
    },
  };
}

describe("createPlatformAdmin", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    tables = {};
    failInsert = null;
    createUser.mockImplementation(async (attrs: Row) => ({ data: { user: { id: "u-root", ...attrs } }, error: null }));
    deleteUser.mockResolvedValue({ error: null });
  });

  const run = (email = "Root@Ejemplo.com", role = "owner") =>
    // @ts-expect-error cliente falso con lo justo
    createPlatformAdmin(fakeDb(), { email, role, baseUrl: "http://localhost:3000" });

  it("crea el usuario con alias en _platform, su fila en tenant_users, platform_admins e invitación", async () => {
    const r = await run();
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const attrs = createUser.mock.calls[0][0];
    expect(attrs.email).toMatch(/^u_[0-9a-f-]{36}@t-000000000000\.id\.miong\.invalid$/);
    expect(attrs.app_metadata).toEqual({ tenant_id: P });
    expect(attrs.email_confirm).toBe(true);
    expect(tables.tenant_users).toEqual([{ auth_user_id: "u-root", tenant_id: P, login_email: "root@ejemplo.com", alias_email: attrs.email }]);
    expect(tables.platform_admins).toEqual([{ auth_user_id: "u-root", role: "owner" }]);
    const invite = tables.password_resets[0];
    expect(invite).toMatchObject({ tenant_id: P, auth_user_id: "u-root", kind: "invite" });
    const token = r.inviteLink.match(/^http:\/\/localhost:3000\/plataforma\/invitacion\/([A-Za-z0-9_-]{43})$/)![1];
    expect(invite.token_hash).toBe(hashToken(token));
  });

  it("rol inválido o email inválido (o alias): no crea nada", async () => {
    expect(await run("root@ejemplo.com", "god")).toEqual({ ok: false, error: "rol_invalido" });
    expect(await run("no-es-email")).toEqual({ ok: false, error: "email_invalido" });
    expect(await run("u_00000000-0000-4000-8000-000000000000@t-000000000000.id.miong.invalid")).toEqual({ ok: false, error: "email_invalido" });
    expect(createUser).not.toHaveBeenCalled();
  });

  it("si el email ya es superadmin: ya_existe, sin crear otro usuario", async () => {
    tables.tenant_users = [{ auth_user_id: "x", tenant_id: P, login_email: "root@ejemplo.com" }];
    expect(await run()).toEqual({ ok: false, error: "ya_existe" });
    expect(createUser).not.toHaveBeenCalled();
  });

  it.each(["tenant_users", "platform_admins", "password_resets"])("si falla el insert en %s, borra el usuario de Auth", async (t) => {
    failInsert = t;
    expect(await run()).toEqual({ ok: false, error: "error" });
    expect(deleteUser).toHaveBeenCalledWith("u-root");
  });
});

describe("assertLocalSupabaseUrl", () => {
  it.each(["http://127.0.0.1:54321", "http://localhost:54321", "http://[::1]:54321"])("acepta %s", (url) => {
    expect(() => assertLocalSupabaseUrl(url, false)).not.toThrow();
  });

  it.each(["https://abc.supabase.co", "http://localhost.evil.com:54321", "http://127.0.0.1.nip.io", "no-es-url", ""])(
    "rechaza %s sin --yes-hosted",
    (url) => {
      expect(() => assertLocalSupabaseUrl(url, false)).toThrow();
    },
  );

  it("con --yes-hosted acepta una URL hospedada (https)", () => {
    expect(() => assertLocalSupabaseUrl("https://abc.supabase.co", true)).not.toThrow();
  });
});

describe("inviteBaseUrl (host de plataforma, nunca SITE_URL)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    tables = {};
    failInsert = null;
    createUser.mockImplementation(async (attrs: Row) => ({ data: { user: { id: "u-root", ...attrs } }, error: null }));
  });

  it("local: http://<PLATFORM_HOST>:3000 o, si falta, http://app.localhost:3000", () => {
    expect(inviteBaseUrl("app.localhost", false)).toBe("http://app.localhost:3000");
    expect(inviteBaseUrl(undefined, false)).toBe("http://app.localhost:3000");
    expect(inviteBaseUrl("  ", false)).toBe("http://app.localhost:3000");
  });

  it("con --yes-hosted exige un PLATFORM_HOST público y devuelve https", () => {
    expect(() => inviteBaseUrl(undefined, true)).toThrow();
    expect(() => inviteBaseUrl("", true)).toThrow();
    expect(() => inviteBaseUrl("app.localhost", true)).toThrow();
    expect(() => inviteBaseUrl("localhost", true)).toThrow();
    expect(() => inviteBaseUrl("https://app.miong.com.ar/x", true)).toThrow();
    expect(inviteBaseUrl("App.MiONG.com.ar", true)).toBe("https://app.miong.com.ar");
  });

  it("invitación del superadmin apunta a https://<PLATFORM_HOST>/plataforma/invitacion/<token>", async () => {
    const baseUrl = inviteBaseUrl("app.miong.com.ar", true);
    // @ts-expect-error cliente falso con lo justo
    const r = await createPlatformAdmin(fakeDb(), { email: "root@ejemplo.com", role: "owner", baseUrl });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const m = r.inviteLink.match(/^https:\/\/app\.miong\.com\.ar\/plataforma\/invitacion\/([A-Za-z0-9_-]{43})$/);
    expect(m).not.toBeNull();
    expect(tables.password_resets[0].token_hash).toBe(hashToken(m![1]));
    expect(tables.password_resets[0].tenant_id).toBe(P);
  });
});

describe("parseAdminArgs", () => {
  it("corrida local: email y rol, sin banderas", () => {
    expect(parseAdminArgs(["ana@x.com", "owner"])).toEqual({ email: "ana@x.com", role: "owner", yesHosted: false });
  });
  it("hospedado: --yes-hosted y --target-host con su valor (el host no se toma como email ni rol)", () => {
    expect(parseAdminArgs(["ana@x.com", "support", "--yes-hosted", "--target-host", "abc.supabase.co"])).toEqual({ email: "ana@x.com", role: "support", yesHosted: true });
    expect(parseAdminArgs(["--target-host", "abc.supabase.co", "ana@x.com", "readonly", "--yes-hosted"])).toMatchObject({ email: "ana@x.com", role: "readonly" });
  });
  it("faltan argumentos", () => {
    expect(parseAdminArgs([])).toMatchObject({ email: undefined, role: undefined });
    expect(parseAdminArgs(["ana@x.com"])).toMatchObject({ email: "ana@x.com", role: undefined });
    expect(parseAdminArgs(["ana@x.com", "--target-host", "abc.supabase.co"])).toMatchObject({ role: undefined });
  });
});
