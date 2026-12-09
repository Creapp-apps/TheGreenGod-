import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createPlatformClient } from "@/lib/platform/db";
import { assertQuota, invalidateStorageUsage } from "@/lib/usage/quotas";
import type { Database } from "@/types/database.types";
import { assertTenantPath, PLATFORM_TENANT_ID, tenantPath } from "./constants";
import { signTenantServiceToken, TenantInactiveError, tenantDbMode, type TenantDbMode } from "./db";

/**
 * Archivos de UNA ONG (§6.4). Toda ruta vive bajo `<tenantId>/…` (tenantPath, migración 0031).
 * - modo `jwt`: clave anónima + JWT `tenant_service` de la ONG (el mismo de getTenantDb). La API de Storage adopta
 *   ese rol y las políticas de storage.objects (migración 0039) exigen el prefijo de la ONG. Spike F3-S1.
 * - modo `filter`: clave de servicio (saltea las políticas). El aislamiento es la ruta validada acá.
 * En los DOS modos, antes de llamar a Storage: bucket conocido, ruta dentro de la carpeta de la ONG (sin `..`,
 * `%`, `\`, nulos, unicode, barras de más ni otra ONG) y ONG activa. Así cambiar de modo no cambia qué se acepta.
 * Operaciones: subir, borrar, firmar (buckets privados, ≤ 300 s), URL pública (buckets públicos) y, para archivos
 * grandes, URL de subida firmada + consulta del objeto subido (createUploadUrl / stat). Vercel corta con 413 los pedidos
 * a funciones de más de ~4,5 MB: los archivos grandes tienen que subir directo del navegador a Storage.
 * No hay list, download, move ni copy: agregarlas exige su propia tarea y sus tests.
 *
 * El `tenantId` sale SOLO de getTenant()/getOngTenant() o de la sesión verificada, nunca de input del usuario.
 * Este archivo está en la lista blanca de service_role (src/lib/platform/allowlist.ts) y no exporta el cliente crudo.
 */

export type TenantBucket = "landing-media" | "doctor-photos" | "strain-images" | "finance-receipts" | "org-documents";

export interface TenantStorage {
  /**
   * Sube a `<ONG>/<relPath>` y devuelve esa ruta completa. `relPath` no puede traer otra ONG.
   * `cacheControl`: segundos de caché del archivo (`max-age`), como texto de dígitos entre 1 y 31536000 (un año).
   */
  upload(
    bucket: TenantBucket,
    relPath: string,
    body: Blob | ArrayBuffer,
    opts?: { contentType?: string; upsert?: boolean; cacheControl?: string },
  ): Promise<string>;
  /**
   * Permiso de subida directa (navegador → Storage) a `<ONG>/<relPath>`: valida ruta, ONG activa y cupo de
   * almacenamiento con `sizeBytes`, y devuelve la ruta completa y el token firmado. No sobrescribe archivos.
   */
  createUploadUrl(bucket: TenantBucket, relPath: string, sizeBytes: number): Promise<{ path: string; token: string }>;
  /** Tamaño y tipo reales de un objeto ya subido (null si no existe). La ruta completa tiene que ser de la ONG. */
  stat(bucket: TenantBucket, fullPath: string): Promise<{ size: number; contentType: string | null } | null>;
  /** Borra rutas completas; todas tienen que ser de la ONG. */
  remove(bucket: TenantBucket, fullPaths: string[]): Promise<void>;
  /** URL firmada de un bucket privado, con vida de 1 a 300 s. */
  signedUrl(bucket: TenantBucket, fullPath: string, ttlSec: number): Promise<string>;
  /** URL pública de un bucket público (no llama a la red). */
  publicUrl(bucket: TenantBucket, fullPath: string): string;
}

/** Buckets públicos (la lectura por URL pública no pasa por la RLS). Mismo valor que storage.buckets. */
export const PUBLIC_BUCKETS: readonly TenantBucket[] = Object.freeze(["landing-media", "doctor-photos", "strain-images"] as const);
/** Buckets privados: se leen solo con URL firmada. */
export const PRIVATE_BUCKETS: readonly TenantBucket[] = Object.freeze(["finance-receipts", "org-documents"] as const);
/** Vida máxima de una URL firmada (§6.4): corta, para que un enlace filtrado sirva poco tiempo. */
export const SIGNED_URL_MAX_TTL_SEC = 300;

const PUBLIC_SET: ReadonlySet<string> = new Set(PUBLIC_BUCKETS);
const PRIVATE_SET: ReadonlySet<string> = new Set(PRIVATE_BUCKETS);
const MAX_PATH_LEN = 512;
const MAX_REMOVE = 100;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const UUID_ANY_CASE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const fail = (why: string): never => {
  throw new Error(`getTenantStorage: ${why}`);
};

