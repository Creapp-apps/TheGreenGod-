import type { Client } from "pg";
import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { getDb } from "./db";
import { asUser, cleanupTenants, seedTenants, TENANTS, type Seeded } from "./fixtures";
import { collectIsolationGaps } from "./guard";
import { localEnv, restAs, signTenantServiceJwt } from "./rest";

vi.mock("server-only", () => ({}));

// MiONG Fase 4, Task 3: tabla tenant_branding (0044) y permisos de tenant_service (0045).
// Base: CHECK de colores y rutas, RLS por ONG y por rol, anon sin nada. App: getBrandingForTenant, saveBranding y
// uploadBrandAsset contra PostgREST y Storage reales, en los dos planes de getTenantDb (jwt y filter).

const T = 240_000;
const A = TENANTS.A.id;
const B = TENANTS.B.id;
const MODES = ["jwt", "filter"] as const;
const ENV_KEYS = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_JWT_SECRET", "TENANT_DB_MODE"];
const savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
const uploaded: string[] = [];

let seeded: Seeded;
let db: Client;

const PNG = (() => {
  // PNG real de 8x8: uploadBrandAsset lo decodifica con sharp (una cabecera sola ya no alcanza)
  const b = new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEUlEQVQImWPQqAjAihiGlgQAaCE8AU6H7qMAAAAASUVORK5CYII=", "base64"));
  return b.buffer;
})();

beforeAll(async () => {
  seeded = await seedTenants();
  db = await getDb();
  const env = localEnv();
  process.env.NEXT_PUBLIC_SUPABASE_URL = env.API_URL;
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = env.ANON_KEY;
  process.env.SUPABASE_SERVICE_ROLE_KEY = env.SERVICE_ROLE_KEY;
  process.env.SUPABASE_JWT_SECRET = env.JWT_SECRET;
}, T);

afterAll(async () => {
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
  if (uploaded.length) {
    const env = localEnv();
    await createClient(env.API_URL, env.SERVICE_ROLE_KEY, { auth: { persistSession: false } }).storage.from("landing-media").remove(uploaded);
  }
  await db?.end();
  await cleanupTenants();
}, T);

/** Corre `sql` como postgres dentro de una transacción que se revierte. */
async function inTx<X>(fn: () => Promise<X>): Promise<X> {
  await db.query("begin");
  try {
    return await fn();
  } finally {
    await db.query("rollback");
  }
}

const rowOf = async (tenantId: string) => (await db.query("select * from public.tenant_branding where tenant_id = $1", [tenantId])).rows[0];

