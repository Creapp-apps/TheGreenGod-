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
  listCalls: [] as { page: number; perPage: number }[],
  fail: {} as Partial<Record<"createUser" | "tenant_users" | "profiles" | "password_resets", boolean>>,
  sent: [] as { to: string; subject: string; text: string; html: string; fromName: string }[],
  mailOk: true,
}));

vi.mock("server-only", () => ({}));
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

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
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
          return { data: { user: u }, error: null };
        },
        deleteUser: async (id: string) => {
          h.deleted.push(id);
          h.users = h.users.filter((u) => u.id !== id);
          for (const t of ["tenant_users", "password_resets", "profiles"]) {
            const key = t === "profiles" ? "id" : "auth_user_id";
            h.tables[t] = table(t).filter((r) => r[key] !== id);
          }
          return { error: null };
        },
        listUsers: async ({ page, perPage }: { page: number; perPage: number }) => {
          h.listCalls.push({ page, perPage });
          return { data: { users: h.users.slice((page - 1) * perPage, page * perPage) }, error: null };
        },
      },
    },
    from: (name: string) => {
      const filters: ((r: Row) => boolean)[] = [];
      let op: "select" | "insert" | "update" | "upsert" | "delete" = "select";
      let payload: Row | null = null;
      const b: Record<string, unknown> = {};
      const fails = () => h.fail[name as keyof typeof h.fail];
      const run = (): { data: unknown; error: unknown } => {
        if (op !== "select" && fails()) return { data: null, error: { code: "XX000", message: "boom" } };
        const rows = table(name);
        if (op === "insert") {
          const r = { ...payload! };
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
      b.insert = (p: Row) => ((op = "insert"), (payload = p), b);
      b.upsert = (p: Row) => ((op = "upsert"), (payload = p), b);
      b.update = (p: Row) => ((op = "update"), (payload = p), b);
      b.delete = () => ((op = "delete"), b);
      b.maybeSingle = async () => {
        const r = run();
        return { data: Array.isArray(r.data) ? (r.data[0] ?? null) : r.data, error: r.error };
      };
      b.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(run()).then(res, rej);
      return b;
    },
  }),
}));

import { hashToken } from "./tokens";
import { changeLoginEmail, createTenantUser, deleteTenantUser, hasPendingInvite, tenantUserDirectory } from "./users";

const ALIAS_RE = /^u_[0-9a-f-]{36}@t-[0-9a-f]{12}\.id\.miong\.invalid$/;
const base = { loginEmail: " Ana@Club.com ", fullName: "Ana", role: "tesoreria" as const, invite: true };

beforeEach(() => {
  h.seq = 0;
  h.users = [];
  h.tables = { tenants: [{ id: A, name: "ONG A" }, { id: B, name: "ONG B" }] };
  h.createdAttrs = [];
  h.deleted = [];
  h.listCalls = [];
  h.fail = {};
  h.sent = [];
  h.mailOk = true;
  vi.stubEnv("SITE_URL", "https://ong.example/");
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const rows = (t: string) => h.tables[t] ?? [];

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
    expect(h.sent[0].fromName).toBe("ONG A");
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
  test("prepare falla (null): se deshace la cuenta", async () => {
    expect(await createTenantUser(A, { ...base, prepare: async () => null })).toEqual({ ok: false, error: "error" });
    expect(h.deleted).toEqual(["auth-1"]);
    expect(rows("profiles")).toHaveLength(0);
  });
});

describe("changeLoginEmail", () => {
  beforeEach(async () => {
    await createTenantUser(A, base); // auth-1
    await createTenantUser(A, { ...base, loginEmail: "beto@club.com" }); // auth-2
    await createTenantUser(B, { ...base, loginEmail: "nuevo@club.com" }); // auth-3
  });

  test("cambia login_email y deja el alias (y el email de Auth) igual", async () => {
    const alias = rows("tenant_users")[0].alias_email;
    expect(await changeLoginEmail(A, "auth-1", " NUEVO@club.com ")).toEqual({ ok: true });
    expect(rows("tenant_users")[0]).toMatchObject({ login_email: "nuevo@club.com", alias_email: alias });
    expect(h.users[0].email).toBe(alias);
  });
  test("choca con otro de la misma ONG: ya_existe", async () => {
    expect(await changeLoginEmail(A, "auth-1", "beto@club.com")).toEqual({ ok: false, error: "ya_existe" });
  });
  test("email inválido", async () => {
    expect(await changeLoginEmail(A, "auth-1", "mal")).toEqual({ ok: false, error: "email_invalido" });
  });
  test("un usuario de otra ONG no se toca", async () => {
    expect(await changeLoginEmail(A, "auth-3", "x@club.com")).toEqual({ ok: false, error: "no_encontrado" });
    expect(rows("tenant_users")[2].login_email).toBe("nuevo@club.com");
  });
});

describe("deleteTenantUser", () => {
  test("borra el usuario de Auth (cascada a tenant_users)", async () => {
    await createTenantUser(A, base);
    expect(await deleteTenantUser(A, "auth-1")).toEqual({ ok: true });
    expect(h.deleted).toEqual(["auth-1"]);
    expect(rows("tenant_users")).toHaveLength(0);
  });
  test("no borra un usuario de otra ONG", async () => {
    await createTenantUser(B, base);
    expect(await deleteTenantUser(A, "auth-1")).toEqual({ ok: false, error: "no_encontrado" });
    expect(h.deleted).toHaveLength(0);
  });
});

describe("tenantUserDirectory / hasPendingInvite", () => {
  test("email = login_email de la ONG, último ingreso paginando listUsers completo, invitación pendiente", async () => {
    // 450 usuarios de Auth de otras ONG antes: el último ingreso del de A está en la página 3 (perPage 200)
    for (let i = 0; i < 450; i++)
      h.users.push({ id: `x${i}`, email: `u_${i}@t-bbbbbbbbbbbb.id.miong.invalid`, password: "", app_metadata: {}, user_metadata: {}, last_sign_in_at: null });
    await createTenantUser(A, base); // auth-1, invitación pendiente
    await createTenantUser(A, { ...base, loginEmail: "sin@club.com", invite: false, password: "unaclavelarga1" }); // auth-2
    h.users.find((u) => u.id === "auth-2")!.last_sign_in_at = "2026-12-01T10:00:00Z";

    const dir = await tenantUserDirectory(A);
    expect(h.listCalls.map((c) => c.perPage)).toEqual([200, 200, 200]);
    expect(dir.get("auth-1")).toEqual({ loginEmail: "ana@club.com", lastSignInAt: null, invitePending: true });
    expect(dir.get("auth-2")).toEqual({ loginEmail: "sin@club.com", lastSignInAt: "2026-12-01T10:00:00Z", invitePending: false });
    expect([...dir.keys()].sort()).toEqual(["auth-1", "auth-2"]);
    expect(JSON.stringify([...dir.values()])).not.toContain("miong.invalid");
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
