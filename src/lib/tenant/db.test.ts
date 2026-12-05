import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({})); // db.ts es server-only; acá corre en Node

import * as dbModule from "./db";
import { getTenantDb, signTenantServiceToken, TenantInactiveError, TENANT_TOKEN_RENEW_SEC, TENANT_TOKEN_TTL_SEC, tenantDbMode } from "./db";
import { PLATFORM_TENANT_ID } from "./constants";
import { assertAllScoped, instrumentedTenantDb, type TenantState } from "./testing/instrumented";
import { scanSource } from "@/lib/platform/ast-scan";
import { PLATFORM_DB_ALLOWLIST } from "@/lib/platform/allowlist";

const TENANT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const TENANT_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const X = "11111111-1111-4111-8111-111111111111";
const SECRET = "secreto-de-prueba-con-al-menos-32-caracteres!!";
const SERVICE_KEY = "clave-de-servicio-de-prueba";
const ANON_KEY = "clave-anonima-de-prueba";
const BASE = { NEXT_PUBLIC_SUPABASE_URL: "http://supabase.test", NEXT_PUBLIC_SUPABASE_ANON_KEY: ANON_KEY, SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY };
const JWT_ENV = { ...BASE, TENANT_DB_MODE: "jwt", SUPABASE_JWT_SECRET: SECRET };
const FILTER_ENV = { ...BASE, TENANT_DB_MODE: "filter" };
const KEYS = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_JWT_SECRET", "TENANT_DB_MODE"];

/** Corre `fn` con exactamente estas variables (las demás de KEYS, borradas) y restaura al final. */
function withEnv<T>(env: Record<string, string>, fn: () => T): T {
  const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
  for (const k of KEYS) delete process.env[k];
  Object.assign(process.env, env);
  try {
    return fn();
  } finally {
    for (const k of KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
}

/**
 * Reemplaza el fetch global por uno que graba y responde `[]`. La consulta interna `rpc/tenant_is_active`
 * (¿la ONG está activa?) se responde con `state.active` y se cuenta aparte en `checks`, no en `calls`.
 */
function recordFetch(state: { active: boolean; fail?: "http" | "network" } = { active: true }) {
  const calls: { url: string; headers: Headers }[] = [];
  const bodies: unknown[] = [];
  const checks: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes("/rest/v1/rpc/tenant_is_active")) {
        checks.push(String(init?.body));
        if (state.fail === "network") throw new Error("sin red (simulado)");
        if (state.fail === "http") return new Response("boom", { status: 500 });
        return new Response(JSON.stringify(state.active), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      calls.push({ url: String(input), headers: new Headers(init?.headers) });
      if (init?.body) bodies.push(JSON.parse(String(init.body)));
      return new Response("[]", { status: 200, headers: { "Content-Type": "application/json" } });
    }),
  );
  return {
    calls,
    bodies,
    checks,
    lastAuthorization: () => calls.at(-1)?.headers.get("Authorization") ?? "",
  };
}

/** Copia de `env` sin la variable `key`. */
const without = (env: Record<string, string>, key: string) => Object.fromEntries(Object.entries(env).filter(([k]) => k !== key));

const decode = (part: string) => JSON.parse(Buffer.from(part, "base64url").toString("utf8"));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("getTenantDb — falla cerrado", () => {
  test("falla cerrado: sin TENANT_DB_MODE, con valor inválido, o modo jwt sin SUPABASE_JWT_SECRET → lanza", () => {
    for (const env of [{}, { TENANT_DB_MODE: "x" }, { TENANT_DB_MODE: "jwt" }, { TENANT_DB_MODE: "" }, { TENANT_DB_MODE: "JWT" }] as Record<string, string>[]) {
      expect(() => withEnv({ ...BASE, ...env }, () => getTenantDb(TENANT_A))).toThrow();
    }
  });

  test("secreto JWT demasiado corto, sin URL o sin clave anónima → lanza en modo jwt", () => {
    expect(() => withEnv({ ...JWT_ENV, SUPABASE_JWT_SECRET: "corto" }, () => getTenantDb(TENANT_A))).toThrow();
    expect(() => withEnv(without(JWT_ENV, "NEXT_PUBLIC_SUPABASE_URL"), () => getTenantDb(TENANT_A))).toThrow();
    expect(() => withEnv(without(JWT_ENV, "NEXT_PUBLIC_SUPABASE_ANON_KEY"), () => getTenantDb(TENANT_A))).toThrow();
  });

  test("modo filter sin clave de servicio → lanza (no hay cliente a medias)", () => {
    expect(() => withEnv(without(FILTER_ENV, "SUPABASE_SERVICE_ROLE_KEY"), () => getTenantDb(TENANT_A))).toThrow();
  });

  test("tenantDbMode solo acepta jwt o filter", () => {
    expect(tenantDbMode({ TENANT_DB_MODE: "jwt" })).toBe("jwt");
    expect(tenantDbMode({ TENANT_DB_MODE: "filter" })).toBe("filter");
    for (const v of [undefined, "", "x", " jwt", "service"]) expect(() => tenantDbMode({ TENANT_DB_MODE: v })).toThrow();
  });

  test("tenantId inválido, vacío o _platform → lanza", () => {
    for (const env of [JWT_ENV, FILTER_ENV]) {
      for (const id of ["", "x", "not-a-uuid", `${TENANT_A} `, PLATFORM_TENANT_ID, TENANT_A.toUpperCase().replace("A", "Z")]) {
        expect(() => withEnv(env, () => getTenantDb(id))).toThrow();
      }
      expect(() => instrumentedTenantDb(PLATFORM_TENANT_ID)).toThrow();
    }
  });

  test("devuelve el modo y la ONG pedidos", () => {
    const a = withEnv(JWT_ENV, () => getTenantDb(TENANT_A));
    expect([a.mode, a.tenantId]).toEqual(["jwt", TENANT_A]);
    const b = withEnv(FILTER_ENV, () => getTenantDb(TENANT_A));
    expect([b.mode, b.tenantId]).toEqual(["filter", TENANT_A]);
  });
});

