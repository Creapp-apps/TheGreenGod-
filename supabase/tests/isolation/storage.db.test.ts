import { randomUUID } from "node:crypto";
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { getDb } from "./db";
import { asUser, cleanupTenants, seedTenants, TENANTS, type Seeded } from "./fixtures";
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
