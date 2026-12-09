import { readFileSync } from "node:fs";
import { afterEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({})); // storage.ts es server-only; acá corre en Node
// Cupos: por defecto hay lugar; el test de cupo lo hace lanzar QuotaError.
const quota = vi.hoisted(() => ({ block: false, sizes: [] as number[] }));
vi.mock("@/lib/usage/quotas", async (orig) => {
  const actual = await orig<typeof import("@/lib/usage/quotas")>();
  return {
    ...actual,
    assertQuota: async (_t: string, kind: "staff" | "members" | "storage", delta?: number) => {
      quota.sizes.push(delta ?? 1);
      if (quota.block) throw new actual.QuotaError(kind);
    },
  };
});

import * as storageModule from "./storage";
import { getTenantStorage, PRIVATE_BUCKETS, PUBLIC_BUCKETS, SIGNED_URL_MAX_TTL_SEC, type TenantBucket } from "./storage";
import { TenantInactiveError } from "./db";
import { PLATFORM_TENANT_ID } from "./constants";
import { scanSource } from "@/lib/platform/ast-scan";
import { PLATFORM_DB_ALLOWLIST } from "@/lib/platform/allowlist";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const URL_BASE = "http://supabase.test";
const SECRET = "secreto-de-prueba-con-al-menos-32-caracteres!!";
const SERVICE_KEY = "clave-de-servicio-de-prueba";
const ANON_KEY = "clave-anonima-de-prueba";
const BASE = { NEXT_PUBLIC_SUPABASE_URL: URL_BASE, NEXT_PUBLIC_SUPABASE_ANON_KEY: ANON_KEY, SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY };
const ENVS = {
  jwt: { ...BASE, TENANT_DB_MODE: "jwt", SUPABASE_JWT_SECRET: SECRET },
  filter: { ...BASE, TENANT_DB_MODE: "filter" },
} as const;
const MODES = ["jwt", "filter"] as const;
type Mode = (typeof MODES)[number];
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

type Call = { url: string; method: string; headers: Headers; body: unknown };

/**
 * fetch simulado: graba cada llamada a Storage y responde como la API. `rpc/tenant_is_active` se responde con
 * `state.active` y se cuenta aparte. `state.storageStatus` fuerza un error de Storage.
 */
function fakeFetch(state: { active: boolean; storageStatus?: number; uploadKey?: string; missing?: boolean } = { active: true }) {
  const calls: Call[] = [];
  const checks: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/rest/v1/rpc/tenant_is_active")) {
        checks.push(String(init?.body));
        return new Response(JSON.stringify(state.active), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      const body = typeof init?.body === "string" ? JSON.parse(init.body) : init?.body;
      calls.push({ url, method: init?.method ?? "GET", headers: new Headers(init?.headers), body });
      const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json" } });
      if (state.storageStatus) return json({ statusCode: String(state.storageStatus), error: "x", message: "falla simulada" }, 400);
      const path = new URL(url).pathname;
      if (path.startsWith("/storage/v1/object/upload/sign/") && init?.method === "POST") return json({ url: `${path.slice("/storage/v1".length)}?token=TOK` });
      if (path.startsWith("/storage/v1/object/info/")) return state.missing ? json({ statusCode: "404", error: "not_found", message: "no" }, 404) : json({ id: "i", name: "n", size: 4321, content_type: "application/pdf" });
      if (path.startsWith("/storage/v1/object/sign/")) return json({ signedURL: `${path.slice("/storage/v1".length)}?token=t` });
      if (init?.method === "DELETE") return json([]);
      if (init?.method === "POST" || init?.method === "PUT") {
        const key = state.uploadKey ?? path.slice("/storage/v1/object/".length);
        return json({ Key: key, Id: "id" });
      }
      return json({});
    }),
  );
  return { calls, checks };
}

let clockOffset = 0;
/** Reloj falso en una hora nueva: la caché de "ONG activa" del proceso no arrastra resultados entre tests. */
function freshClock(): void {
  vi.useFakeTimers({ toFake: ["Date"] });
  clockOffset += 3_600_000;
  vi.setSystemTime(new Date("2033-01-01T00:00:00Z").getTime() + clockOffset);
}

function make(mode: Mode, state?: Parameters<typeof fakeFetch>[0]) {
  freshClock();
  const spy = fakeFetch(state);
  const storage = withEnv(ENVS[mode], () => getTenantStorage(A));
  return { storage, spy };
}