describe("plan A — JWT tenant_service", () => {
  test("nunca devuelve un cliente con la clave de servicio en modo jwt", async () => {
    const fetchSpy = recordFetch();
    await withEnv(JWT_ENV, () => getTenantDb(TENANT_A).from("leads").select("id"));
    expect(fetchSpy.calls).toHaveLength(1);
    expect(fetchSpy.lastAuthorization()).not.toContain(SERVICE_KEY);
    expect(fetchSpy.calls[0].headers.get("apikey")).toBe(ANON_KEY);
    const token = fetchSpy.lastAuthorization().replace(/^Bearer /, "");
    expect(decode(token.split(".")[1])).toMatchObject({ role: "tenant_service", tenant_id: TENANT_A });
  });

  test("token: role tenant_service, tenant_id, exp - iat = 30, firmado HS256", () => {
    expect(TENANT_TOKEN_TTL_SEC).toBe(30);
    const now = 1_900_000_000_000;
    const token = signTenantServiceToken(TENANT_A, { now: () => now, secret: SECRET });
    const [h, p, s] = token.split(".");
    expect(decode(h)).toEqual({ alg: "HS256", typ: "JWT" });
    const claims = decode(p);
    expect(claims).toEqual({ iat: now / 1000, exp: now / 1000 + 30, role: "tenant_service", tenant_id: TENANT_A });
    expect(s).toBe(createHmac("sha256", SECRET).update(`${h}.${p}`).digest("base64url"));
  });

  test("signTenantServiceToken falla cerrado: sin secreto, secreto corto o tenant inválido/_platform", () => {
    expect(() => withEnv({}, () => signTenantServiceToken(TENANT_A))).toThrow();
    expect(() => signTenantServiceToken(TENANT_A, { secret: "corto" })).toThrow();
    expect(() => signTenantServiceToken("x", { secret: SECRET })).toThrow();
    expect(() => signTenantServiceToken(PLATFORM_TENANT_ID, { secret: SECRET })).toThrow();
  });

  test("reusa el token hasta que le quedan 10 s", async () => {
    expect(TENANT_TOKEN_RENEW_SEC).toBe(10);
    vi.useFakeTimers({ toFake: ["Date"] });
    const t0 = new Date("2031-01-01T00:00:00Z").getTime();
    vi.setSystemTime(t0);
    const fetchSpy = recordFetch();
    const db = withEnv(JWT_ENV, () => getTenantDb(TENANT_A));
    const auth = async (atSec: number) => {
      vi.setSystemTime(t0 + atSec * 1000);
      await withEnv(JWT_ENV, () => db.from("leads").select("id"));
      return fetchSpy.lastAuthorization();
    };
    const first = await auth(0);
    expect(await auth(19)).toBe(first); // le quedan 11 s: se reusa
    const renewed = await auth(21); // le quedan 9 s: se renueva
    expect(renewed).not.toBe(first);
    expect(decode(renewed.replace(/^Bearer /, "").split(".")[1]).iat).toBe(t0 / 1000 + 21);
    // otra ONG nunca recibe el token de A
    await withEnv(JWT_ENV, () => getTenantDb(TENANT_B).from("leads").select("id"));
    expect(decode(fetchSpy.lastAuthorization().replace(/^Bearer /, "").split(".")[1]).tenant_id).toBe(TENANT_B);
  });

  test("plan A no agrega filtro de URL (aísla la RLS) pero sí tenant_id en insert/upsert", async () => {
    const fetchSpy = recordFetch();
    const db = withEnv(JWT_ENV, () => getTenantDb(TENANT_A));
    await db.from("leads").select("id");
    expect(fetchSpy.calls[0].url).not.toContain("tenant_id");
    await db.from("leads").insert({ contact_id: X });
    await db.from("business_settings").upsert([{ key: "k", value: {} }]);
    expect(fetchSpy.bodies).toEqual([{ contact_id: X, tenant_id: TENANT_A }, [{ key: "k", value: {}, tenant_id: TENANT_A }]]);
  });
});

