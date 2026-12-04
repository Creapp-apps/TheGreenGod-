import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({})); // db.ts es server-only; acá corre en Node

import * as dbModule from "./db";
import { getTenantDb, signTenantServiceToken, TENANT_TOKEN_RENEW_SEC, TENANT_TOKEN_TTL_SEC, tenantDbMode } from "./db";
import { PLATFORM_TENANT_ID } from "./constants";
import { assertAllScoped, instrumentedTenantDb } from "./testing/instrumented";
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

/** Reemplaza el fetch global por uno que graba y responde `[]`. */
function recordFetch() {
  const calls: { url: string; headers: Headers }[] = [];
  const bodies: unknown[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), headers: new Headers(init?.headers) });
      if (init?.body) bodies.push(JSON.parse(String(init.body)));
      return new Response("[]", { status: 200, headers: { "Content-Type": "application/json" } });
    }),
  );
  return {
    calls,
    bodies,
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
    const bodies: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_i: RequestInfo | URL, init?: RequestInit) => {
        bodies.push(JSON.parse(String(init?.body)));
        return new Response("[]", { status: 201 });
      }),
    );
    await db.from("leads").insert({ contact_id: X });
    await db.from("business_settings").upsert([{ key: "k", value: {} }]);
    expect(bodies).toEqual([{ contact_id: X, tenant_id: TENANT_A }, [{ key: "k", value: {}, tenant_id: TENANT_A }]]);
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
      ["TENANT_TOKEN_RENEW_SEC", "TENANT_TOKEN_TTL_SEC", "TENANT_TABLES", "filterTenantDbOverFetch", "getTenantDb", "signTenantServiceToken", "tenantDbMode"].sort(),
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
