import { randomUUID } from "node:crypto";
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { TenantInactiveError } from "@/lib/tenant/db";
import { getTenantStorage, type TenantBucket, type TenantStorage } from "@/lib/tenant/storage";
import { getDb } from "./db";
import { asUser, cleanupTenants, seedTenants, TENANTS, type Seeded } from "./fixtures";
import { collectIsolationGaps, gapKey, PLATFORM_BUCKETS } from "./guard";
import { localEnv, signTenantServiceJwt } from "./rest";

vi.mock("server-only", () => ({})); // tenant/db.ts y tenant/storage.ts son server-only; acá corre en Node

// Storage por prefijo de ONG (spec §6.4, §12.7), por la API real de Storage del stack local.
// Cada bucket sale de storage.buckets (no de una lista a mano): un bucket nuevo entra solo en la prueba.

const A = TENANTS.A.id;
const B = TENANTS.B.id;
const C = TENANTS.C.id;
const RUN = `iso-${randomUUID().slice(0, 8)}`;

type Bucket = { id: string; public: boolean };
type Resp = { status: number; body: unknown };

let db: Client;
let seeded: Seeded;
let buckets: Bucket[] = [];
const created: { bucket: string; name: string }[] = [];

function storageUrl(path: string): string {
  return `${localEnv().API_URL}/storage/v1/${path}`;
}

/** token null = anónimo (solo apikey). */
async function call(token: string | null, method: string, path: string, body?: BodyInit | object, headers: Record<string, string> = {}): Promise<Resp> {
  const h: Record<string, string> = { apikey: localEnv().ANON_KEY, ...headers };
  if (token) h.Authorization = `Bearer ${token}`;
  let payload: BodyInit | undefined;
  if (body !== undefined && (typeof body === "string" || body instanceof Uint8Array)) payload = body as BodyInit;
  else if (body !== undefined) {
    payload = JSON.stringify(body);
    h["Content-Type"] = "application/json";
  }
  const res = await fetch(storageUrl(path), { method, headers: h, body: payload });
  const text = await res.text();
  let parsed: unknown = text;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    /* texto plano (descarga) */
  }
  return { status: res.status, body: parsed };
}

const enc = (p: string) => p.split("/").map(encodeURIComponent).join("/");
const upload = (token: string | null, bucket: string, name: string, upsert = false) =>
  call(token, "POST", `object/${bucket}/${enc(name)}`, `contenido ${name}`, { "Content-Type": "text/plain", "x-upsert": String(upsert) });
const download = (token: string | null, bucket: string, name: string) => call(token, "GET", `object/authenticated/${bucket}/${enc(name)}`);
const list = (token: string | null, bucket: string, prefix: string) => call(token, "POST", `object/list/${bucket}`, { prefix, limit: 100 });
const removeObj = (token: string | null, bucket: string, name: string) => call(token, "DELETE", `object/${bucket}`, { prefixes: [name] });
const sign = (token: string | null, bucket: string, name: string) => call(token, "POST", `object/sign/${bucket}/${enc(name)}`, { expiresIn: 60 });

async function objectExists(bucket: string, name: string): Promise<boolean> {
  const { rowCount } = await db.query("select 1 from storage.objects where bucket_id = $1 and name = $2", [bucket, name]);
  return (rowCount ?? 0) > 0;
}

const ok = (r: Resp) => r.status >= 200 && r.status < 300;
const names = (r: Resp) => (Array.isArray(r.body) ? (r.body as { name: string }[]).map((o) => o.name) : []);
const tok = (key: `${"A" | "B" | "C"}:${"presidente" | "paciente"}`) => seeded.users[key].token;

/** Objeto de A sembrado con la service_role (para probar lecturas/borrados ajenos sin depender de la política de A). */
async function seedObject(bucket: string, tenant: string, file: string): Promise<string> {
  const name = `${tenant}/${RUN}/${file}`;
  const r = await upload(localEnv().SERVICE_ROLE_KEY, bucket, name);
  if (!ok(r)) throw new Error(`service_role no pudo sembrar ${bucket}/${name}: ${r.status} ${JSON.stringify(r.body)}`);
  created.push({ bucket, name });
  return name;
}

beforeAll(async () => {
  db = await getDb();
  // los buckets de plataforma (platform-exports, 0048) no tienen acceso por prefijo de ONG a propósito: platform-core.db.test.ts
  // prueba que ningún rol de la ONG los ve
  buckets = (await db.query<Bucket>("select id, public from storage.buckets where id <> all($1::text[]) order by id", [[...PLATFORM_BUCKETS]])).rows;
  seeded = await seedTenants();
});