describe("plan B — filtro inyectado", () => {
  test("plan B: select/update/delete llevan tenant_id=eq.A; insert y upsert llevan tenant_id A", async () => {
    const { db, requests } = instrumentedTenantDb(TENANT_A);
    expect(db.mode).toBe("filter");
    await db.from("leads").select("id").eq("id", X);
    await db.from("leads").update({ notes: "x" }).eq("id", X);
    await db.from("leads").delete().eq("id", X);
    await db.from("leads").insert({ contact_id: X });
    await db.from("leads").insert([{ contact_id: X }, { contact_id: X, tenant_id: TENANT_A }]).select("id");
    await db.from("business_settings").upsert({ key: "k", value: {} });
    await db.from("contacts").upsert({ id: X, display_name: "x" }, { onConflict: "tenant_id,id" });
    await db.from("leads").select("id", { count: "exact", head: true });
    expect(requests).toHaveLength(8);
    assertAllScoped(requests, TENANT_A);
    expect(requests.map((r) => r.method)).toEqual(["GET", "PATCH", "DELETE", "POST", "POST", "POST", "POST", "HEAD"]);
  });

  test("un .from(t).select() sin filtro explícito lleva el eq de la ONG", async () => {
    const { db, requests } = instrumentedTenantDb(TENANT_A);
    await db.from("contacts").select();
    expect(new URL(requests[0].url).searchParams.getAll("tenant_id")).toEqual([`eq.${TENANT_A}`]);
  });

  test("un filtro extra del llamador se suma (AND), nunca reemplaza el de la ONG", async () => {
    const { db, requests } = instrumentedTenantDb(TENANT_A);
    await db.from("contacts").select("id").or(`tenant_id.eq.${TENANT_B}`).eq("tenant_id", TENANT_B);
    const params = new URL(requests[0].url).searchParams;
    expect(params.getAll("tenant_id")).toContain(`eq.${TENANT_A}`);
  });

  test("assertAllScoped detecta requests sin filtro o con filas ajenas", () => {
    const base = "http://instrumented.invalid/rest/v1/leads";
    expect(() => assertAllScoped([{ method: "GET", url: `${base}?select=id`, body: undefined }], TENANT_A)).toThrow();
    expect(() => assertAllScoped([{ method: "GET", url: `${base}?tenant_id=eq.${TENANT_B}`, body: undefined }], TENANT_A)).toThrow();
    expect(() => assertAllScoped([{ method: "POST", url: base, body: [{ tenant_id: TENANT_A }, {}] }], TENANT_A)).toThrow();
    expect(() => assertAllScoped([{ method: "POST", url: base, body: { tenant_id: TENANT_B } }], TENANT_A)).toThrow();
    expect(() => assertAllScoped([{ method: "PATCH", url: base, body: {} }], TENANT_A)).toThrow();
    expect(() => assertAllScoped([], TENANT_A)).toThrow(); // sin requests no se probó nada
    expect(() => assertAllScoped([{ method: "GET", url: `${base}?tenant_id=eq.${TENANT_A}`, body: undefined }], TENANT_A)).not.toThrow();
  });
});