describe("tenant_branding en la base (0044–0045)", () => {
  test("la guardia de completitud no marca nada en tenant_branding", async () => {
    const gaps = (await collectIsolationGaps(db)).filter((g) => g.object.includes("tenant_branding"));
    expect(gaps).toEqual([]);
  });

  test("RLS habilitada y forzada; la fila de TGG viene sembrada con su nombre y paleta", async () => {
    const { rows } = await db.query("select relrowsecurity r, relforcerowsecurity f from pg_class where oid = 'public.tenant_branding'::regclass");
    expect(rows[0]).toEqual({ r: true, f: true });
    const tgg = await rowOf("00000000-0000-4000-8000-000000000001");
    expect(tgg).toMatchObject({ display_name: "The Green God", color_primary: "#2c7554", color_night: "#0f2a1e", logo_mark_path: null });
  });

  test("CHECK: un color que no es #rrggbb en minúsculas se rechaza (aunque escriba postgres)", async () => {
    for (const bad of ["red;}</style>", "#ABCDEF", "#abc", "red", "#abcdefg"]) {
      await inTx(async () => {
        await expect(db.query("update public.tenant_branding set color_primary = $1 where tenant_id = $2", [bad, A]), bad).rejects.toThrow(/check constraint/);
      });
    }
    await inTx(async () => {
      await expect(
        db.query("insert into public.tenant_branding (tenant_id, color_primary) values ($1, $2)", ["00000000-0000-4000-8000-000000000001", "red;}</style>"]),
      ).rejects.toThrow(/check constraint|duplicate key/);
    });
  });

  test("CHECK: ruta de logo con el prefijo de B en la fila de A (o fuera de /brand/, o con ..) se rechaza", async () => {
    for (const col of ["logo_mark_path", "logo_wordmark_path", "favicon_path", "og_image_path"]) {
      for (const bad of [`${B}/brand/x.png`, `${A}/x.png`, `${A}/brand/../${B}/brand/x.png`, `${A}/brand/.x.png`, `${A}/brand/a/b.png`, `/${A}/brand/x.png`]) {
        await inTx(async () => {
          await expect(db.query(`update public.tenant_branding set ${col} = $1 where tenant_id = $2`, [bad, A]), `${col} ${bad}`).rejects.toThrow(/check constraint/);
        });
      }
      // control: la propia pasa
      await inTx(() => db.query(`update public.tenant_branding set ${col} = $1 where tenant_id = $2`, [`${A}/brand/x-1.png`, A]));
    }
  });

  test("tenant_id es inmutable", async () => {
    await inTx(async () => {
      await expect(db.query("update public.tenant_branding set tenant_id = $1 where tenant_id = $2", [B, A])).rejects.toThrow();
    });
  });

  test("Presidente de A: lee y edita la suya; no lee ni edita la de B (0 filas)", async () => {
    const p = asUser(seeded, "A", "presidente");
    const own = await p.select("tenant_branding", "select=tenant_id,display_name");
    expect(own.rows).toEqual([{ tenant_id: A, display_name: expect.any(String) }]);
    expect((await p.select("tenant_branding", `tenant_id=eq.${B}`)).rows).toEqual([]);
    const before = await rowOf(B);
    const upd = await p.update("tenant_branding", `tenant_id=eq.${B}`, { display_name: "pisada" });
    expect(upd.rows).toEqual([]);
    expect(await rowOf(B)).toEqual(before);
    // insertar una fila para B: la restrictiva lo frena
    const ins = await p.insert("tenant_branding", { tenant_id: B, display_name: "pisada" });
    expect(ins.status).toBeGreaterThanOrEqual(400);
    // la suya sí
    const ok = await p.update("tenant_branding", `tenant_id=eq.${A}`, { tagline: "frase de A" });
    expect(ok.rows).toHaveLength(1);
    await db.query("update public.tenant_branding set tagline = null where tenant_id = $1", [A]);
  });

  test("Tesorería (y otros roles no Presidente) de A no lee ni actualiza la propia", async () => {
    for (const role of ["tesoreria", "administracion", "medico", "paciente"] as const) {
      const r = asUser(seeded, "A", role);
      expect((await r.select("tenant_branding")).rows, role).toEqual([]);
      const before = await rowOf(A);
      const upd = await r.update("tenant_branding", `tenant_id=eq.${A}`, { display_name: "pisada" });
      expect(upd.rows, role).toEqual([]);
      expect(await rowOf(A), role).toEqual(before);
    }
  });

  test("tenant_service de A lee solo la fila de A; no puede escribir la de B", async () => {
    const ts = restAs(signTenantServiceJwt(A));
    const all = await ts.select("tenant_branding", "select=tenant_id");
    expect(all.rows).toEqual([{ tenant_id: A }]);
    const before = await rowOf(B);
    expect((await ts.update("tenant_branding", `tenant_id=eq.${B}`, { display_name: "x" })).rows).toEqual([]);
    expect((await ts.insert("tenant_branding", { tenant_id: B })).status).toBeGreaterThanOrEqual(400);
    // sin DELETE
    expect((await ts.remove("tenant_branding", `tenant_id=eq.${A}`)).status).toBeGreaterThanOrEqual(400);
    expect(await rowOf(B)).toEqual(before);
  });

  test("anon: sin privilegios", async () => {
    const anon = restAs(null);
    const r = await anon.select("tenant_branding");
    expect(r.status).toBeGreaterThanOrEqual(400);
    const { rows } = await db.query("select has_table_privilege('anon', 'public.tenant_branding', 'select') s, has_table_privilege('anon', 'public.tenant_branding', 'insert') i");
    expect(rows[0]).toEqual({ s: false, i: false });
  });
});

