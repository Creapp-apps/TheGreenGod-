import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

// Base en memoria con lo que usa reset.ts del cliente admin: auth.admin (getUserById, updateUserById) y tablas
// con eq/is/gt/neq, insert/update/delete. El throttle y el mailer se mockean.

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ALIAS_ANA = "u_11111111-1111-4111-8111-111111111111@t-aaaaaaaaaaaa.id.miong.invalid";

type Row = Record<string, unknown>;
type AuthUser = { id: string; password: string; app_metadata: Row; banned_until?: string | null };

const h = vi.hoisted(() => ({
  users: [] as AuthUser[],
  tables: {} as Record<string, Row[]>,
  rowSeq: 0,
  sent: [] as { to: string; subject: string; text: string; html: string; fromName: string }[],
  mailOk: true,
  updateUserError: null as null | { message: string },
  failOp: new Set<string>(),
  allowed: true,
  checks: [] as unknown[][],
  hits: [] as unknown[][],
  /** Corre dentro de updateUserById, antes de que responda (la "ventana" entre gastar el token y Auth). */
  duringAuth: null as null | (() => Promise<unknown>),
  /** Corre una vez después de un update de password_resets que marca used_at. */
  afterUpdate: null as null | (() => unknown),
  /** ONG del pedido (la del Host firmado): getTenant() la devuelve; null = sin ONG firmada (lanza). */
  reqTenant: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" as string | null,
}));

vi.mock("@/lib/tenant/current", () => ({
  getTenant: async () => {
    if (!h.reqTenant) {
      const e = new Error("sin ONG firmada");
      e.name = "TenantResolutionError";
      throw e;
    }
    return { id: h.reqTenant, slug: "x", name: "X", host: "x.miong.com.ar" };
  },
}));

vi.mock("server-only", () => ({}));
// Los mails llevan el nombre visible de la marca (no tenants.name): acá, uno distinto por ONG.
vi.mock("@/lib/brand/branding", () => ({
  getBrandingForDocument: async (id: string) => ({ displayName: `Marca de ${id === "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" ? "ONG A" : "otra ONG"}` }),
}));
vi.mock("@/lib/mail/mailer", () => ({
  getMailer: () => ({
    send: async (m: (typeof h.sent)[number]) => {
      h.sent.push(m);
      return { ok: h.mailOk };
    },
  }),
}));
vi.mock("./throttle", () => ({
  checkThrottle: async (...a: unknown[]) => {
    h.checks.push(a);
    return h.allowed ? { allowed: true } : { allowed: false, retryAfterSec: 900 };
  },
  recordFailure: async (...a: unknown[]) => {
    h.hits.push(a);
  },
}));

const table = (name: string) => (h.tables[name] ??= []);

// Qué tablas se piden por getTenantDb(ONG) y cuáles por el cliente de plataforma.
const t = vi.hoisted(() => ({ via: false, tenantIds: [] as string[], tenantTables: [] as string[], platformTables: [] as string[] }));