describe("contrato común (los dos modos)", () => {
  const modes = [
    ["jwt", () => withEnv(JWT_ENV, () => getTenantDb(TENANT_A))],
    ["filter", () => instrumentedTenantDb(TENANT_A).db],
  ] as const;

  test.each(modes)("%s: insert con tenant_id de B → lanza antes de enviar", (_mode, make) => {
    const fetchSpy = recordFetch();
    const db = make();
    expect(() => db.from("leads").insert({ contact_id: X, tenant_id: TENANT_B })).toThrow();
    expect(() => db.from("leads").insert([{ contact_id: X }, { contact_id: X, tenant_id: TENANT_B }])).toThrow();
    expect(() => db.from("business_settings").upsert({ key: "k", value: {}, tenant_id: TENANT_B })).toThrow();
    expect(() => db.from("leads").update({ tenant_id: TENANT_B }).eq("id", X)).toThrow();
    expect(() => db.from("leads").insert({ contact_id: X, tenant_id: null } as never)).toThrow();
    expect(fetchSpy.calls).toHaveLength(0);
  });

  test.each(modes)("%s: upsert que podría pisar una fila de otra ONG (conflicto sin tenant_id) → lanza", (_mode, make) => {
    const db = make();
    expect(() => db.from("contacts").upsert({ id: X, display_name: "x" })).toThrow();
    expect(() => db.from("contacts").upsert({ id: X, display_name: "x" }, { onConflict: "id" })).toThrow();
    // con ignoreDuplicates (ON CONFLICT DO NOTHING) o el conflicto incluyendo tenant_id, sí
    expect(() => db.from("contacts").upsert({ id: X, display_name: "x" }, { ignoreDuplicates: true })).not.toThrow();
    expect(() => db.from("contacts").upsert({ id: X, display_name: "x" }, { onConflict: "tenant_id, id" })).not.toThrow();
  });

  test.each(modes)("%s: filas con getters o toJSON no pueden colar otra ONG", async (mode, make) => {
    const fetchSpy = recordFetch();
    const db = make();
    let n = 0;
    const tricky = {
      contact_id: X,
      get tenant_id() {
        return n++ === 0 ? TENANT_A : TENANT_B;
      },
    };
    const withToJson = { contact_id: X, toJSON: () => ({ contact_id: X, tenant_id: TENANT_B }) };
    expect(() => db.from("leads").insert(withToJson as never)).toThrow();
    // la fila se copia una sola vez a JSON plano: el getter ya no puede cambiar lo que se envía
    await db.from("leads").insert(tricky as never);
    expect(n).toBe(1);
    if (mode === "jwt") expect(fetchSpy.bodies).toEqual([{ contact_id: X, tenant_id: TENANT_A }]);
    // la segunda lectura del getter da B: se rechaza antes de enviar
    expect(() => db.from("leads").insert(tricky as never)).toThrow();
  });

  test.each(modes)("%s: TenantDb no expone rpc, storage, auth ni schema", (_mode, make) => {
    const db = make() as unknown as Record<string, unknown>;
    for (const k of ["rpc", "storage", "auth", "schema", "rest", "supabaseKey", "headers"]) expect(db[k]).toBeUndefined();
    expect(Object.keys(db).sort()).toEqual(["from", "mode", "tenantId"]);
  });

  test.each(modes)("%s: el builder no deja leer ni tocar url, headers, body ni fetch", (_mode, make) => {
    const db = make();
    const q = db.from("leads") as unknown as Record<string, unknown>;
    const sel = db.from("leads").select("id") as unknown as Record<string, unknown>;
    for (const b of [q, sel]) {
      for (const k of ["url", "headers", "fetch", "body", "method", "schema", "setHeader"]) expect(b[k]).toBeUndefined();
      expect(() => {
        b.method = "DELETE";
      }).toThrow();
    }
  });

  test.each(modes)("%s: tabla fuera de TenantTable → lanza", (_mode, make) => {
    const db = make();
    for (const t of ["tenants", "tenant_domains", "tenant_users", "platform_admins", "password_resets", "login_throttle", "tenant_counters", "x"]) {
      expect(() => db.from(t as never)).toThrow();
    }
  });
});

describe("db.ts no expone el cliente crudo", () => {
  test("está en la lista blanca y solo exporta lo de la interfaz", () => {
    expect(PLATFORM_DB_ALLOWLIST.some((a) => a.file === "src/lib/tenant/db.ts")).toBe(true);
    expect(Object.keys(dbModule).sort()).toEqual(
      ["TENANT_TOKEN_RENEW_SEC", "TENANT_TOKEN_TTL_SEC", "TENANT_TABLES", "TenantInactiveError", "filterTenantDbOverFetch", "getTenantDb", "invalidateActiveCache", "signTenantServiceToken", "tenantDbMode"].sort(),
    );
  });

  test("ningún export de db.ts es (ni devuelve) un SupabaseClient", () => {
    const src = readFileSync("src/lib/tenant/db.ts", "utf8");
    // no hay `export` de variables con el cliente ni re-export de supabase-js / platform/db
    expect(src).not.toMatch(/export\s+(const|let|var)\s+\w*(client|Client|platform|Platform)\w*\s*=/);
    expect(src).not.toMatch(/export\s+\*|export\s*\{[^}]*\}\s*from/);
    expect(src).not.toMatch(/export\s+function\s+\w+\([^)]*\)\s*:\s*SupabaseClient/);
    // el escáner ve el uso de platform/db y del secreto (por eso va en la lista blanca)
    const kinds = scanSource("src/lib/tenant/db.ts", src).map((u) => u.kind);
    expect(kinds).toContain("import-platform-db");
    expect(kinds).toContain("jwt-secret");
    expect(kinds).not.toContain("service-key");
  });

  test("instrumented.ts no crea clientes ni usa service_role", () => {
    const src = readFileSync("src/lib/tenant/testing/instrumented.ts", "utf8");
    expect(scanSource("src/lib/tenant/testing/instrumented.ts", src)).toEqual([]);
  });
});