describe.each(MODES)("app (%s): getBrandingForTenant, saveBranding y uploadBrandAsset", (mode) => {
  const branding = () => import("@/lib/brand/branding");
  const assets = () => import("@/lib/brand/assets");

  beforeAll(() => {
    process.env.TENANT_DB_MODE = mode;
  });

  test("lee la marca de cada ONG sin mezclar (A y B tienen paletas distintas)", async () => {
    const { getBrandingForTenant } = await branding();
    const a = await getBrandingForTenant(A);
    const b = await getBrandingForTenant(B);
    expect(a.displayName).toBe(`Marca ${A.slice(0, 8)}`);
    expect(b.displayName).toBe(`Marca ${B.slice(0, 8)}`);
    expect(a.palette.primary).toBe("#aaaaaa");
    expect(b.palette.primary).toBe("#bbbbbb");
    expect(a.logoMarkUrl).toContain(`/landing-media/${A}/brand/`);
    expect(b.logoMarkUrl).toContain(`/landing-media/${B}/brand/`);
  });

  test("ONG sin fila → nombre de tenants y paleta base", async () => {
    const { getBrandingForTenant } = await branding();
    const { BASE_PALETTE } = await import("@/lib/brand/defaults");
    const saved = await rowOf(A);
    await db.query("delete from public.tenant_branding where tenant_id = $1", [A]);
    try {
      const a = await getBrandingForTenant(A);
      expect(a.displayName).toBe("ONG A");
      expect(a.palette).toEqual(BASE_PALETTE);
      expect(a.logoMarkUrl).toBeNull();
    } finally {
      const keys = Object.keys(saved);
      await db.query(
        `insert into public.tenant_branding (${keys.join(",")}) values (${keys.map((_, i) => `$${i + 1}`).join(",")})`,
        keys.map((k) => saved[k]),
      );
    }
  });

  test("sube un PNG a <A>/brand/, se lee por URL pública con caché larga, y saveBranding lo guarda solo en A", async () => {
    const { uploadBrandAsset } = await assets();
    const { saveBranding, getBrandingForTenant } = await branding();
    const beforeB = await rowOf(B);
    const path = await uploadBrandAsset(A, "mark", { bytes: PNG, type: "image/png" });
    uploaded.push(path);
    expect(path).toMatch(new RegExp(`^${A}/brand/mark-[0-9a-f-]{36}\\.png$`));
    const r = await saveBranding(A, { logos: { mark: path }, palette: { primary: "#336699" } });
    expect(r.ok).toBe(true);
    const row = await rowOf(A);
    expect(row.logo_mark_path).toBe(path);
    expect(row.color_primary).toMatch(/^#[0-9a-f]{6}$/);
    expect(await rowOf(B)).toEqual(beforeB);
    const url = (await getBrandingForTenant(A)).logoMarkUrl!;
    const res = await fetch(url);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control") ?? "").toContain("max-age=31536000");
    // una ruta de B o un SVG nunca entran
    expect(await saveBranding(A, { logos: { mark: path.replace(A, B) } })).toEqual({ ok: false, error: "invalido" });
    await expect(uploadBrandAsset(A, "mark", { bytes: new TextEncoder().encode("<svg/>").buffer as ArrayBuffer, type: "image/svg+xml" })).rejects.toThrow();
    // restaurar la fila sembrada
    await db.query("update public.tenant_branding set logo_mark_path = $1, color_primary = '#aaaaaa' where tenant_id = $2", [`${A}/brand/mark-${A}.png`, A]);
  });

  test("ONG suspendida (C): la lectura se niega (no cae a otra marca)", async () => {
    const { getBrandingForTenant } = await branding();
    await expect(getBrandingForTenant(TENANTS.C.id)).rejects.toMatchObject({ name: "TenantInactiveError" });
  });
});