vi.mock("@/lib/platform/db", () => ({
  createPlatformClient: () => ({
    auth: {
      admin: {
        getUserById: async (id: string) => {
          const user = h.users.find((u) => u.id === id);
          return user ? { data: { user }, error: null } : { data: { user: null }, error: { message: "User not found" } };
        },
        updateUserById: async (id: string, attrs: { password?: string }) => {
          if (h.duringAuth) await h.duringAuth();
          if (h.updateUserError) return { data: { user: null }, error: h.updateUserError };
          const user = h.users.find((u) => u.id === id);
          if (!user) return { data: { user: null }, error: { message: "User not found" } };
          if (attrs.password) user.password = attrs.password;
          return { data: { user }, error: null };
        },
      },
    },
    from: (name: string) => {
      (t.via ? t.tenantTables : t.platformTables).push(name);
      const filters: ((r: Row) => boolean)[] = [];
      let op: "select" | "insert" | "update" | "delete" = "select";
      let payload: Row | null = null;
      const b: Record<string, unknown> = {};
      const run = (): { data: unknown; error: unknown } => {
        if (h.failOp.has(`${name}.${op}`)) return { data: null, error: { code: "XX000", message: "boom" } };
        const rows = table(name);
        if (op === "insert") {
          const r = { id: `pr-${++h.rowSeq}`, used_at: null, ...payload! };
          rows.push(r);
          return { data: [r], error: null };
        }
        const hit = rows.filter((r) => filters.every((f) => f(r)));
        if (op === "update") {
          for (const r of hit) Object.assign(r, payload);
          if (name === "password_resets" && payload!.used_at && h.afterUpdate) {
            const fn = h.afterUpdate;
            h.afterUpdate = null;
            fn();
          }
          return { data: hit.map((r) => ({ ...r })), error: null };
        }
        if (op === "delete") {
          h.tables[name] = rows.filter((r) => !hit.includes(r));
          return { data: hit, error: null };
        }
        return { data: hit.map((r) => ({ ...r })), error: null };
      };
      b.select = () => b;
      b.eq = (c: string, v: unknown) => (filters.push((r) => r[c] === v), b);
      b.is = (c: string, v: unknown) => (filters.push((r) => (r[c] ?? null) === v), b);
      b.gt = (c: string, v: string) => (filters.push((r) => String(r[c]) > v), b);
      b.neq = (c: string, v: unknown) => (filters.push((r) => r[c] !== v), b);
      b.insert = (p: Row) => ((op = "insert"), (payload = p), b);
      b.update = (p: Row) => ((op = "update"), (payload = p), b);
      b.delete = () => ((op = "delete"), b);
      b.single = async () => {
        const r = run();
        const row = Array.isArray(r.data) ? (r.data[0] ?? null) : r.data;
        return { data: row, error: r.error ?? (row ? null : { code: "PGRST116", message: "no rows" }) };
      };
      b.maybeSingle = async () => {
        const r = run();
        return { data: Array.isArray(r.data) ? (r.data[0] ?? null) : r.data, error: r.error };
      };
      b.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(run()).then(res, rej);
      return b;
    },
  }),
}));

// getTenantDb: mismo simulador, pero anota la ONG y la tabla (profiles/doctors no pueden salir por el cliente de plataforma).
vi.mock("@/lib/tenant/db", async () => {
  const { createPlatformClient } = await import("@/lib/platform/db");
  return {
    getTenantDb: (tenantId: string) => {
      t.tenantIds.push(tenantId);
      return {
        tenantId,
        mode: "filter",
        from: (name: string) => {
          t.via = true;
          try {
            return createPlatformClient().from(name as never);
          } finally {
            t.via = false;
          }
        },
      };
    },
  };
});

import { failTiming } from "./timing";
import { hashToken, newToken } from "./tokens";
import { consumeToken, invitePath, linkBaseFor, platformLinkBase, requestLinkBase, requestReset } from "./reset";

const IP = "1.2.3.4";
const BASE = "https://ong-a.miong.com.ar";
const NEW_PW = "Una-Clave-Nueva-123";
const rows = (t: string) => h.tables[t] ?? [];
const resets = () => rows("password_resets");

/** Usuario activo de una ONG: Auth + tenant_users + perfil. */
function seedUser(id: string, tenantId: string, loginEmail: string) {
  h.users.push({ id, password: "vieja", app_metadata: { tenant_id: tenantId }, banned_until: null });
  table("tenant_users").push({ auth_user_id: id, tenant_id: tenantId, login_email: loginEmail, alias_email: ALIAS_ANA, disabled_at: null });
  table("profiles").push({ id, tenant_id: tenantId, active: true });
}

/** Token guardado (solo el hash), como lo deja issue/createToken. */
function seedToken(tenantId: string, userId: string, opts: { kind?: "invite" | "reset"; expiresInMs?: number; usedAt?: string } = {}) {
  const { token, hash } = newToken();
  table("password_resets").push({
    id: `seed-${++h.rowSeq}`,
    tenant_id: tenantId,
    auth_user_id: userId,
    kind: opts.kind ?? "reset",
    token_hash: hash,
    expires_at: new Date(Date.now() + (opts.expiresInMs ?? 3600_000)).toISOString(),
    used_at: opts.usedAt ?? null,
  });
  return token;
}