// ── Fix round 1 (review de la Task 8) ─────────────────────────────────────────────────────────────────

/**
 * Los dos modos con el mismo `state` de la ONG (activa, falla, contador de consultas de estado).
 * jwt: fetch global grabador. filter: el fetch propio de instrumentedTenantDb.
 * La caché de "activa" del proceso dura 10 s: los tests que la miran corren con un reloj propio y lejano.
 */
function makeDb(mode: "jwt" | "filter", active = true) {
  const state: TenantState = { active, checks: 0 };
  const spy = recordFetch(state);
  const checks = () => (mode === "jwt" ? spy.checks.length : (state.checks ?? 0));
  if (mode === "jwt") return { db: withEnv(JWT_ENV, () => getTenantDb(TENANT_A)), spy, state, checks, requests: null };
  const inst = instrumentedTenantDb(TENANT_A, state);
  return { db: inst.db, spy, state, checks, requests: inst.requests };
}

let clockOffset = 0;
/** Reloj falso en una hora nueva (lejos de cualquier "activa" que haya quedado en la caché del proceso). */
function freshClock(): number {
  vi.useFakeTimers({ toFake: ["Date"] });
  clockOffset += 3_600_000;
  const t = new Date("2032-01-01T00:00:00Z").getTime() + clockOffset;
  vi.setSystemTime(t);
  return t;
}

describe("Important 1 — el builder no se puede escapar del Proxy", () => {
  const LEGACY = ["__defineGetter__", "__defineSetter__", "__lookupGetter__", "__lookupSetter__"];
  const OBJECT_PROTO = ["constructor", "hasOwnProperty", "isPrototypeOf", "propertyIsEnumerable", "toString", "valueOf", "toLocaleString"];

  test.each(["jwt", "filter"] as const)("%s: solo hay métodos de postgrest-js; nada de Object.prototype ni prototipo", (mode) => {
    const { db } = makeDb(mode);
    const q = db.from("leads") as unknown as Record<string, unknown>;
    const b = db.from("leads").select("*") as unknown as Record<string, unknown>;
    for (const obj of [q, b]) {
      for (const k of [...LEGACY, ...OBJECT_PROTO, "setHeader", "retry", "stripNulls"]) expect(obj[k], k).toBeUndefined();
      expect(Object.getPrototypeOf(obj)).toBeNull();
    }
    expect(typeof b.eq).toBe("function");
    expect(typeof b.then).toBe("function");
  });

  test("filter — prueba 1 del review: un getter metido con __defineGetter__ no puede sacar el filtro", async () => {
    const { db, requests } = makeDb("filter");
    const b = db.from("leads").select("*") as unknown as Record<string, (...a: unknown[]) => unknown>;
    const leaked: unknown[] = []; // si el getter llegara a correr, acá quedaría el builder real
    expect(() =>
      b.__defineGetter__("limit", function (this: unknown) {
        leaked.push(this);
        return () => undefined;
      }),
    ).toThrow(TypeError);
    expect(b.limit).not.toBeUndefined(); // limit sigue siendo el método real
    expect(leaked).toEqual([]);
    await b;
    assertAllScoped(requests!, TENANT_A);
  });

  test.each(["jwt", "filter"] as const)("%s — prueba 2 del review: no se puede obtener el fetch del cliente", async (mode) => {
    const { db, spy } = makeDb(mode);
    const b = db.from("leads").select("*") as unknown as Record<string, unknown>;
    const raw: unknown[] = []; // si el getter llegara a correr, acá quedaría el builder real (con su fetch)
    expect(() =>
      (b.__defineGetter__ as (n: string, f: () => unknown) => void)("eq", function (this: unknown) {
        raw.push(this);
        return () => undefined;
      }),
    ).toThrow(TypeError);
    void b.eq;
    expect(raw).toEqual([]);
    expect(spy.calls.some((c) => c.url.includes("/tenants"))).toBe(false);
    for (const k of ["url", "headers", "fetch", "body", "method"]) expect(b[k]).toBeUndefined();
  });

  test.each(["jwt", "filter"] as const)("%s: no se puede extender, congelar ni redefinir el builder", (mode) => {
    const { db } = makeDb(mode);
    const b = db.from("leads").select("*");
    expect(() => Object.preventExtensions(b)).toThrow(TypeError);
    expect(() => Object.defineProperty(b, "eq", { value: () => 1 })).toThrow(TypeError);
    expect(() => Object.setPrototypeOf(b, {})).toThrow(TypeError);
  });
});