afterAll(async () => {
  // limpieza por la API (borra también el archivo físico) con la service_role
  for (const b of buckets) {
    const { rows } = await db.query<{ name: string }>("select name from storage.objects where bucket_id = $1 and name like $2", [b.id, `%${RUN}%`]);
    if (rows.length) await call(localEnv().SERVICE_ROLE_KEY, "DELETE", `object/${b.id}`, { prefixes: rows.map((r) => r.name) });
  }
  await db.end();
  await cleanupTenants();
});

describe("storage por prefijo de ONG", () => {
  test("hay buckets para probar", () => {
    expect(buckets.length).toBeGreaterThan(0);
  });

  test("la guardia no reporta buckets sin política por prefijo", async () => {
    const gaps = (await collectIsolationGaps(db)).map(gapKey).filter((k) => k.startsWith("bucket_no_prefix_policy:"));
    expect(gaps).toEqual([]);
  });

  test("A sube, lee, lista, firma y borra bajo su prefijo en cada bucket", async () => {
    for (const b of buckets) {
      const name = `${A}/${RUN}/propio-${b.id}.txt`;
      const up = await upload(tok("A:presidente"), b.id, name);
      expect(up.status, `${b.id}: subida propia ${JSON.stringify(up.body)}`).toBe(200);
      created.push({ bucket: b.id, name });
      expect((await download(tok("A:presidente"), b.id, name)).status, `${b.id}: lectura propia`).toBe(200);
      expect(names(await list(tok("A:presidente"), b.id, `${A}/${RUN}`)), `${b.id}: listado propio`).toContain(`propio-${b.id}.txt`);
      expect(ok(await sign(tok("A:presidente"), b.id, name)), `${b.id}: URL firmada propia`).toBe(true);
      const del = await removeObj(tok("A:presidente"), b.id, name);
      expect(ok(del), `${b.id}: borrado propio`).toBe(true);
      expect(await objectExists(b.id, name), `${b.id}: el objeto propio se borró`).toBe(false);
    }
  });

  test("B no lista, lee, firma, sobrescribe ni borra objetos de A", async () => {
    for (const b of buckets) {
      const name = await seedObject(b.id, A, `ajeno-${b.id}.txt`);
      const bTok = tok("B:presidente");
      expect(ok(await download(bTok, b.id, name)), `${b.id}: B lee A (public=${b.public})`).toBe(b.public);
      expect(names(await list(bTok, b.id, `${A}/${RUN}`)), `${b.id}: B lista A`).toEqual([]);
      expect(ok(await sign(bTok, b.id, name)), `${b.id}: B firma A`).toBe(false);
      expect(ok(await upload(bTok, b.id, name, true)), `${b.id}: B sobrescribe A`).toBe(false);
      expect(ok(await upload(bTok, b.id, `${A}/${RUN}/de-b-${b.id}.txt`)), `${b.id}: B sube bajo A`).toBe(false);
      await removeObj(bTok, b.id, name);
      expect(await objectExists(b.id, name), `${b.id}: B borró A`).toBe(true);
      expect(await objectExists(b.id, `${A}/${RUN}/de-b-${b.id}.txt`)).toBe(false);
    }
  });

  test("A no sube bajo B, sin prefijo ni con rutas ../", async () => {
    for (const b of buckets) {
      const aTok = tok("A:presidente");
      const intentos = [`${B}/${RUN}/x-${b.id}.txt`, `${RUN}-sin-prefijo-${b.id}.txt`, `${A}/../${B}/${RUN}/y-${b.id}.txt`, `${A}/${RUN}/../../${B}/${RUN}/z-${b.id}.txt`];
      for (const name of intentos) {
        expect(ok(await upload(aTok, b.id, name)), `${b.id}: A sube ${name}`).toBe(false);
      }
      const { rows } = await db.query("select name from storage.objects where bucket_id = $1 and name like $2 and name not like $3", [b.id, `%${RUN}%`, `${A}/${RUN}/ajeno-%`]);
      expect(rows, `${b.id}: no quedó nada fuera del prefijo de A`).toEqual([]);
    }
  });

  test("un usuario sin el rol del bucket (paciente) no escribe aunque sea su ONG", async () => {
    for (const b of buckets) {
      expect(ok(await upload(tok("A:paciente"), b.id, `${A}/${RUN}/paciente-${b.id}.txt`)), `${b.id}: paciente sube`).toBe(false);
    }
  });

  test("un usuario de la ONG suspendida (C) no puede nada", async () => {
    for (const b of buckets) {
      const cTok = tok("C:presidente");
      const name = await seedObject(b.id, C, `de-c-${b.id}.txt`);
      expect(ok(await upload(cTok, b.id, `${C}/${RUN}/nuevo-${b.id}.txt`)), `${b.id}: C sube`).toBe(false);
      expect(ok(await download(cTok, b.id, name)), `${b.id}: C lee (public=${b.public})`).toBe(b.public);
      expect(names(await list(cTok, b.id, `${C}/${RUN}`)), `${b.id}: C lista`).toEqual([]);
      await removeObj(cTok, b.id, name);
      expect(await objectExists(b.id, name), `${b.id}: C borró`).toBe(true);
    }
  });

  test("anon no escribe, no lista y no lee privados; los públicos se leen solo por URL pública", async () => {
    for (const b of buckets) {
      const name = await seedObject(b.id, A, `anon-${b.id}.txt`);
      expect(ok(await upload(null, b.id, `${A}/${RUN}/anon-sube-${b.id}.txt`)), `${b.id}: anon sube`).toBe(false);
      expect(names(await list(null, b.id, `${A}/${RUN}`)), `${b.id}: anon lista`).toEqual([]);
      expect(ok(await download(null, b.id, name)), `${b.id}: anon lee (public=${b.public})`).toBe(b.public);
      await removeObj(null, b.id, name);
      expect(await objectExists(b.id, name), `${b.id}: anon borró`).toBe(true);
      const pub = await call(null, "GET", `object/public/${b.id}/${enc(name)}`);
      // bucket público: la URL pública se lee sin RLS (trade-off documentado: la ruta lleva la ONG y un nombre no adivinable)
      expect(ok(pub), `${b.id}: lectura por URL pública (public=${b.public})`).toBe(b.public);
    }
  });

  test("anon no lista los buckets", async () => {
    const r = await call(null, "GET", "bucket");
    expect(Array.isArray(r.body) ? r.body : []).toEqual([]);
  });

  // 0039 (spike F3-S1): tenant_service opera storage, pero solo dentro de la carpeta de la ONG del token.
  test("JWT tenant_service de A: sube, lee, lista, firma y borra bajo A en cada bucket", async () => {
    const svc = signTenantServiceJwt(A);
    for (const b of buckets) {
      const name = `${A}/${RUN}/svc-${b.id}.txt`;
      const up = await upload(svc, b.id, name);
      expect(up.status, `${b.id}: subida propia ${JSON.stringify(up.body)}`).toBe(200);
      created.push({ bucket: b.id, name });
      expect((await download(svc, b.id, name)).status, `${b.id}: lectura propia`).toBe(200);
      expect(names(await list(svc, b.id, `${A}/${RUN}`)), `${b.id}: listado propio`).toContain(`svc-${b.id}.txt`);
      expect(ok(await sign(svc, b.id, name)), `${b.id}: URL firmada propia`).toBe(true);
      expect(ok(await removeObj(svc, b.id, name)), `${b.id}: borrado propio`).toBe(true);
      expect(await objectExists(b.id, name), `${b.id}: el objeto propio se borró`).toBe(false);
    }
  });

  test("JWT tenant_service de A: no lista, no lee (privados), no firma, no escribe, no mueve ni borra bajo B", async () => {
    const svc = signTenantServiceJwt(A);
    for (const b of buckets) {
      const name = await seedObject(b.id, B, `svc-ajeno-${b.id}.txt`);
      expect(ok(await download(svc, b.id, name)), `${b.id}: A lee B (public=${b.public})`).toBe(b.public);
      expect(names(await list(svc, b.id, `${B}/${RUN}`)), `${b.id}: A lista B`).toEqual([]);
      expect(ok(await sign(svc, b.id, name)), `${b.id}: A firma B`).toBe(false);
      expect(ok(await upload(svc, b.id, name, true)), `${b.id}: A sobrescribe B`).toBe(false);
      for (const bad of [`${B}/${RUN}/svc-de-a-${b.id}.txt`, `${RUN}-svc-sin-prefijo-${b.id}.txt`, `${A}/../${B}/${RUN}/svc-y-${b.id}.txt`]) {
        expect(ok(await upload(svc, b.id, bad)), `${b.id}: A sube ${bad}`).toBe(false);
      }
      const own = await seedObject(b.id, A, `svc-mover-${b.id}.txt`);
      const toB = `${B}/${RUN}/svc-movido-${b.id}.txt`;
      expect(ok(await call(svc, "POST", "object/move", { bucketId: b.id, sourceKey: own, destinationKey: toB })), `${b.id}: A mueve a B`).toBe(false);
      expect(ok(await call(svc, "POST", "object/copy", { bucketId: b.id, sourceKey: own, destinationKey: toB })), `${b.id}: A copia a B`).toBe(false);
      await removeObj(svc, b.id, name);
      expect(await objectExists(b.id, name), `${b.id}: A borró B`).toBe(true);
      expect(await objectExists(b.id, toB), `${b.id}: apareció algo en B`).toBe(false);
    }
  });

  test("JWT tenant_service de la ONG suspendida (C) no puede nada en su carpeta", async () => {
    const svc = signTenantServiceJwt(C);
    for (const b of buckets) {
      const name = await seedObject(b.id, C, `svc-c-${b.id}.txt`);
      expect(ok(await upload(svc, b.id, `${C}/${RUN}/svc-nuevo-${b.id}.txt`)), `${b.id}: C sube`).toBe(false);
      expect(names(await list(svc, b.id, `${C}/${RUN}`)), `${b.id}: C lista`).toEqual([]);
      expect(ok(await sign(svc, b.id, name)), `${b.id}: C firma`).toBe(false);
      await removeObj(svc, b.id, name);
      expect(await objectExists(b.id, name), `${b.id}: C borró`).toBe(true);
    }
  });

  test("JWT tenant_service no lista buckets (sin select en storage.buckets)", async () => {
    const r = await call(signTenantServiceJwt(A), "GET", "bucket");
    expect(Array.isArray(r.body) ? r.body : []).toEqual([]);
  });
});