/** Token del último mail mandado (el enlace termina en /invitacion/<token>). */
const tokenFromMail = (i = h.sent.length - 1) => h.sent[i].text.match(/\/invitacion\/([A-Za-z0-9_-]+)/)![1];

beforeEach(() => {
  t.tenantIds = [];
  t.tenantTables = [];
  t.platformTables = [];
  h.users = [];
  h.tables = { tenants: [{ id: A, name: "ONG A" }, { id: B, name: "ONG B" }] };
  h.rowSeq = 0;
  h.sent = [];
  h.mailOk = true;
  h.updateUserError = null;
  h.failOp = new Set();
  h.allowed = true;
  h.checks = [];
  h.hits = [];
  h.duringAuth = null;
  h.afterUpdate = null;
  h.reqTenant = A;
  vi.stubEnv("SITE_URL", "https://ong.example/");
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(failTiming, "sleep").mockResolvedValue(undefined);
  vi.spyOn(failTiming, "jitter").mockReturnValue(0);
  seedUser("u-ana", A, "ana@club.com");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("requestReset", () => {
  test("usuario activo: guarda solo el hash (kind reset, 1 h) y manda el enlace al email real, nunca al alias", async () => {
    const before = Date.now();
    await expect(requestReset(A, " Ana@Club.com ", IP, BASE)).resolves.toBeUndefined();
    expect(h.sent).toHaveLength(1);
    expect(h.sent[0].to).toBe("ana@club.com");
    expect(h.sent[0].fromName).toBe("Marca de ONG A");
    expect(JSON.stringify(h.sent[0])).not.toContain("miong.invalid");
    const token = tokenFromMail();
    expect(h.sent[0].text).toContain(`${BASE}/invitacion/${token}`);
    expect(resets()).toHaveLength(1);
    const r = resets()[0];
    expect(r).toMatchObject({ tenant_id: A, auth_user_id: "u-ana", kind: "reset", used_at: null });
    expect(r.token_hash).toBe(hashToken(token));
    expect(r.token_hash).not.toBe(token);
    const exp = new Date(String(r.expires_at)).getTime();
    expect(exp - before).toBeGreaterThanOrEqual(3600_000 - 1000);
    expect(exp - before).toBeLessThanOrEqual(3600_000 + 5000);
  });

  test("el perfil se lee por getTenantDb(A), nunca por el cliente de plataforma", async () => {
    await requestReset(A, "ana@club.com", IP, BASE);
    expect(h.sent).toHaveLength(1);
    expect(t.tenantIds).toEqual([A]);
    expect(t.tenantTables).toEqual(["profiles"]);
    expect(t.platformTables.filter((n) => n === "profiles" || n === "doctors")).toEqual([]);
  });

  test("emitir uno nuevo anula los enlaces anteriores sin usar (invitación y reset)", async () => {
    const oldInvite = seedToken(A, "u-ana", { kind: "invite", expiresInMs: 24 * 3600_000 });
    await requestReset(A, "ana@club.com", IP, BASE);
    const first = tokenFromMail();
    await requestReset(A, "ana@club.com", IP, BASE);
    const second = tokenFromMail();
    const byHash = (t: string) => resets().find((r) => r.token_hash === hashToken(t))!;
    expect(byHash(oldInvite).used_at).not.toBeNull();
    expect(byHash(first).used_at).not.toBeNull();
    expect(byHash(second).used_at).toBeNull();
    await expect(consumeToken(first, NEW_PW)).resolves.toEqual({ ok: false, error: "invalido" });
    await expect(consumeToken(second, NEW_PW)).resolves.toEqual({ ok: true });
  });

  test("email inexistente: mismo valor, sin mailer y sin tokens", async () => {
    const r = await requestReset(A, "nadie@club.com", IP, BASE);
    expect(r).toBeUndefined();
    expect(h.sent).toHaveLength(0);
    expect(resets()).toHaveLength(0);
  });

  test("email mal formado o alias: mismo valor, sin mailer", async () => {
    await expect(requestReset(A, "no es email", IP, BASE)).resolves.toBeUndefined();
    await expect(requestReset(A, ALIAS_ANA, IP, BASE)).resolves.toBeUndefined();
    expect(h.sent).toHaveLength(0);
  });

  test("usuario de otra ONG: no le manda nada (la ONG viene del llamador)", async () => {
    await requestReset(B, "ana@club.com", IP, BASE);
    expect(h.sent).toHaveLength(0);
  });

  test.each([
    ["tenant_users.disabled_at", () => (rows("tenant_users")[0].disabled_at = new Date().toISOString())],
    ["profiles.active = false", () => (rows("profiles")[0].active = false)],
    ["baneado en Auth", () => (h.users[0].banned_until = new Date(Date.now() + 3600_000).toISOString())],
  ])("usuario deshabilitado (%s): no recibe mail", async (_n, disable) => {
    disable();
    await requestReset(A, "ana@club.com", IP, BASE);
    expect(h.sent).toHaveLength(0);
    expect(resets()).toHaveLength(0);
  });

  test("throttle: cada pedido suma un fallo por (ONG, email, IP); bloqueado no manda pero responde igual", async () => {
    await requestReset(A, "Ana@Club.com", IP, BASE);
    expect(h.checks[0]).toEqual([A, "ana@club.com", IP]);
    expect(h.hits[0]).toEqual([A, "ana@club.com", IP]);
    h.allowed = false;
    await expect(requestReset(A, "ana@club.com", IP, BASE)).resolves.toBeUndefined();
    expect(h.sent).toHaveLength(1);
  });

  test("tiempo mínimo: rellena hasta 300 ms + jitter, exista o no el email", async () => {
    vi.mocked(failTiming.jitter).mockReturnValue(50);
    await requestReset(A, "nadie@club.com", IP, BASE);
    await requestReset(A, "ana@club.com", IP, BASE);
    const waits = vi.mocked(failTiming.sleep).mock.calls.map((c) => c[0]);
    expect(waits).toHaveLength(2);
    for (const w of waits) {
      expect(w).toBeGreaterThan(300);
      expect(w).toBeLessThanOrEqual(350);
    }
  });

  test("un error interno no se propaga: mismo valor", async () => {
    h.failOp.add("password_resets.insert");
    await expect(requestReset(A, "ana@club.com", IP, BASE)).resolves.toBeUndefined();
    expect(h.sent).toHaveLength(0);
  });

  test("si no se pueden anular los anteriores, borra el nuevo y no manda nada", async () => {
    const old = seedToken(A, "u-ana");
    h.failOp.add("password_resets.update");
    await requestReset(A, "ana@club.com", IP, BASE);
    expect(h.sent).toHaveLength(0);
    expect(resets().map((r) => r.token_hash)).toEqual([hashToken(old)]);
  });
});

describe("consumeToken: superadmin (tenant _platform, sin perfil)", () => {
  const P = "00000000-0000-4000-8000-0000000000ff";
  const seedAdmin = (role: string | null) => {
    h.users.push({ id: "u-root", password: "vieja", app_metadata: { tenant_id: P }, banned_until: null });
    table("tenant_users").push({ auth_user_id: "u-root", tenant_id: P, login_email: "root@x.com", alias_email: "a", disabled_at: null });
    if (role) table("platform_admins").push({ auth_user_id: "u-root", role });
  };
  beforeEach(() => {
    h.reqTenant = P;
  });

  test("con fila en platform_admins la invitación funciona aunque no tenga perfil", async () => {
    seedAdmin("owner");
    const t = seedToken(P, "u-root", { kind: "invite" });
    await expect(consumeToken(t, NEW_PW)).resolves.toEqual({ ok: true });
    expect(h.users.find((u) => u.id === "u-root")!.password).toBe(NEW_PW);
  });

  test("sin fila en platform_admins → `invalido`", async () => {
    seedAdmin(null);
    const t = seedToken(P, "u-root", { kind: "invite" });
    await expect(consumeToken(t, NEW_PW)).resolves.toEqual({ ok: false, error: "invalido" });
  });

  test("un perfil en _platform no alcanza: hace falta la fila en platform_admins", async () => {
    seedAdmin(null);
    table("profiles").push({ id: "u-root", tenant_id: P, active: true });
    const t = seedToken(P, "u-root", { kind: "invite" });
    await expect(consumeToken(t, NEW_PW)).resolves.toEqual({ ok: false, error: "invalido" });
  });
});

describe("consumeToken", () => {
  test("cambia la contraseña y marca el token usado; usado dos veces → el segundo `invalido`", async () => {
    const t = seedToken(A, "u-ana");
    await expect(consumeToken(t, NEW_PW)).resolves.toEqual({ ok: true });
    expect(h.users[0].password).toBe(NEW_PW);
    expect(resets()[0].used_at).not.toBeNull();
    await expect(consumeToken(t, "Otra-Clave-Mas-456")).resolves.toEqual({ ok: false, error: "invalido" });
    expect(h.users[0].password).toBe(NEW_PW);
  });

  test("dos consumos simultáneos: solo uno gana", async () => {
    const t = seedToken(A, "u-ana");
    const rs = await Promise.all([consumeToken(t, NEW_PW), consumeToken(t, "Otra-Clave-Mas-456")]);
    expect(rs.filter((r) => r.ok)).toHaveLength(1);
    expect(rs.filter((r) => !r.ok)).toEqual([{ ok: false, error: "invalido" }]);
  });

  test("vencido → `vencido`, sin cambiar la contraseña", async () => {
    const t = seedToken(A, "u-ana", { expiresInMs: -1000 });
    await expect(consumeToken(t, NEW_PW)).resolves.toEqual({ ok: false, error: "vencido" });
    expect(h.users[0].password).toBe("vieja");
    expect(resets()[0].used_at).toBeNull();
  });

  test("inexistente o con formato raro → `invalido`", async () => {
    await expect(consumeToken(newToken().token, NEW_PW)).resolves.toEqual({ ok: false, error: "invalido" });
    await expect(consumeToken("corto", NEW_PW)).resolves.toEqual({ ok: false, error: "invalido" });
  });

  test.each([
    ["corta", "corta123", "password_corta"],
    ["larga", "x".repeat(73), "password_larga"],
  ])("contraseña %s → %s, sin gastar el token", async (_n, pw, error) => {
    const t = seedToken(A, "u-ana");
    await expect(consumeToken(t, pw)).resolves.toEqual({ ok: false, error });
    expect(resets()[0].used_at).toBeNull();
  });

  test.each([
    ["tenant_users.disabled_at", () => (rows("tenant_users")[0].disabled_at = new Date().toISOString())],
    ["profiles.active = false", () => (rows("profiles")[0].active = false)],
    ["baneado en Auth", () => (h.users[0].banned_until = new Date(Date.now() + 3600_000).toISOString())],
  ])("usuario deshabilitado (%s) → `invalido`", async (_n, disable) => {
    const t = seedToken(A, "u-ana");
    disable();
    await expect(consumeToken(t, NEW_PW)).resolves.toEqual({ ok: false, error: "invalido" });
    expect(h.users[0].password).toBe("vieja");
  });

  test("token atado a la ONG A pero el usuario no pertenece a A → `invalido`", async () => {
    seedUser("u-beto", B, "beto@club.com");
    // fila forjada: la base lo impide por FK, acá se prueba que el código también lo verifica
    const t = seedToken(A, "u-beto");
    await expect(consumeToken(t, NEW_PW)).resolves.toEqual({ ok: false, error: "invalido" });
    expect(h.users.find((u) => u.id === "u-beto")!.password).toBe("vieja");
  });

  test("si Auth no guarda la contraseña: `error`, el token queda usado y un segundo consumo da `invalido`", async () => {
    const t = seedToken(A, "u-ana");
    h.updateUserError = { message: "boom" };
    await expect(consumeToken(t, NEW_PW)).resolves.toEqual({ ok: false, error: "error" });
    expect(resets()[0].used_at).not.toBeNull();
    h.updateUserError = null;
    await expect(consumeToken(t, NEW_PW)).resolves.toEqual({ ok: false, error: "invalido" });
    expect(h.users[0].password).toBe("vieja");
  });

  test("un pedido nuevo hecho mientras Auth responde (y falla) no se pierde ni revive el token viejo", async () => {
    const t = seedToken(A, "u-ana");
    h.updateUserError = { message: "timeout" };
    h.duringAuth = () => requestReset(A, "ana@club.com", IP, BASE);
    await expect(consumeToken(t, NEW_PW)).resolves.toEqual({ ok: false, error: "error" });
    h.duringAuth = null;
    h.updateUserError = null;
    const fresh = tokenFromMail();
    // el token viejo sigue gastado; solo sirve el enlace nuevo
    expect(resets().find((r) => r.token_hash === hashToken(t))!.used_at).not.toBeNull();
    expect(resets().filter((r) => r.used_at === null).map((r) => r.token_hash)).toEqual([hashToken(fresh)]);
    await expect(consumeToken(t, NEW_PW)).resolves.toEqual({ ok: false, error: "invalido" });
    await expect(consumeToken(fresh, NEW_PW)).resolves.toEqual({ ok: true });
  });

  test("si al usuario lo deshabilitan justo después de gastar el token, no cambia la contraseña", async () => {
    const t = seedToken(A, "u-ana");
    // la primera verificación pasa; antes de la segunda, el usuario queda deshabilitado
    h.afterUpdate = () => (rows("tenant_users")[0].disabled_at = new Date().toISOString());
    await expect(consumeToken(t, NEW_PW)).resolves.toEqual({ ok: false, error: "invalido" });
    expect(h.users[0].password).toBe("vieja");
    expect(resets()[0].used_at).not.toBeNull();
  });

  test("al usarse, anula los demás enlaces pendientes del usuario", async () => {
    const invite = seedToken(A, "u-ana", { kind: "invite", expiresInMs: 24 * 3600_000 });
    const reset = seedToken(A, "u-ana");
    await expect(consumeToken(reset, NEW_PW)).resolves.toEqual({ ok: true });
    await expect(consumeToken(invite, NEW_PW)).resolves.toEqual({ ok: false, error: "invalido" });
  });

  test("nunca loguea el token", async () => {
    const t = seedToken(A, "u-ana");
    h.updateUserError = { message: "boom" };
    await consumeToken(t, NEW_PW);
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(t);
  });
});

describe("Task 23: enlaces ligados al host de su ONG o de la plataforma", () => {
  const P = "00000000-0000-4000-8000-0000000000ff";
  const PLATFORM_BASE = "https://app.miong.com.ar";
  const seedAdmin = () => {
    h.users.push({ id: "u-root", password: "vieja", app_metadata: { tenant_id: P }, banned_until: null });
    table("tenant_users").push({ auth_user_id: "u-root", tenant_id: P, login_email: "root@x.com", alias_email: "a", disabled_at: null });
    table("platform_admins").push({ auth_user_id: "u-root", role: "owner" });
  };

  test("enlace de recuperación de A consumido en el host de B → invalido y el token sigue vivo", async () => {
    const t = seedToken(A, "u-ana");
    h.reqTenant = B;
    await expect(consumeToken(t, NEW_PW)).resolves.toEqual({ ok: false, error: "invalido" });
    expect(resets()[0].used_at).toBeNull();
    expect(h.users[0].password).toBe("vieja");
    // en el host de A sí sirve
    h.reqTenant = A;
    await expect(consumeToken(t, NEW_PW)).resolves.toEqual({ ok: true });
  });

  test("token de una ONG en el host de plataforma → invalido, sin gastarse", async () => {
    const t = seedToken(A, "u-ana");
    h.reqTenant = P;
    await expect(consumeToken(t, NEW_PW)).resolves.toEqual({ ok: false, error: "invalido" });
    expect(resets()[0].used_at).toBeNull();
  });

  test("token del superadmin en el host de una ONG → invalido, sin gastarse; en el de plataforma sirve", async () => {
    seedAdmin();
    const t = seedToken(P, "u-root", { kind: "invite" });
    h.reqTenant = A;
    await expect(consumeToken(t, NEW_PW)).resolves.toEqual({ ok: false, error: "invalido" });
    expect(resets()[0].used_at).toBeNull();
    h.reqTenant = P;
    await expect(consumeToken(t, NEW_PW)).resolves.toEqual({ ok: true });
  });

  test("sin ONG firmada en el pedido → invalido, sin gastar", async () => {
    const t = seedToken(A, "u-ana");
    h.reqTenant = null;
    await expect(consumeToken(t, NEW_PW)).resolves.toEqual({ ok: false, error: "invalido" });
    expect(resets()[0].used_at).toBeNull();
  });

  test("/recuperar en host de ONG con el email del superadmin → mensaje genérico, sin token ni mail", async () => {
    seedAdmin();
    await expect(requestReset(A, "root@x.com", IP, BASE)).resolves.toBeUndefined();
    expect(resets()).toHaveLength(0);
    expect(h.sent).toHaveLength(0);
  });

  test("recuperación del superadmin: enlace a https://<PLATFORM_HOST>/plataforma/invitacion/<token>", async () => {
    seedAdmin();
    await requestReset(P, "root@x.com", IP, PLATFORM_BASE);
    expect(h.sent).toHaveLength(1);
    const m = h.sent[0].text.match(/https:\/\/app\.miong\.com\.ar\/plataforma\/invitacion\/([A-Za-z0-9_-]{43})/);
    expect(m).not.toBeNull();
    expect(resets()[0]).toMatchObject({ tenant_id: P, auth_user_id: "u-root", kind: "reset", token_hash: hashToken(m![1]) });
  });

  test("sin base para el enlace no se crea nada", async () => {
    await requestReset(A, "ana@club.com", IP, null);
    expect(resets()).toHaveLength(0);
    expect(h.sent).toHaveLength(0);
  });

  test("invitePath: /plataforma/invitacion para _platform; /invitacion para una ONG", () => {
    expect(invitePath(P)).toBe("/plataforma/invitacion");
    expect(invitePath(A)).toBe("/invitacion");
  });

  test("linkBaseFor: https en producción; http con puerto en desarrollo; host inválido lanza", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(linkBaseFor({ host: "ong-a.miong.com.ar" })).toBe("https://ong-a.miong.com.ar");
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("PORT", "3123");
    expect(linkBaseFor({ host: "ong-a.localhost" })).toBe("http://ong-a.localhost:3123");
    expect(() => linkBaseFor({ host: "evil.com/x" })).toThrow();
  });

  test("platformLinkBase sale de PLATFORM_HOST (nunca del cliente); requestLinkBase(_platform) también", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("MIONG_ROOT_DOMAIN", "miong.com.ar");
    vi.stubEnv("PLATFORM_HOST", "app.miong.com.ar");
    expect(platformLinkBase()).toBe(PLATFORM_BASE);
    h.reqTenant = A; // aunque el pedido venga de una ONG
    await expect(requestLinkBase(P)).resolves.toBe(PLATFORM_BASE);
    vi.stubEnv("PLATFORM_HOST", "");
    expect(platformLinkBase()).toBeNull();
  });

  test("requestLinkBase de una ONG: el host del pedido si es de esa ONG; de otra ONG o sin ONG firmada, null", async () => {
    vi.stubEnv("NODE_ENV", "production");
    h.reqTenant = A;
    await expect(requestLinkBase(A)).resolves.toBe("https://x.miong.com.ar");
    await expect(requestLinkBase(B)).resolves.toBeNull();
    h.reqTenant = null;
    await expect(requestLinkBase(A)).resolves.toBeNull();
  });
});