describe("Important 2 — select no puede embeber tablas fuera de las de ONG", () => {
  const REJECTED = [
    "*, tenants(*)",
    "id, t:tenants(*)",
    "id, tenants!inner(*)",
    "id, tenants!inner(id, slug, status)",
    "id, ...tenants(slug)",
    "id, contacts(id, tenants(*))",
    "id,\n  tenants (\n *)",
    'id, "tenants"(*)',
    "id, contacts!tenant_users(*)",
    "id, contacts!tenants(*)",
    "id, tenant_users(*)",
    "id, password_resets(*)",
    "id, login_throttle(*)",
    "id, platform_admins(*)",
    "id, tenant_domains(*)",
    "id, tenant_counters(*)",
    "id, supply_stock(*)",
    "key, tenants(*, tenant_users(*), password_resets(*))",
    "id, contacts(id",
    "id, contacts)id(",
    "id, (x)",
    "id, Contacts(*)",
  ];
  // Embebidos que el código usa HOY (grep de `.select(` con paréntesis en src/, tablas de ONG) y otras formas válidas.
  const ACCEPTED: [string, string][] = [
    ["lead_events", "kind,data,created_at,actor:profiles!lead_events_actor_id_fkey(full_name)"],
    ["finance_movements", "id,kind,amount,occurred_on,description,transfer_group_id,account:finance_accounts(name),category:finance_categories(name),member:members(first_name,last_name)"],
    ["purchases", "id,purchased_on,total,notes,receipt_path,supplier:suppliers(name),account:finance_accounts(name),items:purchase_items(quantity,unit_price,supply:supplies(name,unit))"],
    ["members", "*,contact:contacts(id,display_name,phone,email)"],
    ["leads", "contact_id,notes,contact:contacts(display_name,phone,email)"],
    ["case_events", "*,case:reprocann_cases(id,status,contact:contacts(display_name))"],
    ["leads", "id,channel_source,created_at,contacts(display_name)"],
    ["appointments", "id,starts_at,status,doctors(full_name),contacts(display_name)"],
    ["reprocann_cases", "id,expires_at,contacts(display_name)"],
    ["leads", "id, contacts!inner(display_name)"],
    ["leads", "id, ...contacts(display_name)"],
    ["leads", "count()"],
    ["finance_movements", "amount.sum()"],
    ["leads", "id::text, data->>x"],
    ["leads", "*"],
  ];

  test.each(["jwt", "filter"] as const)("%s: rechaza embebidos fuera de TENANT_TABLES (alias, !hint, !inner, spread, anidados, espacios)", (mode) => {
    const { db, spy } = makeDb(mode);
    for (const sel of REJECTED) {
      expect(() => db.from("leads").select(sel as never), sel).toThrow();
      // también en el select de retorno de insert/update/delete y en un segundo select
      expect(() => db.from("leads").insert({ contact_id: X }).select(sel as never), sel).toThrow();
      expect(() => db.from("leads").update({ notes: "x" }).eq("id", X).select(sel as never), sel).toThrow();
      expect(() => db.from("leads").delete().eq("id", X).select(sel as never), sel).toThrow();
      expect(() => db.from("leads").select("id").select(sel as never), sel).toThrow();
    }
    expect(() => db.from("leads").select(42 as never)).toThrow();
    expect(spy.calls).toHaveLength(0);
  });

  test.each(["jwt", "filter"] as const)("%s: los embebidos de tablas de ONG que usa el código siguen funcionando", async (mode) => {
    const { db, requests } = makeDb(mode);
    for (const [table, sel] of ACCEPTED) {
      expect(() => db.from(table as TenantTableName).select(sel as never), sel).not.toThrow();
      await db.from(table as TenantTableName).select(sel as never);
    }
    if (requests) assertAllScoped(requests, TENANT_A);
  });
});

type TenantTableName = Parameters<ReturnType<typeof getTenantDb>["from"]>[0];