describe("nombres raros y move, por la política (no por la API)", () => {
  /** Inserta en storage.objects como `authenticated` con los claims del presidente de A, en una transacción que se descarta. */
  async function insertAsAPresident(bucket: string, name: string): Promise<boolean> {
    const user = seeded.users["A:presidente"];
    const claims = { sub: user.id, role: "authenticated", app_metadata: { tenant_id: A } };
    await db.query("begin");
    try {
      await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)]);
      await db.query("set local role authenticated");
      await db.query("insert into storage.objects (bucket_id, name, owner_id) values ($1, $2, $3)", [bucket, name, user.id]);
      return true;
    } catch {
      return false;
    } finally {
      await db.query("rollback");
    }
  }

  test("la política acepta un nombre normal de A (control)", async () => {
    for (const b of buckets) expect(await insertAsAPresident(b.id, `${A}/${RUN}/ok.txt`), b.id).toBe(true);
  });

  test("la política rechaza ../, ./, segmentos vacíos y barra final aunque empiecen con A", async () => {
    const bad = [`${A}/../${B}/x.txt`, `${A}/${RUN}/../../${B}/x.txt`, `${A}/./x.txt`, `${A}//x.txt`, `${A}/x/`, `${A}/..`];
    for (const b of buckets) {
      for (const name of bad) expect(await insertAsAPresident(b.id, name), `${b.id}: ${name}`).toBe(false);
    }
  });

  test("move: A no mueve su objeto a la carpeta de B y B no mueve el de A", async () => {
    for (const b of buckets) {
      const name = await seedObject(b.id, A, `mover-${b.id}.txt`);
      const toB = `${B}/${RUN}/movido-${b.id}.txt`;
      const r1 = await call(tok("A:presidente"), "POST", "object/move", { bucketId: b.id, sourceKey: name, destinationKey: toB });
      expect(ok(r1), `${b.id}: A mueve a B ${JSON.stringify(r1.body)}`).toBe(false);
      const r2 = await call(tok("B:presidente"), "POST", "object/move", { bucketId: b.id, sourceKey: name, destinationKey: toB });
      expect(ok(r2), `${b.id}: B mueve el de A`).toBe(false);
      expect(await objectExists(b.id, name), `${b.id}: el original sigue`).toBe(true);
      expect(await objectExists(b.id, toB), `${b.id}: no apareció en B`).toBe(false);
    }
  });
});