const decode = (part: string) => JSON.parse(Buffer.from(part, "base64url").toString("utf8"));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** Rutas que nunca son de A: de B, traversal, codificadas, absolutas, con barras invertidas, nulos o unicode. */
const BAD_FULL_PATHS = [
  `${B}/x.pdf`,
  `x.pdf`,
  `docs/x.pdf`,
  `${A}`,
  `${A}/`,
  `/${A}/x.pdf`,
  `${A}//x.pdf`,
  `${A}/x.pdf/`,
  `${A}/../${B}/x.pdf`,
  `${A}/docs/../../${B}/x.pdf`,
  `${A}/./x.pdf`,
  `${A}/..`,
  `${A}/...`,
  `${A}/%2e%2e/${B}/x.pdf`,
  `${A}/%2E%2E/x.pdf`,
  `${A}/x%2fy.pdf`,
  `${A}\\..\\${B}\\x.pdf`,
  `${A}/x\\y.pdf`,
  `${A}/x\u0000.pdf`,
  `${A}/x\n.pdf`,
  `${A}/año.pdf`,
  `${A}/x∕y.pdf`, // barra de división unicode
  `${A}/．．/x.pdf`, // puntos de ancho completo
  `${A.toUpperCase()}/x.pdf`,
  `${A} /x.pdf`,
  `${A}/x .pdf`,
  `${A}/${"a".repeat(600)}.pdf`,
];

describe("getTenantStorage — falla cerrado", () => {
  test.each(MODES)("%s: tenant inválido, vacío o _platform → lanza", (mode) => {
    for (const id of ["", "x", `${A} `, A.toUpperCase(), PLATFORM_TENANT_ID]) {
      expect(() => withEnv(ENVS[mode], () => getTenantStorage(id)), id).toThrow();
    }
  });

  test("sin TENANT_DB_MODE, con valor inválido, jwt sin secreto o filter sin clave de servicio → lanza", () => {
    for (const env of [{ ...BASE }, { ...BASE, TENANT_DB_MODE: "x" }, { ...BASE, TENANT_DB_MODE: "jwt" }, { ...ENVS.jwt, SUPABASE_JWT_SECRET: "corto" }]) {
      expect(() => withEnv(env, () => getTenantStorage(A))).toThrow();
    }
    const noKey: Record<string, string> = { ...ENVS.filter };
    delete noKey.SUPABASE_SERVICE_ROLE_KEY;
    expect(() => withEnv(noKey, () => getTenantStorage(A))).toThrow();
  });

  test("buckets: 3 públicos y 2 privados, sin repetidos", () => {
    expect([...PUBLIC_BUCKETS].sort()).toEqual(["doctor-photos", "landing-media", "strain-images"]);
    expect([...PRIVATE_BUCKETS].sort()).toEqual(["finance-receipts", "org-documents"]);
    expect(SIGNED_URL_MAX_TTL_SEC).toBe(300);
  });
});