describe("Important 3 — ONG no activa: los dos planes rechazan igual", () => {
  test.each(["jwt", "filter"] as const)("%s: ONG suspendida → cada consulta rechaza con TenantInactiveError y no sale nada", async (mode) => {
    freshClock();
    const { db, spy, requests, checks } = makeDb(mode, false);
    await expect(db.from("leads").select("id")).rejects.toBeInstanceOf(TenantInactiveError);
    await expect(db.from("leads").insert({ contact_id: X })).rejects.toBeInstanceOf(TenantInactiveError);
    await expect(db.from("leads").update({ notes: "x" }).eq("id", X)).rejects.toBeInstanceOf(TenantInactiveError);
    await expect(db.from("leads").delete().eq("id", X)).rejects.toBeInstanceOf(TenantInactiveError);
    expect(spy.calls).toHaveLength(0);
    if (requests) expect(requests).toEqual([]);
    expect(checks()).toBe(4); // el rechazo no se cachea: se vuelve a preguntar cada vez
    if (mode === "jwt") expect(JSON.parse(spy.checks[0])).toEqual({ p_tenant: TENANT_A });
  });

  test.each(["jwt", "filter"] as const)("%s: si la consulta de estado falla (red/HTTP), también rechaza (falla cerrado)", async (mode) => {
    freshClock();
    const { db, state, spy } = makeDb(mode);
    state.fail = "http";
    await expect(db.from("leads").select("id")).rejects.toBeInstanceOf(TenantInactiveError);
    state.fail = "network";
    await expect(db.from("leads").select("id")).rejects.toBeInstanceOf(TenantInactiveError);
    expect(spy.calls).toHaveLength(0);
  });

  test.each(["jwt", "filter"] as const)("%s: 'activa' se cachea ≤ 10 s por ONG; 'no activa' nunca", async (mode) => {
    const t0 = freshClock();
    const { db, state, checks } = makeDb(mode, false);
    await expect(db.from("leads").select("id")).rejects.toBeInstanceOf(TenantInactiveError);
    state.active = true;
    await db.from("leads").select("id"); // el rechazo anterior no quedó cacheado
    const asked = checks();
    state.active = false;
    vi.setSystemTime(t0 + 9_000);
    await db.from("leads").select("id"); // dentro de los 10 s: usa la caché
    expect(checks()).toBe(asked);
    vi.setSystemTime(t0 + 11_000);
    await expect(db.from("leads").select("id")).rejects.toBeInstanceOf(TenantInactiveError);
  });
});

// ── Fix round 2: select con gramática estricta y referencias a relaciones en filtros ───────────────────

describe("Fix round 2 — select: solo caracteres de la gramática permitida", () => {
  // La consulta exacta del re-review: `\"` dentro de un alias entrecomillado desalineaba el parser y PostgREST.
  const REVIEW_QUERY = '"x\\"y":tenant_id,tenants(id,status,tenant_users(*),password_resets(*)),"z\\"w":tenant_id';
  const REJECTED = [
    REVIEW_QUERY,
    '"x\\"y":id', // \" en un alias
    'id,"a\\"b"', // \" en una columna
    'id,contacts("x\\"":id)', // \" dentro de un embebido
    'id,"contacts"(id)', // comillas, aunque la tabla sea de ONG
    '"id"',
    "id,'tenants'(*)", // comillas simples
    "id,`tenants`(*)", // backticks
    "id;tenants(*)",
    "id,%74enants(*)",
    "id,tenänts(*)", // unicode
    "id,contacts(id)\\",
    "id-name",
    "id>x",
    "id,contacts(id)&select=tenants(*)",
    "id,contacts!fk#x(id)",
    // agregado sobre una relación con hint o ruta: lo anterior a `.count` tiene que ser un nombre simple
    "id,x:tenants!inner.count()",
    "tenants!inner.count()",
    "contacts.tenants.count()",
    "tenants!fk.sum()",
  ];
  const ACCEPTED = ["*", "id", "id,data->>x", "id,data->x->>y", "id::text", "a:id", "count()", "amount.sum()", "id, contacts!inner(display_name)", "id,\n contacts (\n display_name )"];

  test.each(["jwt", "filter"] as const)("%s: la consulta del re-review y cualquier carácter fuera de la gramática lanzan", (mode) => {
    const { db, spy } = makeDb(mode);
    for (const sel of REJECTED) {
      expect(() => db.from("business_settings").select(sel as never), sel).toThrow();
      expect(() => db.from("leads").insert({ contact_id: X }).select(sel as never), sel).toThrow();
      expect(() => db.from("business_settings").upsert({ key: "k", value: {} }).select(sel as never), sel).toThrow();
      expect(() => db.from("leads").update({ notes: "x" }).eq("id", X).select(sel as never), sel).toThrow();
    }
    expect(spy.calls).toHaveLength(0);
  });

  test.each(["jwt", "filter"] as const)("%s: las formas válidas siguen pasando", (mode) => {
    const { db } = makeDb(mode);
    for (const sel of ACCEPTED) expect(() => db.from("leads").select(sel as never), sel).not.toThrow();
  });

  // Los selects multilínea y de plantilla reales del panel (con las constantes ya interpoladas): inbox-data.ts,
  // leads-lista/actions.ts, socios/actions.ts y expedientes/actions.ts. Tienen que pasar la gramática tal cual.
  const LEAD_COLS = "id,status,classification,channel_source,created_at,converted_member_id";
  const ASSIGNEE = "assignee:profiles!leads_assigned_to_fkey(id,full_name)";
  const CONTACT_COLS = "display_name,phone,email";
  const REAL_SELECTS: [string, string, string][] = [
    ["inbox-data.ts (con búsqueda)", "leads", `${LEAD_COLS},contacts!inner(display_name,phone,email),${ASSIGNEE}`],
    ["inbox-data.ts (sin búsqueda)", "leads", `${LEAD_COLS},contacts(display_name,phone,email),${ASSIGNEE}`],
    [
      "leads-lista/actions.ts (detalle)",
      "leads",
      `${LEAD_COLS},contact_id,notes,codigo_vinculacion,numero_tramite,dni,edad,domicilio,localidad,provincia,medico_tratante,medico_matricula,diagnostico,dj_firma,dj_firmada_at,dj_version,contact:contacts(${CONTACT_COLS}),${ASSIGNEE}`,
    ],
    ["leads-lista/actions.ts (eventos)", "lead_events", "kind,data,created_at,actor:profiles!lead_events_actor_id_fkey(full_name)"],
    [
      "socios/actions.ts",
      "members",
      "id,contact_id,first_name,last_name,dni,status,joined_at,next_due_date,fee_amount,fee_period,cultivation_active,contact:contacts(display_name,phone,email)",
    ],
    [
      "expedientes/actions.ts (listado)",
      "reprocann_cases",
      "id,contact_id,member_id,doctor_id,status,approved_at,expires_at,created_at,contact:contacts(display_name,phone,email)",
    ],
    [
      "expedientes/actions.ts (detalle)",
      "reprocann_cases",
      "*,contact:contacts(id,display_name,phone,email),member:members(id,first_name,last_name),doctor:doctors(id,full_name),appointment:appointments(id,starts_at)",
    ],
  ];

  test.each(["jwt", "filter"] as const)("%s: los 7 selects reales del panel pasan la gramática", (mode) => {
    const { db } = makeDb(mode);
    for (const [where, table, sel] of REAL_SELECTS) {
      expect(() => db.from(table as never).select(sel as never), where).not.toThrow();
      // y con saltos de línea e indentación (como quedan en el código fuente)
      expect(() => db.from(table as never).select(`\n      ${sel.replaceAll(",", ",\n      ")}\n    ` as never), where).not.toThrow();
    }
  });
});

