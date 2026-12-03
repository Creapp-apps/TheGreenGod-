import { randomUUID } from "node:crypto";
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { getDb } from "./db";
import { cleanupTenants, seedTenants, TENANTS, type Seeded } from "./fixtures";
import { collectIsolationGaps, gapKey } from "./guard";
import { localEnv, signTenantServiceJwt } from "./rest";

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
  buckets = (await db.query<Bucket>("select id, public from storage.buckets order by id")).rows;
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

  test("un JWT tenant_service no opera storage (el servidor usa service_role o URL firmadas)", async () => {
    const svc = signTenantServiceJwt(A);
    for (const b of buckets) {
      const name = await seedObject(b.id, A, `svc-${b.id}.txt`);
      expect(ok(await upload(svc, b.id, `${A}/${RUN}/svc-sube-${b.id}.txt`)), `${b.id}: tenant_service sube`).toBe(false);
      expect(ok(await download(svc, b.id, name)), `${b.id}: tenant_service lee (public=${b.public})`).toBe(b.public);
      expect(ok(await upload(signTenantServiceJwt(B), b.id, `${A}/${RUN}/svc-b-${b.id}.txt`)), `${b.id}: tenant_service de B sube bajo A`).toBe(false);
    }
  });
});