describe("rutas: nada fuera de la carpeta de la ONG llega a Storage", () => {
  test.each(MODES)("%s: remove/signedUrl/publicUrl con ruta de B, ../, %%2e%%2e o sin prefijo → lanza sin llamar a Storage", async (mode) => {
    const { storage, spy } = make(mode);
    for (const p of BAD_FULL_PATHS) {
      await expect(storage.remove("org-documents", [p]), `remove ${JSON.stringify(p)}`).rejects.toThrow();
      await expect(storage.remove("org-documents", [`${A}/ok.pdf`, p]), `remove mezclado ${JSON.stringify(p)}`).rejects.toThrow();
      await expect(storage.signedUrl("org-documents", p, 60), `signedUrl ${JSON.stringify(p)}`).rejects.toThrow();
      expect(() => storage.publicUrl("landing-media", p), `publicUrl ${JSON.stringify(p)}`).toThrow();
    }
    expect(spy.calls).toEqual([]);
    expect(spy.checks).toEqual([]);
  });

  test.each(MODES)("%s: upload devuelve <A>/<relPath> y nunca acepta relPath con prefijo de B", async (mode) => {
    const { storage, spy } = make(mode);
    expect(await storage.upload("org-documents", "estatuto/x.pdf", new Blob(["x"]), { contentType: "application/pdf" })).toBe(`${A}/estatuto/x.pdf`);
    // relPath que ya trae el prefijo propio: no se duplica
    expect(await storage.upload("org-documents", `${A}/estatuto/y.pdf`, new ArrayBuffer(1))).toBe(`${A}/estatuto/y.pdf`);
    const urls = spy.calls.map((c) => decodeURIComponent(new URL(c.url).pathname));
    expect(urls).toEqual([`/storage/v1/object/org-documents/${A}/estatuto/x.pdf`, `/storage/v1/object/org-documents/${A}/estatuto/y.pdf`]);
    spy.calls.length = 0;
    const badRel = [`${B}/x.pdf`, `${B}`, `${A}`, "", "/x.pdf", "../x.pdf", `x/../../${B}/y.pdf`, "%2e%2e/x.pdf", "x\\y.pdf", "x\u0000.pdf", "año.pdf", "x//y.pdf", "x/", "...", `${A.toUpperCase()}/x.pdf`];
    for (const rel of badRel) {
      await expect(storage.upload("org-documents", rel, new Blob(["x"])), `upload ${JSON.stringify(rel)}`).rejects.toThrow();
    }
    expect(spy.calls).toEqual([]);
  });

  test.each(MODES)("%s: bucket desconocido o de tipo equivocado → lanza sin llamar a Storage", async (mode) => {
    const { storage, spy } = make(mode);
    for (const b of ["otro", "", "org-documents/..", "ORG-DOCUMENTS", "__proto__"]) {
      await expect(storage.upload(b as TenantBucket, "x.pdf", new Blob(["x"])), b).rejects.toThrow();
      await expect(storage.remove(b as TenantBucket, [`${A}/x.pdf`]), b).rejects.toThrow();
      await expect(storage.signedUrl(b as TenantBucket, `${A}/x.pdf`, 60), b).rejects.toThrow();
      expect(() => storage.publicUrl(b as TenantBucket, `${A}/x.pdf`), b).toThrow();
    }
    expect(spy.calls).toEqual([]);
  });

  test.each(MODES)("%s: signedUrl en bucket público o con ttl 301 → lanza", async (mode) => {
    const { storage, spy } = make(mode);
    for (const b of PUBLIC_BUCKETS) await expect(storage.signedUrl(b, `${A}/x.webp`, 60), b).rejects.toThrow();
    for (const ttl of [301, 0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, "60" as unknown as number]) {
      await expect(storage.signedUrl("org-documents", `${A}/x.pdf`, ttl), String(ttl)).rejects.toThrow();
    }
    expect(spy.calls).toEqual([]);
  });

  test.each(MODES)("%s: publicUrl solo en buckets públicos", (mode) => {
    const { storage } = make(mode);
    for (const b of PRIVATE_BUCKETS) expect(() => storage.publicUrl(b, `${A}/x.pdf`), b).toThrow();
    expect(storage.publicUrl("landing-media", `${A}/hero/x.webp`)).toBe(`${URL_BASE}/storage/v1/object/public/landing-media/${A}/hero/x.webp`);
  });

  test.each(MODES)("%s: remove sin rutas o con demasiadas → lanza", async (mode) => {
    const { storage, spy } = make(mode);
    await expect(storage.remove("org-documents", [])).rejects.toThrow();
    await expect(storage.remove("org-documents", "x" as unknown as string[])).rejects.toThrow();
    await expect(storage.remove("org-documents", Array.from({ length: 101 }, (_, i) => `${A}/x${i}.pdf`))).rejects.toThrow();
    expect(spy.calls).toEqual([]);
  });
});