function assertTenantId(tenantId: string): void {
  if (typeof tenantId !== "string" || !UUID.test(tenantId)) fail("tenant inválido");
  if (tenantId === PLATFORM_TENANT_ID) fail("_platform no es una ONG");
}

function assertBucket(bucket: unknown, kind: "any" | "public" | "private"): TenantBucket {
  if (typeof bucket !== "string") return fail("bucket inválido");
  const isPublic = PUBLIC_SET.has(bucket);
  const isPrivate = PRIVATE_SET.has(bucket);
  if (!isPublic && !isPrivate) return fail("bucket desconocido");
  if (kind === "public" && !isPublic) return fail("URL pública solo en buckets públicos");
  if (kind === "private" && !isPrivate) return fail("URL firmada solo en buckets privados");
  return bucket as TenantBucket;
}

/**
 * Controles extra sobre tenantPath/assertTenantPath (que ya exigen [A-Za-z0-9._-] por segmento, sin `.`/`..` ni
 * segmentos vacíos): largo máximo y ningún segmento hecho solo de puntos (`...`).
 */
function assertPathShape(path: string): void {
  if (path.length > MAX_PATH_LEN) fail("ruta demasiado larga");
  if (path.split("/").some((s) => /^\.+$/.test(s))) fail("ruta inválida");
}

/** Ruta completa ya guardada: tiene que estar dentro de la carpeta de la ONG. */
function ownFullPath(tenantId: string, fullPath: unknown): string {
  if (typeof fullPath !== "string") return fail("ruta inválida");
  assertTenantPath(tenantId, fullPath);
  assertPathShape(fullPath);
  return fullPath;
}

/**
 * Ruta relativa de una subida → `<ONG>/<relPath>`. Si el primer segmento parece un uuid, tiene que ser la propia
 * ONG y venir seguido de algo: `<B>/x` o `<A>` solo se rechazan (tenantPath los aceptaría como `<A>/<B>/x`).
 */
function ownRelPath(tenantId: string, relPath: unknown): string {
  if (typeof relPath !== "string") return fail("ruta inválida");
  const segs = relPath.split("/");
  if (UUID_ANY_CASE.test(segs[0]) && (segs[0] !== tenantId || segs.length < 2)) fail("la ruta trae otra ONG");
  const full = tenantPath(tenantId, relPath);
  assertTenantPath(tenantId, full);
  assertPathShape(full);
  return full;
}

/** Caché máxima de un archivo subido: un año (lo que usaba la portada antes de la F3). */
const MAX_CACHE_CONTROL_SEC = 31_536_000;

/** `cacheControl` opcional: solo dígitos (Storage arma `max-age=<valor>`), entre 1 y un año. */
function assertCacheControl(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !/^[1-9][0-9]{0,7}$/.test(value) || Number(value) > MAX_CACHE_CONTROL_SEC) {
    return fail(`cacheControl debe ser un número de segundos entre 1 y ${MAX_CACHE_CONTROL_SEC}`);
  }
  return value;
}

function assertTtl(ttlSec: unknown): number {
  if (typeof ttlSec !== "number" || !Number.isInteger(ttlSec) || ttlSec < 1 || ttlSec > SIGNED_URL_MAX_TTL_SEC) {
    return fail(`ttl debe ser un entero entre 1 y ${SIGNED_URL_MAX_TTL_SEC}`);
  }
  return ttlSec;
}

/** Modo `jwt`: clave anónima y JWT tenant_service nuevo en cada pedido (vive 30 s). */
function jwtClient(tenantId: string): SupabaseClient<Database> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url) fail("falta NEXT_PUBLIC_SUPABASE_URL");
  if (!anonKey) fail("falta NEXT_PUBLIC_SUPABASE_ANON_KEY");
  // El secreto se lee una vez, como en getTenantDb. Se firma ya para fallar cerrado si falta o es corto.
  const secret = process.env.SUPABASE_JWT_SECRET;
  signTenantServiceToken(tenantId, { secret });
  return createClient<Database>(url as string, anonKey as string, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      // supabase-js pone `Authorization: Bearer <anon>`; acá se reemplaza siempre por el token de la ONG.
      fetch: (input, init) => {
        const headers = new Headers(init?.headers);
        headers.set("Authorization", `Bearer ${signTenantServiceToken(tenantId, { secret })}`);
        return fetch(input, { ...init, headers });
      },
    },
  });
}

/** Cuánto vale un "activa" en caché (por proceso y por ONG). Un "no activa" o un error nunca se guarda. */
const ACTIVE_TTL_MS = 10_000;
const activeCache = new Map<string, number>();

/** Olvida el "activa" en caché de esa ONG (cambio de estado). Solo este proceso. */
export function invalidateStorageActiveCache(tenantId: string): void {
  activeCache.delete(tenantId);
}

