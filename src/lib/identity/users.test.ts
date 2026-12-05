import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

// Base en memoria que imita lo que usa users.ts del cliente admin: auth.admin (createUser, deleteUser,
// listUsers paginado) y tablas con eq/is/gt, insert/upsert/update/delete. La unicidad (tenant_id, login_email)
// de tenant_users responde 23505 como Postgres. Borrar un usuario de Auth borra en cascada sus filas.

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

type Row = Record<string, unknown>;
type AuthUser = { id: string; email: string; password: string; app_metadata: Row; user_metadata: Row; last_sign_in_at: string | null };

const h = vi.hoisted(() => ({
  seq: 0,
  users: [] as AuthUser[],
  tables: {} as Record<string, Row[]>,
  createdAttrs: [] as Row[],
  deleted: [] as string[],
  updated: [] as { id: string; attrs: Row }[],
  listCalls: [] as { page: number; perPage: number }[],
  getCalls: [] as string[],
  inFlight: 0,
  maxInFlight: 0,
  deleteError: null as null | { message: string },
  fail: {} as Partial<Record<"createUser" | "tenant_users" | "profiles" | "password_resets", boolean>>,
  /** Falla solo una operación de una tabla, p. ej. "password_resets.update". */
  failOp: new Set<string>(),
  rowSeq: 0,
  sent: [] as { to: string; subject: string; text: string; html: string; fromName: string }[],
  mailOk: true,
}));

vi.mock("server-only", () => ({}));
// Cupos: por defecto hay lugar; los tests de cupo lo hacen lanzar QuotaError.
const quota = vi.hoisted(() => ({ block: false }));
vi.mock("@/lib/usage/quotas", async (orig) => {
  const actual = await orig<typeof import("@/lib/usage/quotas")>();
  return {
    ...actual,
    assertQuota: async (_t: string, kind: "staff" | "members" | "storage") => {
      if (quota.block) throw new actual.QuotaError(kind);
    },
  };
});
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

function table(name: string) {
  return (h.tables[name] ??= []);
}

// Qué tablas se piden por getTenantDb(ONG) y cuáles por el cliente de plataforma.
const t = vi.hoisted(() => ({ via: false, tenantIds: [] as string[], tenantTables: [] as string[], platformTables: [] as string[] }));