describe("operaciones válidas", () => {
  test.each(MODES)("%s: firma con ttl ≤ 300 y devuelve la URL completa; remove manda solo rutas de A", async (mode) => {
    const { storage, spy } = make(mode);
    const url = await storage.signedUrl("finance-receipts", `${A}/2031-02/x.pdf`, 300);
    expect(url.startsWith(`${URL_BASE}/storage/v1/object/sign/finance-receipts/${A}/2031-02/x.pdf?token=`)).toBe(true);
    expect(spy.calls[0].body).toEqual({ expiresIn: 300 });
    await storage.remove("org-documents", [`${A}/a.pdf`, `${A}/b/c.pdf`]);
    expect(spy.calls[1].method).toBe("DELETE");
    expect(spy.calls[1].body).toEqual({ prefixes: [`${A}/a.pdf`, `${A}/b/c.pdf`] });
  });

  test.each(MODES)("%s: upload sin upsert por defecto; con upsert lo pide", async (mode) => {
    const { storage, spy } = make(mode);
    await storage.upload("doctor-photos", "x.webp", new Blob(["x"]), { contentType: "image/webp" });
    await storage.upload("doctor-photos", "y.webp", new Blob(["x"]), { upsert: true });
    expect(spy.calls[0].headers.get("x-upsert")).toBe("false");
    expect(spy.calls[1].headers.get("x-upsert")).toBe("true");
  });

  test.each(MODES)("%s: cacheControl llega a Storage; valores raros lanzan sin llamar a Storage", async (mode) => {
    const { storage, spy } = make(mode);
    await storage.upload("landing-media", "hero/x.webp", new ArrayBuffer(1), { contentType: "image/webp", cacheControl: "31536000" });
    expect(spy.calls[0].headers.get("cache-control")).toBe("max-age=31536000");
    spy.calls.length = 0;
    for (const v of ["0", "-1", "31536001", "1.5", "max-age=60", "60, public", "", " 60", 60 as unknown as string]) {
      await expect(storage.upload("landing-media", "hero/y.webp", new ArrayBuffer(1), { cacheControl: v }), JSON.stringify(v)).rejects.toThrow(/cacheControl/);
    }
    expect(spy.calls).toEqual([]);
  });

  test.each(MODES)("%s: si Storage devuelve otra ruta que la pedida → lanza", async (mode) => {
    const { storage } = make(mode, { active: true, uploadKey: `org-documents/${B}/x.pdf` });
    await expect(storage.upload("org-documents", "x.pdf", new Blob(["x"]))).rejects.toThrow();
  });

  test.each(MODES)("%s: un error de Storage se propaga (no se traga)", async (mode) => {
    const { storage } = make(mode, { active: true, storageStatus: 403 });
    await expect(storage.upload("org-documents", "x.pdf", new Blob(["x"]))).rejects.toThrow();
    await expect(storage.remove("org-documents", [`${A}/x.pdf`])).rejects.toThrow();
    await expect(storage.signedUrl("org-documents", `${A}/x.pdf`, 60)).rejects.toThrow();
  });

  test.each(MODES)("%s: ONG no activa → TenantInactiveError y no se llama a Storage", async (mode) => {
    const { storage, spy } = make(mode, { active: false });
    await expect(storage.upload("org-documents", "x.pdf", new Blob(["x"]))).rejects.toBeInstanceOf(TenantInactiveError);
    await expect(storage.remove("org-documents", [`${A}/x.pdf`])).rejects.toBeInstanceOf(TenantInactiveError);
    await expect(storage.signedUrl("org-documents", `${A}/x.pdf`, 60)).rejects.toBeInstanceOf(TenantInactiveError);
    expect(spy.calls).toEqual([]);
    expect(spy.checks.length).toBe(3); // un "no activa" nunca se guarda en caché
  });
});

describe("cupo de almacenamiento", () => {
  afterEach(() => {
    quota.block = false;
    quota.sizes = [];
  });
  test.each(MODES)("%s: upload rechazado por cupo no sube el archivo; el chequeo cuenta los bytes del archivo", async (mode) => {
    quota.sizes = [];
    const { storage, spy } = make(mode);
    await storage.upload("org-documents", "a.pdf", new Blob(["12345"]));
    expect(quota.sizes).toEqual([5]);
    quota.block = true;
    spy.calls.length = 0;
    await expect(storage.upload("org-documents", "b.pdf", new ArrayBuffer(8))).rejects.toMatchObject({ code: "cupo_almacenamiento" });
    expect(spy.calls).toEqual([]);
  });
});

describe("credenciales de cada modo", () => {
  test("jwt: cada pedido a Storage va con el JWT tenant_service de A y la clave anónima; nunca con la de servicio", async () => {
    const { storage, spy } = make("jwt");
    await storage.upload("org-documents", "x.pdf", new Blob(["x"]));
    await storage.signedUrl("org-documents", `${A}/x.pdf`, 60);
    await storage.remove("org-documents", [`${A}/x.pdf`]);
    for (const c of spy.calls) {
      expect(c.headers.get("apikey")).toBe(ANON_KEY);
      const auth = c.headers.get("Authorization") ?? "";
      expect(auth).not.toContain(SERVICE_KEY);
      const [head, body] = auth.replace(/^Bearer /, "").split(".");
      expect(decode(head)).toEqual({ alg: "HS256", typ: "JWT" });
      const claims = decode(body);
      expect([claims.role, claims.tenant_id]).toEqual(["tenant_service", A]);
      expect(claims.exp - claims.iat).toBe(30);
    }
  });

  test("filter: los pedidos a Storage van con la clave de servicio (el aislamiento es la ruta validada)", async () => {
    const { storage, spy } = make("filter");
    await storage.upload("org-documents", "x.pdf", new Blob(["x"]));
    expect(spy.calls[0].headers.get("Authorization")).toBe(`Bearer ${SERVICE_KEY}`);
  });
});