describe("Fix round 2 — filtros y order no pueden nombrar relaciones fuera de las tablas de ONG", () => {
  test.each(["jwt", "filter"] as const)("%s: columnas con relación ajena, caracteres raros o referencedTable ajeno → lanzan", (mode) => {
    const { db, spy } = makeDb(mode);
    const q = () => db.from("leads").select("id, contacts(display_name)");
    const bad: [string, () => unknown][] = [
      ["eq tenants.status", () => q().eq("tenants.status" as never, "active" as never)],
      ["neq tenant_users.x", () => q().neq("tenant_users.login_email" as never, "x" as never)],
      ["in password_resets", () => q().in("password_resets.id" as never, [] as never)],
      ["is tenants.x", () => q().is("tenants.deleted_at" as never, null)],
      ["filter tenants.status", () => q().filter("tenants.status" as never, "eq", "active")],
      ["not tenants.status", () => q().not("tenants.status" as never, "eq", "active")],
      ["match tenants.status", () => q().match({ "tenants.status": "active" } as never)],
      ["order tenants(name)", () => q().order("tenants(name)" as never)],
      ["order referencedTable", () => q().order("name" as never, { referencedTable: "tenants" })],
      ["order foreignTable", () => q().order("name" as never, { foreignTable: "tenants" } as never)],
      ["limit referencedTable", () => q().limit(1, { referencedTable: "tenants" })],
      ["range referencedTable", () => q().range(0, 1, { referencedTable: "tenant_users" })],
      ["or referencedTable", () => q().or("status.eq.active", { referencedTable: "tenants" })],
      ["eq con comillas", () => q().eq('"tenants".status' as never, "x" as never)],
      ["eq con backslash", () => q().eq("id\\" as never, "x" as never)],
      ["textSearch tenants", () => q().textSearch("tenants.name" as never, "x")],
    ];
    for (const [name, run] of bad) expect(run, name).toThrow();
    expect(spy.calls).toHaveLength(0);
  });

  test.each(["jwt", "filter"] as const)("%s: filtros de columnas propias, JSON y de embebidos de ONG siguen andando", async (mode) => {
    const { db, requests } = makeDb(mode);
    const q = () => db.from("leads").select("id, contacts(display_name)");
    await q().eq("id", X);
    await q().eq("contacts.display_name" as never, "x" as never);
    await q().filter("data->>status" as never, "eq", "x");
    await q().order("created_at", { ascending: false }).order("display_name" as never, { referencedTable: "contacts" });
    await q().limit(5, { referencedTable: "contacts" }).range(0, 4);
    await q().or("display_name.ilike.%a b%,email.ilike.*x*", { referencedTable: "contacts" });
    await q().match({ id: X });
    if (requests) assertAllScoped(requests, TENANT_A);
  });
});