describe("rutas guardadas en la base: siempre en la carpeta de la ONG de la fila", () => {
  test("org_documents: A no guarda una ruta de B ni una sin prefijo", async () => {
    const a = asUser(seeded, "A", "presidente");
    const row = (file_path: string) => ({ doc_key: "estatuto", file_path, file_name: "x.pdf", mime: "application/pdf", size_bytes: 1, uploaded_by: seeded.users["A:presidente"].id });
    expect((await a.insert("org_documents", row(`${B}/estatuto/${randomUUID()}.pdf`))).status, "ruta de B").toBeGreaterThanOrEqual(400);
    expect((await a.insert("org_documents", row(`estatuto/${randomUUID()}.pdf`))).status, "sin prefijo").toBeGreaterThanOrEqual(400);
    const own = await a.insert("org_documents", row(`${A}/estatuto/${randomUUID()}.pdf`));
    expect(own.error, "ruta propia").toBeUndefined();
  });

  test("finance_register_purchase: rechaza un comprobante en la carpeta de B o sin prefijo", async () => {
    // la RPC carga el egreso en la categoría de sistema "Insumos" (la crea el alta de la ONG; acá la sembramos)
    await db.query(
      "insert into public.finance_categories (tenant_id, name, kind, system) values ($1, 'Insumos', 'egreso', true) on conflict do nothing",
      [A],
    );
    const t = asUser(seeded, "A", "tesoreria");
    const args = (p_receipt_path: string | null) => ({
      p_supplier: seeded.rowIds.A.suppliers,
      p_account: seeded.rowIds.A.finance_accounts,
      p_purchased_on: "2031-02-03",
      p_notes: "",
      p_items: [{ supply_id: seeded.rowIds.A.supplies, quantity: 1, unit_price: 5 }],
      p_receipt_path,
    });
    const foreign = await t.rpc("finance_register_purchase", args(`${B}/2031-02/${randomUUID()}.pdf`));
    expect(foreign.error, "ruta de B").toMatch(/receipt_path_invalid/);
    const bare = await t.rpc("finance_register_purchase", args(`2031-02/${randomUUID()}.pdf`));
    expect(bare.error, "sin prefijo").toMatch(/receipt_path_invalid/);
    const own = await t.rpc("finance_register_purchase", args(`${A}/2031-02/${randomUUID()}.pdf`));
    expect(own.error, "ruta propia").toBeUndefined();
  });

  test("CHECK en la base (aunque escriba service_role): rutas y URL de storage deben ser de la ONG de la fila", async () => {
    const pub = (bucket: string, tenant: string) => `http://127.0.0.1:54321/storage/v1/object/public/${bucket}/${tenant}/x.webp`;
    const cases: [string, unknown[]][] = [
      ["update public.org_documents set file_path = $1 where id = $2", [`${B}/estatuto/x.pdf`, seeded.rowIds.A.org_documents]],
      ["update public.doctors set avatar_url = $1 where tenant_id = $2", [pub("doctor-photos", B), A]],
      ["update public.strains set image_url = $1 where tenant_id = $2", [pub("strain-images", B), A]],
      [
        "insert into public.business_settings (key, value, tenant_id) values ('landing_media', $1::jsonb, $2) on conflict (tenant_id, key) do update set value = excluded.value",
        [JSON.stringify({ hero: { src: pub("landing-media", B) } }), A],
      ],
    ];
    for (const [sql, params] of cases) {
      await db.query("begin");
      try {
        await expect(db.query(sql, params), sql).rejects.toThrow(/check constraint/);
      } finally {
        await db.query("rollback");
      }
    }
    // control: la URL de la propia ONG pasa
    await db.query("begin");
    try {
      await db.query("update public.doctors set avatar_url = $1 where tenant_id = $2", [pub("doctor-photos", A), A]);
    } finally {
      await db.query("rollback");
    }
  });
});