describe("storage.ts no expone el cliente crudo", () => {
  test("está en la lista blanca y solo exporta lo de la interfaz", () => {
    expect(PLATFORM_DB_ALLOWLIST.some((a) => a.file === "src/lib/tenant/storage.ts")).toBe(true);
    expect(Object.keys(storageModule).sort()).toEqual(["PRIVATE_BUCKETS", "PUBLIC_BUCKETS", "SIGNED_URL_MAX_TTL_SEC", "getTenantStorage", "invalidateStorageActiveCache"].sort());
  });

  test.each(MODES)("%s: createUploadUrl da la ruta de la ONG y el token, y cuenta el cupo con el tamaño", async (mode) => {
    const { storage } = make(mode);
    quota.sizes = [];
    expect(await storage.createUploadUrl("org-documents", "estatuto/x.pdf", 5000)).toEqual({ path: `${A}/estatuto/x.pdf`, token: "TOK" });
    expect(quota.sizes).toEqual([5000]);
  });
  test.each(MODES)("%s: createUploadUrl rechaza rutas ajenas, tamaños inválidos y cupo lleno", async (mode) => {
    const { storage, spy } = make(mode);
    await expect(storage.createUploadUrl("org-documents", `${B}/x.pdf`, 10)).rejects.toThrow();
    await expect(storage.createUploadUrl("org-documents", "../x.pdf", 10)).rejects.toThrow();
    await expect(storage.createUploadUrl("org-documents", "x.pdf", 0)).rejects.toThrow("sizeBytes");
    quota.block = true;
    await expect(storage.createUploadUrl("org-documents", "x.pdf", 10)).rejects.toThrow();
    quota.block = false;
    expect(spy.calls).toEqual([]);
  });
  test.each(MODES)("%s: stat devuelve el tamaño real y null si el objeto no existe", async (mode) => {
    const { storage } = make(mode);
    expect(await storage.stat("org-documents", `${A}/estatuto/x.pdf`)).toEqual({ size: 4321, contentType: "application/pdf" });
    const m = make(mode, { active: true, missing: true });
    expect(await m.storage.stat("org-documents", `${A}/estatuto/x.pdf`)).toBeNull();
    await expect(m.storage.stat("org-documents", `${B}/estatuto/x.pdf`)).rejects.toThrow();
  });

  test.each(MODES)("%s: el handle solo tiene upload/createUploadUrl/stat/remove/signedUrl/publicUrl, sin prototipo y congelado", (mode) => {
    const { storage } = make(mode);
    expect(Object.keys(storage).sort()).toEqual(["createUploadUrl", "publicUrl", "remove", "signedUrl", "stat", "upload"]);
    expect(Object.getPrototypeOf(storage)).toBeNull();
    expect(Object.isFrozen(storage)).toBe(true);
    const s = storage as unknown as Record<string, unknown>;
    for (const k of ["client", "storage", "from", "rpc", "auth", "list", "download", "move", "copy", "constructor", "toString"]) expect(s[k], k).toBeUndefined();
  });

  test("ningún export de storage.ts es (ni devuelve) un SupabaseClient o StorageClient", () => {
    const src = readFileSync("src/lib/tenant/storage.ts", "utf8");
    expect(src).not.toMatch(/export\s+(const|let|var)\s+\w*(client|Client|platform|Platform)\w*\s*=/);
    expect(src).not.toMatch(/export\s+\*|export\s*\{[^}]*\}\s*from/);
    expect(src).not.toMatch(/export\s+function\s+\w+\([^)]*\)\s*:\s*(SupabaseClient|StorageClient|StorageFileApi)/);
    const kinds = scanSource("src/lib/tenant/storage.ts", src).map((u) => u.kind);
    expect(kinds).toContain("import-platform-db");
    expect(kinds).not.toContain("service-key");
  });
});