/** Igual que getTenantDb: `tenant_is_active` con el mismo cliente del modo; cualquier falla → TenantInactiveError. */
async function assertActive(client: SupabaseClient<Database>, tenantId: string): Promise<void> {
  const until = activeCache.get(tenantId);
  if (until !== undefined && until > Date.now()) return;
  let active = false;
  try {
    const { data, error } = await client.rpc("tenant_is_active", { p_tenant: tenantId });
    active = !error && data === true;
  } catch {
    active = false;
  }
  if (!active) {
    activeCache.delete(tenantId);
    throw new TenantInactiveError();
  }
  activeCache.set(tenantId, Date.now() + ACTIVE_TTL_MS);
}

function storageError(op: string, error: unknown): Error {
  const msg = error && typeof error === "object" && "message" in error ? String((error as { message: unknown }).message) : "error";
  return new Error(`getTenantStorage: ${op} falló (${msg})`);
}

/**
 * Archivos de la ONG `tenantId`. El modo sale de TENANT_DB_MODE (el mismo de getTenantDb; falla cerrado).
 * `tenantId` debe venir de getTenant()/getOngTenant() o de la sesión verificada.
 */
export function getTenantStorage(tenantId: string): TenantStorage {
  assertTenantId(tenantId);
  const mode: TenantDbMode = tenantDbMode();
  // El cliente crudo se crea acá y queda solo dentro del handle: nunca se exporta.
  const client = mode === "jwt" ? jwtClient(tenantId) : createPlatformClient();
  const files = (bucket: TenantBucket) => client.storage.from(bucket);

  const handle: TenantStorage = {
    async upload(bucket, relPath, body, opts) {
      const b = assertBucket(bucket, "any");
      const full = ownRelPath(tenantId, relPath);
      const cacheControl = assertCacheControl(opts?.cacheControl);
      await assertActive(client, tenantId);
      // Cupo de almacenamiento del plan: ANTES de subir (lanza QuotaError con tope duro). Cuenta el archivo entero aunque sea upsert.
      await assertQuota(tenantId, "storage", body instanceof ArrayBuffer ? body.byteLength : body.size);
      const { data, error } = await files(b).upload(full, body, {
        contentType: opts?.contentType,
        upsert: opts?.upsert === true,
        ...(cacheControl === undefined ? {} : { cacheControl }),
      });
      invalidateStorageUsage(tenantId);
      if (error) throw storageError("upload", error);
      // Storage tiene que haber guardado exactamente la ruta pedida.
      if (!data || data.fullPath !== `${b}/${full}`) fail("Storage devolvió otra ruta");
      return full;
    },
    async createUploadUrl(bucket, relPath, sizeBytes) {
      const b = assertBucket(bucket, "any");
      const full = ownRelPath(tenantId, relPath);
      if (typeof sizeBytes !== "number" || !Number.isFinite(sizeBytes) || sizeBytes <= 0) fail("sizeBytes inválido");
      await assertActive(client, tenantId);
      await assertQuota(tenantId, "storage", sizeBytes);
      const { data, error } = await files(b).createSignedUploadUrl(full, { upsert: false });
      if (error || !data?.token) throw storageError("createUploadUrl", error);
      if (data.path !== full) fail("Storage devolvió otra ruta");
      return { path: full, token: data.token };
    },
    async stat(bucket, fullPath) {
      const b = assertBucket(bucket, "any");
      const path = ownFullPath(tenantId, fullPath);
      await assertActive(client, tenantId);
      const { data, error } = await files(b).info(path);
      invalidateStorageUsage(tenantId);
      if (error || !data) return null;
      return { size: Number(data.size), contentType: data.contentType ?? null };
    },
    async remove(bucket, fullPaths) {
      const b = assertBucket(bucket, "any");
      if (!Array.isArray(fullPaths) || fullPaths.length === 0 || fullPaths.length > MAX_REMOVE) fail(`remove pide de 1 a ${MAX_REMOVE} rutas`);
      const paths = fullPaths.map((p) => ownFullPath(tenantId, p));
      await assertActive(client, tenantId);
      const { error } = await files(b).remove(paths);
      invalidateStorageUsage(tenantId);
      if (error) throw storageError("remove", error);
    },
    async signedUrl(bucket, fullPath, ttlSec) {
      const b = assertBucket(bucket, "private");
      const path = ownFullPath(tenantId, fullPath);
      const ttl = assertTtl(ttlSec);
      await assertActive(client, tenantId);
      const { data, error } = await files(b).createSignedUrl(path, ttl);
      if (error || !data?.signedUrl) throw storageError("signedUrl", error);
      return data.signedUrl;
    },
    publicUrl(bucket, fullPath) {
      const b = assertBucket(bucket, "public");
      const path = ownFullPath(tenantId, fullPath);
      return files(b).getPublicUrl(path).data.publicUrl;
    },
  };
  // Sin prototipo y congelado: no hereda nada ni se le pueden agregar campos.
  return Object.freeze(Object.assign(Object.create(null) as TenantStorage, handle));
}