// Task 9 de la Fase 3: getTenantStorage contra la API real de Storage, en los dos modos.
// jwt: aíslan el código (ruta validada) y la base (0039). filter: aísla solo el código (clave de servicio).
describe("getTenantStorage (API real de Storage)", () => {
  const MODES = ["jwt", "filter"] as const;
  const ENV_KEYS = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_JWT_SECRET", "TENANT_DB_MODE"];
  const savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));

  beforeAll(() => {
    const env = localEnv();
    process.env.NEXT_PUBLIC_SUPABASE_URL = env.API_URL;
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = env.ANON_KEY;
    process.env.SUPABASE_SERVICE_ROLE_KEY = env.SERVICE_ROLE_KEY;
    process.env.SUPABASE_JWT_SECRET = env.JWT_SECRET;
  });

  afterAll(() => {
    for (const k of ENV_KEYS) {
      if (savedEnv[k] === undefined) delete process.env[k];
      else process.env[k] = savedEnv[k];
    }
  });

  function storageOf(mode: (typeof MODES)[number], tenantId: string): TenantStorage {
    process.env.TENANT_DB_MODE = mode;
    return getTenantStorage(tenantId);
  }

  const appBuckets = () => buckets.map((b) => b.id as TenantBucket);
  const isPublic = (bucket: string) => buckets.find((b) => b.id === bucket)?.public === true;

  test.each(MODES)("%s: A sube, firma o publica y borra bajo su prefijo en cada bucket", async (mode) => {
    const st = storageOf(mode, A);
    for (const bucket of appBuckets()) {
      const full = await st.upload(bucket, `${RUN}/gts-${mode}-${bucket}.txt`, new Blob([`hola ${mode}`]), { contentType: "text/plain" });
      expect(full).toBe(`${A}/${RUN}/gts-${mode}-${bucket}.txt`);
      created.push({ bucket, name: full });
      expect(await objectExists(bucket, full), `${bucket}: subió`).toBe(true);
      const url = isPublic(bucket) ? st.publicUrl(bucket, full) : await st.signedUrl(bucket, full, 60);
      const res = await fetch(url);
      expect(res.status, `${bucket}: se lee por la URL`).toBe(200);
      expect(await res.text()).toBe(`hola ${mode}`);
      await st.remove(bucket, [full]);
      expect(await objectExists(bucket, full), `${bucket}: se borró`).toBe(false);
    }
  });

  test.each(MODES)("%s: getTenantStorage(A): no lista, no lee, no escribe ni borra en el prefijo de B", async (mode) => {
    const st = storageOf(mode, A);
    for (const bucket of appBuckets()) {
      const nameB = await seedObject(bucket, B, `gts-ajeno-${mode}-${bucket}.txt`);
      // el handle no tiene list, download, move ni copy: no hay forma de pedirlos
      const handle = st as unknown as Record<string, unknown>;
      for (const k of ["list", "download", "move", "copy", "from"]) expect(handle[k], k).toBeUndefined();
      await expect(st.upload(bucket, `${B}/${RUN}/gts-de-a.txt`, new Blob(["x"])), `${bucket}: sube bajo B`).rejects.toThrow();
      await expect(st.upload(bucket, `../${B}/${RUN}/gts-de-a.txt`, new Blob(["x"])), `${bucket}: sube con ../`).rejects.toThrow();
      await expect(st.remove(bucket, [nameB]), `${bucket}: borra B`).rejects.toThrow();
      await expect(st.remove(bucket, [`${A}/../${nameB}`]), `${bucket}: borra B con ../`).rejects.toThrow();
      if (isPublic(bucket)) expect(() => st.publicUrl(bucket, nameB), `${bucket}: URL pública de B`).toThrow();
      else await expect(st.signedUrl(bucket, nameB, 60), `${bucket}: firma B`).rejects.toThrow();
      expect(await objectExists(bucket, nameB), `${bucket}: B sigue`).toBe(true);
      const { rows } = await db.query("select name from storage.objects where bucket_id = $1 and name like $2", [bucket, `${B}/${RUN}/gts-de-a%`]);
      expect(rows, `${bucket}: nada nuevo en B`).toEqual([]);
    }
  });

  test.each(MODES)("%s: URL firmada de A vence (ttl 1 s → 400 después de 2 s)", async (mode) => {
    const st = storageOf(mode, A);
    const full = await st.upload("org-documents", `${RUN}/gts-vence-${mode}.txt`, new Blob(["vence"]), { contentType: "text/plain" });
    created.push({ bucket: "org-documents", name: full });
    const url = await st.signedUrl("org-documents", full, 1);
    await new Promise((r) => setTimeout(r, 2_500));
    expect((await fetch(url)).status).toBe(400);
    await st.remove("org-documents", [full]);
  });

  test.each(MODES)("%s: la ONG suspendida (C) no sube, no firma ni borra", async (mode) => {
    const st = storageOf(mode, C);
    const name = await seedObject("org-documents", C, `gts-c-${mode}.txt`);
    await expect(st.upload("org-documents", `${RUN}/gts-c-nuevo.txt`, new Blob(["x"]))).rejects.toBeInstanceOf(TenantInactiveError);
    await expect(st.signedUrl("org-documents", name, 60)).rejects.toBeInstanceOf(TenantInactiveError);
    await expect(st.remove("org-documents", [name])).rejects.toBeInstanceOf(TenantInactiveError);
    expect(await objectExists("org-documents", name)).toBe(true);
  });
});