vi.mock("@/lib/platform/db", () => ({
  createPlatformClient: () => ({
    auth: {
      admin: {
        createUser: async (attrs: Row) => {
          h.createdAttrs.push(attrs);
          if (h.fail.createUser) return { data: { user: null }, error: { message: "boom" } };
          const u: AuthUser = {
            id: `auth-${++h.seq}`,
            email: String(attrs.email),
            password: String(attrs.password),
            app_metadata: (attrs.app_metadata as Row) ?? {},
            user_metadata: (attrs.user_metadata as Row) ?? {},
            last_sign_in_at: null,
          };
          h.users.push(u);
          // El trigger de auth.users crea el perfil como 'paciente' en la ONG de app_metadata.
          table("profiles").push({ id: u.id, tenant_id: u.app_metadata.tenant_id, role: "paciente", active: true });
          return { data: { user: u }, error: null };
        },
        deleteUser: async (id: string) => {
          h.deleted.push(id);
          if (h.deleteError) return { error: h.deleteError };
          h.users = h.users.filter((u) => u.id !== id);
          for (const t of ["tenant_users", "password_resets", "profiles"]) {
            const key = t === "profiles" ? "id" : "auth_user_id";
            h.tables[t] = table(t).filter((r) => r[key] !== id);
          }
          return { error: null };
        },
        updateUserById: async (id: string, attrs: Row) => {
          h.updated.push({ id, attrs });
          return { error: null };
        },
        getUserById: async (id: string) => {
          h.getCalls.push(id);
          h.inFlight++;
          h.maxInFlight = Math.max(h.maxInFlight, h.inFlight);
          await new Promise((r) => setTimeout(r, 1));
          h.inFlight--;
          const user = h.users.find((u) => u.id === id);
          return user ? { data: { user }, error: null } : { data: { user: null }, error: { message: "User not found" } };
        },
        listUsers: async ({ page, perPage }: { page: number; perPage: number }) => {
          h.listCalls.push({ page, perPage });
          return { data: { users: h.users.slice((page - 1) * perPage, page * perPage) }, error: null };
        },
      },
    },
    from: (name: string) => {
      (t.via ? t.tenantTables : t.platformTables).push(name);
      const filters: ((r: Row) => boolean)[] = [];
      let op: "select" | "insert" | "update" | "upsert" | "delete" = "select";
      let payload: Row | null = null;
      const b: Record<string, unknown> = {};
      const fails = () => h.fail[name as keyof typeof h.fail];
      const run = (): { data: unknown; error: unknown } => {
        if (op !== "select" && (fails() || h.failOp.has(`${name}.${op}`))) return { data: null, error: { code: "XX000", message: "boom" } };
        const rows = table(name);
        if (op === "insert") {
          const r = { ...payload! };
          if (name === "password_resets" && r.id === undefined) r.id = `pr-${++h.rowSeq}`;
          if (
            name === "tenant_users" &&
            rows.some((x) => x.tenant_id === r.tenant_id && x.login_email === r.login_email)
          ) {
            return { data: null, error: { code: "23505", message: "duplicate key value" } };
          }
          rows.push(r);
          return { data: [r], error: null };
        }
        if (op === "upsert") {
          const i = rows.findIndex((x) => x.id === payload!.id);
          if (i >= 0) rows[i] = { ...rows[i], ...payload };
          else rows.push({ ...payload! });
          return { data: null, error: null };
        }
        const hit = rows.filter((r) => filters.every((f) => f(r)));
        if (op === "update") {
          if (
            name === "tenant_users" &&
            payload!.login_email !== undefined &&
            hit.some((r) => rows.some((x) => x !== r && x.tenant_id === r.tenant_id && x.login_email === payload!.login_email))
          ) {
            return { data: null, error: { code: "23505", message: "duplicate key value" } };
          }
          for (const r of hit) Object.assign(r, payload);
          return { data: hit, error: null };
        }
        if (op === "delete") {
          h.tables[name] = rows.filter((r) => !hit.includes(r));
          return { data: hit, error: null };
        }
        return { data: hit, error: null };
      };
      b.select = () => b;
      b.eq = (c: string, v: unknown) => (filters.push((r) => r[c] === v), b);
      b.is = (c: string, v: unknown) => (filters.push((r) => (r[c] ?? null) === v), b);
      b.gt = (c: string, v: string) => (filters.push((r) => String(r[c]) > v), b);
      b.neq = (c: string, v: unknown) => (filters.push((r) => r[c] !== v), b);
      b.insert = (p: Row) => ((op = "insert"), (payload = p), b);
      b.upsert = (p: Row) => ((op = "upsert"), (payload = p), b);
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

import { hashToken } from "./tokens";
import { changeLoginEmail, createTenantUser, deleteTenantUser, hasPendingInvite, loginEmailOf, setTenantUserAccess, setTenantUserPassword, tenantUserDirectory } from "./users";

const ALIAS_RE = /^u_[0-9a-f-]{36}@t-[0-9a-f]{12}\.id\.miong\.invalid$/;
const base = { loginEmail: " Ana@Club.com ", fullName: "Ana", role: "tesoreria" as const, invite: true };

beforeEach(() => {
  h.seq = 0;
  h.users = [];
  h.tables = { tenants: [{ id: A, name: "ONG A" }, { id: B, name: "ONG B" }] };
  h.createdAttrs = [];
  h.deleted = [];
  h.listCalls = [];
  h.getCalls = [];
  h.inFlight = 0;
  h.maxInFlight = 0;
  h.deleteError = null;
  h.fail = {};
  h.failOp = new Set();
  h.rowSeq = 0;
  h.sent = [];
  h.mailOk = true;
  t.tenantIds = [];
  t.tenantTables = [];
  t.platformTables = [];
  vi.stubEnv("SITE_URL", "https://ong.example/");
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const rows = (t: string) => h.tables[t] ?? [];

describe("perfiles por getTenantDb", () => {
  test("createTenantUser fija el perfil por getTenantDb(A); profiles y doctors nunca salen por el cliente de plataforma", async () => {
    const r = await createTenantUser(A, { ...base, role: "medico" });
    expect(r).toMatchObject({ ok: true });
    expect(t.tenantIds).toEqual([A]);
    expect(t.tenantTables).toEqual(["profiles"]);
    expect(t.platformTables.filter((n) => n === "profiles" || n === "doctors")).toEqual([]);
    expect(rows("profiles")).toMatchObject([{ id: "auth-1", tenant_id: A, role: "medico", active: true }]);
  });

  test("sin perfil (el trigger no corrió) no queda un usuario a medias: se deshace", async () => {
    h.failOp.add("profiles.update");
    expect(await createTenantUser(A, base)).toEqual({ ok: false, error: "error" });
    expect(h.deleted).toEqual(["auth-1"]);
  });
});

describe("createTenantUser: cupo de usuarios", () => {
  afterEach(() => {
    quota.block = false;
  });
  test("createTenantUser rechaza con cupo_staff y no crea usuario de Auth", async () => {
    quota.block = true;
    expect(await createTenantUser(A, base)).toEqual({ ok: false, error: "cupo_staff" });
    expect(h.createdAttrs).toHaveLength(0);
    expect(h.users).toHaveLength(0);
    expect(table("tenant_users")).toHaveLength(0);
  });
});

describe("createTenantUser con invitación", () => {
  test("Auth guarda el alias (con un uuid propio) y tenant_users el email real normalizado", async () => {
    const r = await createTenantUser(A, base);
    expect(r).toMatchObject({ ok: true, userId: "auth-1" });
    const attrs = h.createdAttrs[0] as { email: string; email_confirm: boolean; app_metadata: Row; user_metadata: Row };
    expect(attrs.email).toMatch(ALIAS_RE);
    expect(attrs.email).toContain("@t-aaaaaaaaaaaa.");
    expect(attrs.email_confirm).toBe(true);
    expect(attrs.app_metadata).toEqual({ tenant_id: A });
    expect(attrs.user_metadata).not.toHaveProperty("tenant_id");
    expect(rows("tenant_users")).toEqual([
      expect.objectContaining({ auth_user_id: "auth-1", tenant_id: A, login_email: "ana@club.com", alias_email: attrs.email }),
    ]);
  });

  test("la contraseña es aleatoria (32 bytes) y nadie la conoce", async () => {
    await createTenantUser(A, base);
    await createTenantUser(A, { ...base, loginEmail: "otra@club.com" });
    const [p1, p2] = h.createdAttrs.map((a) => String(a.password));
    expect(p1).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(p1).not.toBe(p2);
  });

  test("fija el rol en el perfil de la ONG", async () => {
    await createTenantUser(A, base);
    expect(rows("profiles")).toEqual([
      expect.objectContaining({ id: "auth-1", tenant_id: A, role: "tesoreria", full_name: "Ana", doctor_id: null, active: true }),
    ]);
  });

  test("guarda solo el hash del token (kind invite, vence en 24 h) y manda el enlace al email real", async () => {
    const before = Date.now();
    const r = await createTenantUser(A, base);
    expect(r).toEqual({ ok: true, userId: "auth-1" }); // con el mail enviado no se devuelve el enlace
    const [pr] = rows("password_resets");
    expect(pr).toMatchObject({ tenant_id: A, auth_user_id: "auth-1", kind: "invite" });
    const exp = new Date(String(pr.expires_at)).getTime();
    expect(exp - before).toBeGreaterThanOrEqual(24 * 3600_000 - 1000);
    expect(exp - before).toBeLessThanOrEqual(24 * 3600_000 + 5000);

    expect(h.sent).toHaveLength(1);
    expect(h.sent[0].to).toBe("ana@club.com");
    expect(h.sent[0].fromName).toBe("Marca de ONG A");
    const link = h.sent[0].text.match(/https:\/\/ong\.example\/invitacion\/([A-Za-z0-9_-]{43})/);
    expect(link).not.toBeNull();
    expect(hashToken(link![1])).toBe(pr.token_hash);
    expect(JSON.stringify(h.sent)).not.toContain("miong.invalid");
  });

  test("si el mail no sale, devuelve el enlace para copiarlo", async () => {
    h.mailOk = false;
    const r = await createTenantUser(A, base);
    expect(r).toMatchObject({ ok: true, userId: "auth-1" });
    const link = (r as { inviteLink?: string }).inviteLink!;
    expect(link).toMatch(/^https:\/\/ong\.example\/invitacion\/[A-Za-z0-9_-]{43}$/);
    expect(hashToken(link.split("/").pop()!)).toBe(rows("password_resets")[0].token_hash);
  });

  test("sin SITE_URL en desarrollo usa http://localhost:3000", async () => {
    vi.stubEnv("SITE_URL", "");
    vi.stubEnv("NODE_ENV", "development");
    h.mailOk = false;
    const r = await createTenantUser(A, base);
    expect((r as { inviteLink?: string }).inviteLink).toMatch(/^http:\/\/localhost:3000\/invitacion\//);
  });

  test("sin SITE_URL en producción no crea nada", async () => {
    vi.stubEnv("SITE_URL", "");
    vi.stubEnv("NODE_ENV", "production");
    expect(await createTenantUser(A, base)).toEqual({ ok: false, error: "error" });
    expect(h.createdAttrs).toHaveLength(0);
  });
});

describe("createTenantUser: unicidad por ONG", () => {
  test("el mismo email en otra ONG se permite (cada una con su alias)", async () => {
    expect((await createTenantUser(A, base)).ok).toBe(true);
    expect((await createTenantUser(B, base)).ok).toBe(true);
    const tu = rows("tenant_users");
    expect(tu.map((r) => [r.tenant_id, r.login_email])).toEqual([
      [A, "ana@club.com"],
      [B, "ana@club.com"],
    ]);
    expect(tu[0].alias_email).not.toBe(tu[1].alias_email);
    expect(String(tu[1].alias_email)).toContain("@t-bbbbbbbbbbbb.");
  });

  test("repetido en la misma ONG: ya_existe, sin crear otro usuario de Auth", async () => {
    await createTenantUser(A, base);
    expect(await createTenantUser(A, { ...base, loginEmail: "ANA@club.com" })).toEqual({ ok: false, error: "ya_existe" });
    expect(h.createdAttrs).toHaveLength(1);
  });

  test("si la carrera llega al insert (23505), deshace el usuario de Auth y responde ya_existe", async () => {
    // otra request insertó la fila entre la verificación y el insert
    const real = h.tables;
    let checked = false;
    h.tables = new Proxy(real, {
      get(t, k: string) {
        if (k === "tenant_users" && !checked) {
          checked = true;
          return [];
        }
        return t[k];
      },
    });
    real.tenant_users = [{ tenant_id: A, login_email: "ana@club.com", auth_user_id: "otro", alias_email: "x" }];
    expect(await createTenantUser(A, base)).toEqual({ ok: false, error: "ya_existe" });
    expect(h.deleted).toEqual(["auth-1"]);
  });

  test("email inválido", async () => {
    expect(await createTenantUser(A, { ...base, loginEmail: "mal" })).toEqual({ ok: false, error: "email_invalido" });
    expect(h.createdAttrs).toHaveLength(0);
  });
  test("un alias o un dominio .invalid no sirven como email de ingreso", async () => {
    const alias = "u_aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee@t-aaaaaaaaaaaa.id.miong.invalid";
    expect(await createTenantUser(A, { ...base, loginEmail: alias })).toEqual({ ok: false, error: "email_invalido" });
    expect(await createTenantUser(A, { ...base, loginEmail: "ana@algo.invalid" })).toEqual({ ok: false, error: "email_invalido" });
    expect(h.createdAttrs).toHaveLength(0);
  });
});

describe("createTenantUser sin invitación", () => {
  test("usa la contraseña dada, no crea token ni manda mail", async () => {
    const r = await createTenantUser(A, { ...base, invite: false, password: "unaclavelarga1" });
    expect(r).toEqual({ ok: true, userId: "auth-1" });
    expect(h.createdAttrs[0].password).toBe("unaclavelarga1");
    expect(rows("password_resets")).toHaveLength(0);
    expect(h.sent).toHaveLength(0);
  });
  test("sin contraseña no crea nada", async () => {
    expect(await createTenantUser(A, { ...base, invite: false })).toEqual({ ok: false, error: "error" });
    expect(h.createdAttrs).toHaveLength(0);
  });
});

describe("createTenantUser: si falla un paso, se deshace todo", () => {
  test("falla Auth: no queda nada", async () => {
    h.fail.createUser = true;
    expect(await createTenantUser(A, base)).toEqual({ ok: false, error: "error" });
    expect(rows("tenant_users")).toHaveLength(0);
  });
  for (const step of ["tenant_users", "profiles", "password_resets"] as const) {
    test(`falla ${step}: se borra el usuario de Auth (cascada) y no se manda mail`, async () => {
      h.fail[step] = true;
      expect(await createTenantUser(A, base)).toEqual({ ok: false, error: "error" });
      expect(h.deleted).toEqual(["auth-1"]);
      expect(h.users).toHaveLength(0);
      expect(rows("tenant_users")).toHaveLength(0);
      expect(h.sent).toHaveLength(0);
    });
  }
  test("prepare (ficha del médico) da su doctor_id; si después falla, se llama a su undo", async () => {
    const undo = vi.fn(async () => {});
    await createTenantUser(A, { ...base, role: "medico", prepare: async () => ({ doctorId: "doc1", undo }) });
    expect(rows("profiles")[0]).toMatchObject({ role: "medico", doctor_id: "doc1" });
    expect(undo).not.toHaveBeenCalled();

    h.fail.password_resets = true;
    expect(await createTenantUser(A, { ...base, loginEmail: "b@club.com", role: "medico", prepare: async () => ({ doctorId: "doc2", undo }) })).toEqual({
      ok: false,
      error: "error",
    });
    expect(undo).toHaveBeenCalledTimes(1);
  });
  test("si el undo de prepare lanza, igual se borra el usuario de Auth", async () => {
    h.fail.profiles = true;
    const undo = vi.fn(async () => {
      throw new Error("boom");
    });
    expect(await createTenantUser(A, { ...base, prepare: async () => ({ doctorId: "d", undo }) })).toEqual({ ok: false, error: "error" });
    expect(undo).toHaveBeenCalled();
    expect(h.deleted).toEqual(["auth-1"]);
  });
  test("si no se puede borrar el usuario de Auth, al menos se borra su fila de tenant_users", async () => {
    h.fail.profiles = true;
    h.deleteError = { message: "boom" };
    expect(await createTenantUser(A, base)).toEqual({ ok: false, error: "error" });
    expect(rows("tenant_users")).toHaveLength(0);
  });
  test("prepare falla (null): se deshace la cuenta", async () => {
    expect(await createTenantUser(A, { ...base, prepare: async () => null })).toEqual({ ok: false, error: "error" });
    expect(h.deleted).toEqual(["auth-1"]);
    expect(rows("profiles")).toHaveLength(0);
  });
});

describe("changeLoginEmail", () => {
  beforeEach(async () => {
    await createTenantUser(A, { ...base, invite: false, password: "unaclavelarga1" }); // auth-1, sin invitación
    await createTenantUser(A, { ...base, loginEmail: "beto@club.com" }); // auth-2, invitación pendiente
    await createTenantUser(B, { ...base, loginEmail: "nuevo@club.com" }); // auth-3
    h.sent = [];
  });

  test("cambia login_email y deja el alias (y el email de Auth) igual", async () => {
    const alias = rows("tenant_users")[0].alias_email;
    expect(await changeLoginEmail(A, "auth-1", " NUEVO@club.com ")).toEqual({ ok: true });
    expect(rows("tenant_users")[0]).toMatchObject({ login_email: "nuevo@club.com", alias_email: alias });
    expect(h.users[0].email).toBe(alias);
    expect(h.sent).toHaveLength(0);
  });
  test("invalida los enlaces sin usar del usuario (mandados al email viejo)", async () => {
    rows("password_resets").push(
      { tenant_id: A, auth_user_id: "auth-1", kind: "reset", token_hash: "r1", expires_at: "2999-01-01T00:00:00Z", used_at: null },
      { tenant_id: A, auth_user_id: "auth-1", kind: "reset", token_hash: "r0", expires_at: "2999-01-01T00:00:00Z", used_at: "2026-01-01T00:00:00Z" },
    );
    await changeLoginEmail(A, "auth-1", "nuevo@club.com");
    const mine = rows("password_resets").filter((r) => r.auth_user_id === "auth-1");
    expect(mine.find((r) => r.token_hash === "r1")!.used_at).toEqual(expect.any(String));
    expect(mine.find((r) => r.token_hash === "r0")!.used_at).toBe("2026-01-01T00:00:00Z");
    // los de otros usuarios no se tocan
    expect(rows("password_resets").find((r) => r.auth_user_id === "auth-2")!.used_at ?? null).toBeNull();
  });
  test("con invitación pendiente: anula la vieja y manda una nueva al email nuevo", async () => {
    const oldHash = rows("password_resets").find((r) => r.auth_user_id === "auth-2")!.token_hash;
    expect(await changeLoginEmail(A, "auth-2", "beto2@club.com")).toEqual({ ok: true, reinvited: true });
    const mine = rows("password_resets").filter((r) => r.auth_user_id === "auth-2");
    expect(mine.find((r) => r.token_hash === oldHash)!.used_at).toEqual(expect.any(String));
    const fresh = mine.find((r) => r.token_hash !== oldHash)!;
    expect(fresh).toMatchObject({ kind: "invite", tenant_id: A });
    expect(fresh.used_at ?? null).toBeNull();
    expect(h.sent.map((m) => m.to)).toEqual(["beto2@club.com"]);
    expect(await hasPendingInvite(A, "auth-2")).toBe(true);
  });
  test("con invitación pendiente y el mail falla: devuelve el enlace nuevo", async () => {
    h.mailOk = false;
    const r = await changeLoginEmail(A, "auth-2", "beto2@club.com");
    expect(r).toMatchObject({ ok: true, reinvited: true, inviteLink: expect.stringMatching(/^https:\/\/ong\.example\/invitacion\//) });
  });
  /** Enlaces vivos (sin usar y vigentes) del usuario. */
  const live = (userId: string) =>
    rows("password_resets").filter((r) => r.auth_user_id === userId && (r.used_at ?? null) === null && String(r.expires_at) > new Date().toISOString());
  const emailOf = (userId: string) => rows("tenant_users").find((r) => r.auth_user_id === userId)!.login_email;

  describe("si falla un paso, no queda nada a medias y el reintento completa", () => {
    const cases = [
      ["crear la invitación nueva", "password_resets.insert"],
      ["guardar el email", "tenant_users.update"],
      ["anular los enlaces viejos", "password_resets.update"],
    ] as const;
    for (const [step, op] of cases) {
      test(`falla ${step}: queda el email viejo y la invitación vieja viva (una sola)`, async () => {
        const oldHash = live("auth-2")[0].token_hash;
        h.failOp.add(op);
        expect(await changeLoginEmail(A, "auth-2", "beto2@club.com")).toEqual({ ok: false, error: "error" });
        expect(emailOf("auth-2")).toBe("beto@club.com");
        expect(live("auth-2").map((r) => r.token_hash)).toEqual([oldHash]);
        expect(h.sent).toHaveLength(0);

        h.failOp.clear();
        expect(await changeLoginEmail(A, "auth-2", "beto2@club.com")).toEqual({ ok: true, reinvited: true });
        expect(emailOf("auth-2")).toBe("beto2@club.com");
        const now = live("auth-2");
        expect(now).toHaveLength(1);
        expect(now[0].token_hash).not.toBe(oldHash);
        expect(h.sent.map((m) => m.to)).toEqual(["beto2@club.com"]);
      });
    }
    test("sin invitación pendiente: si falla anular los enlaces, se restaura el email viejo", async () => {
      rows("password_resets").push({ id: "r1", tenant_id: A, auth_user_id: "auth-1", kind: "reset", token_hash: "r1", expires_at: "2999-01-01T00:00:00Z", used_at: null });
      h.failOp.add("password_resets.update");
      expect(await changeLoginEmail(A, "auth-1", "nuevo@club.com")).toEqual({ ok: false, error: "error" });
      expect(emailOf("auth-1")).toBe("ana@club.com");
      h.failOp.clear();
      expect(await changeLoginEmail(A, "auth-1", "nuevo@club.com")).toEqual({ ok: true });
      expect(live("auth-1")).toHaveLength(0);
    });
    test("choque de email (ya_existe) con invitación pendiente: no queda un token nuevo vivo", async () => {
      expect(await changeLoginEmail(A, "auth-2", "ana@club.com")).toEqual({ ok: false, error: "ya_existe" });
      expect(live("auth-2")).toHaveLength(1);
      expect(rows("password_resets").filter((r) => r.auth_user_id === "auth-2")).toHaveLength(1);
    });
    test("si otro cambio ganó la carrera (el email ya no es el que se leyó), no se pisa", async () => {
      // simula que entre la lectura y el update otra request cambió el email
      const realFrom = rows("tenant_users");
      const row = realFrom.find((r) => r.auth_user_id === "auth-1")!;
      let reads = 0;
      Object.defineProperty(row, "login_email", {
        configurable: true,
        get: () => (reads++ === 0 ? "ana@club.com" : "otro@club.com"),
        set: () => {},
      });
      expect(await changeLoginEmail(A, "auth-1", "nuevo@club.com")).toEqual({ ok: false, error: "error" });
    });
  });

  test("mismo email: no invalida nada ni reenvía", async () => {
    expect(await changeLoginEmail(A, "auth-2", "BETO@club.com")).toEqual({ ok: true });
    expect(await hasPendingInvite(A, "auth-2")).toBe(true);
    expect(h.sent).toHaveLength(0);
  });
  test("choca con otro de la misma ONG: ya_existe, sin invalidar nada", async () => {
    expect(await changeLoginEmail(A, "auth-2", "ana@club.com")).toEqual({ ok: false, error: "ya_existe" });
    expect(await hasPendingInvite(A, "auth-2")).toBe(true);
  });
  test("email inválido, alias o .invalid", async () => {
    expect(await changeLoginEmail(A, "auth-1", "mal")).toEqual({ ok: false, error: "email_invalido" });
    expect(await changeLoginEmail(A, "auth-1", "x@algo.invalid")).toEqual({ ok: false, error: "email_invalido" });
  });
  test("un usuario de otra ONG no se toca", async () => {
    expect(await changeLoginEmail(A, "auth-3", "x@club.com")).toEqual({ ok: false, error: "no_encontrado" });
    expect(rows("tenant_users")[2].login_email).toBe("nuevo@club.com");
  });
});

describe("loginEmailOf", () => {
  test("email real del usuario en su ONG; de otra ONG o sin fila, null", async () => {
    await createTenantUser(A, base);
    expect(await loginEmailOf(A, "auth-1")).toBe("ana@club.com");
    expect(await loginEmailOf(B, "auth-1")).toBeNull();
    expect(await loginEmailOf(A, "nadie")).toBeNull();
  });
});

describe("deleteTenantUser", () => {
  test("borra el usuario de Auth (cascada a tenant_users)", async () => {
    await createTenantUser(A, base);
    expect(await deleteTenantUser(A, "auth-1")).toEqual({ ok: true });
    expect(h.deleted).toEqual(["auth-1"]);
    expect(rows("tenant_users")).toHaveLength(0);
  });
  test("si la base lo frena por ser el último presidente, responde ultimo_presidente", async () => {
    await createTenantUser(A, base);
    h.deleteError = { message: "Database error deleting user: ultimo_presidente" };
    expect(await deleteTenantUser(A, "auth-1")).toEqual({ ok: false, error: "ultimo_presidente" });
    h.deleteError = { message: "Database error deleting user" };
    expect(await deleteTenantUser(A, "auth-1")).toEqual({ ok: false, error: "tiene_historial" });
  });
  test("no borra un usuario de otra ONG", async () => {
    await createTenantUser(B, base);
    expect(await deleteTenantUser(A, "auth-1")).toEqual({ ok: false, error: "no_encontrado" });
    expect(h.deleted).toHaveLength(0);
  });
});

describe("tenantUserDirectory / hasPendingInvite", () => {
  test("email = login_email de la ONG, último ingreso por getUserById solo de los usuarios de la ONG, invitación pendiente", async () => {
    await createTenantUser(B, { ...base, loginEmail: "deb@club.com" }); // auth-1, de otra ONG
    h.seq = 0;
    h.users[0].id = "b-1";
    for (const t of ["tenant_users", "password_resets", "profiles"]) for (const r of rows(t)) for (const k of ["auth_user_id", "id"]) if (r[k] === "auth-1") r[k] = "b-1";
    await createTenantUser(A, base); // auth-1, invitación pendiente
    await createTenantUser(A, { ...base, loginEmail: "sin@club.com", invite: false, password: "unaclavelarga1" }); // auth-2
    h.users.find((u) => u.id === "auth-2")!.last_sign_in_at = "2026-12-01T10:00:00Z";

    const dir = await tenantUserDirectory(A);
    expect(h.listCalls).toHaveLength(0);
    expect(h.getCalls.sort()).toEqual(["auth-1", "auth-2"]);
    expect(dir.get("auth-1")).toEqual({ loginEmail: "ana@club.com", lastSignInAt: null, invitePending: true });
    expect(dir.get("auth-2")).toEqual({ loginEmail: "sin@club.com", lastSignInAt: "2026-12-01T10:00:00Z", invitePending: false });
    expect([...dir.keys()].sort()).toEqual(["auth-1", "auth-2"]);
    expect(JSON.stringify([...dir.values()])).not.toContain("miong.invalid");
  });

  test("consulta Auth con a lo sumo 10 pedidos a la vez", async () => {
    for (let i = 0; i < 35; i++) await createTenantUser(A, { ...base, loginEmail: `u${i}@club.com`, invite: false, password: "unaclavelarga1" });
    const dir = await tenantUserDirectory(A);
    expect(dir.size).toBe(35);
    expect(h.getCalls).toHaveLength(35);
    expect(h.maxInFlight).toBeLessThanOrEqual(10);
    expect(h.maxInFlight).toBeGreaterThan(1);
  });

  test("una invitación usada o vencida no cuenta como pendiente", async () => {
    await createTenantUser(A, base);
    expect(await hasPendingInvite(A, "auth-1")).toBe(true);
    rows("password_resets")[0].used_at = new Date().toISOString();
    expect(await hasPendingInvite(A, "auth-1")).toBe(false);
    rows("password_resets")[0].used_at = null;
    rows("password_resets")[0].expires_at = new Date(Date.now() - 1000).toISOString();
    expect(await hasPendingInvite(A, "auth-1")).toBe(false);
    expect((await tenantUserDirectory(A)).get("auth-1")?.invitePending).toBe(false);
  });

  test("la invitación de otra ONG no cuenta", async () => {
    await createTenantUser(B, base);
    expect(await hasPendingInvite(A, "auth-1")).toBe(false);
  });
});

describe("setTenantUserPassword / setTenantUserAccess", () => {
  beforeEach(() => {
    h.updated = [];
  });
  test("solo actúan sobre usuarios de la ONG: uno de otra ONG da no_encontrado y no toca Auth", async () => {
    await createTenantUser(B, base);
    expect(await setTenantUserPassword(A, "auth-1", "unaclavelarga1")).toEqual({ ok: false, error: "no_encontrado" });
    expect(await setTenantUserAccess(A, "auth-1", false)).toEqual({ ok: false, error: "no_encontrado" });
    expect(h.updated).toEqual([]);
    expect(rows("tenant_users")[0].disabled_at ?? null).toBeNull();
  });
  test("contraseña: la fija en Auth", async () => {
    await createTenantUser(A, base);
    expect(await setTenantUserPassword(A, "auth-1", "unaclavelarga1")).toEqual({ ok: true });
    expect(h.updated).toEqual([{ id: "auth-1", attrs: { password: "unaclavelarga1" } }]);
  });
  test("acceso: bloquear pone ban y disabled_at; habilitar los limpia", async () => {
    await createTenantUser(A, base);
    expect(await setTenantUserAccess(A, "auth-1", false)).toEqual({ ok: true });
    expect(h.updated[0]).toEqual({ id: "auth-1", attrs: { ban_duration: "876000h" } });
    expect(rows("tenant_users")[0].disabled_at).toEqual(expect.any(String));
    expect(await setTenantUserAccess(A, "auth-1", true)).toEqual({ ok: true });
    expect(h.updated[1].attrs).toEqual({ ban_duration: "none" });
    expect(rows("tenant_users")[0].disabled_at).toBeNull();
  });
});
