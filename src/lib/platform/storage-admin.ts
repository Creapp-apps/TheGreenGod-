import "server-only";
import { createPlatformClient } from "@/lib/platform/db";
import { PLATFORM_TENANT_ID } from "@/lib/tenant/constants";
import type { TenantBucket } from "@/lib/tenant/storage";

// Archivos de una ONG desde la PLATAFORMA (exportación y purga). getTenantStorage rechaza ONG que no están activas, y la
// ONG que se exporta o purga está suspendida o cancelada: por eso esto usa el cliente de plataforma. Todo queda acotado
// a `<tenantId>/`: el id tiene que ser un uuid de ONG (nunca `_platform`) y cada ruta que vuelve de Storage pasa por
// assertTenantPath antes de usarse. No exporta el cliente crudo.

/** Los 5 buckets de archivos de la ONG. */
export const TENANT_BUCKETS: readonly TenantBucket[] = Object.freeze(["landing-media", "doctor-photos", "strain-images", "finance-receipts", "org-documents"] as const);
/** Bucket privado de exportaciones de plataforma (migración 0048). */
export const EXPORTS_BUCKET = "platform-exports";
export type PlatformBucket = TenantBucket | typeof EXPORTS_BUCKET;

const ALL_BUCKETS: ReadonlySet<string> = new Set<string>([...TENANT_BUCKETS, EXPORTS_BUCKET]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/; // minúsculas: purge.ts y export.ts normalizan antes de llamar
const PAGE = 1000;
const REMOVE_CHUNK = 100;
const MAX_DEPTH = 20;

const fail = (why: string): never => {
  throw new Error(`storage-admin: ${why}`);
};

function assertScope(bucket: unknown, tenantId: unknown): asserts bucket is PlatformBucket {
  if (typeof bucket !== "string" || !ALL_BUCKETS.has(bucket)) fail("bucket desconocido");
  if (typeof tenantId !== "string" || !UUID.test(tenantId)) fail("tenant inválido");
  if (tenantId === PLATFORM_TENANT_ID) fail("_platform no es una ONG");
}

/**
 * La ruta de un objeto que ya existe: tiene que empezar con `<tenantId>/` y ningún segmento puede ser vacío, `.` ni `..`.
 * Las claves de Storage son nombres literales (no rutas que se resuelvan), así que un objeto con espacios o acentos subido
 * por otra vía igual se puede listar, exportar y borrar; si no, la purga quedaría trabada para siempre.
 */
function assertStoragePath(tenantId: string, path: unknown): string {
  if (typeof path !== "string" || !path.startsWith(`${tenantId}/`) || path.length === tenantId.length + 1) fail("la ruta no es de la ONG");
  const p = path as string;
  if (p.length > 1024 || /[\u0000\\]/.test(p)) fail("ruta inválida");
  if (p.split("/").some((s) => s === "" || s === "." || s === "..")) fail("ruta inválida");
  return p;
}

/** Recorre `<tenantId>/` completo (subcarpetas incluidas) y devuelve las rutas completas de los objetos. */
export async function listPrefix(bucket: PlatformBucket, tenantId: string): Promise<string[]> {
  return (await listObjects(bucket, tenantId)).map((o) => o.path);
}

/** Igual que listPrefix, con el tamaño en bytes de cada objeto (0 si Storage no lo informa). */
export async function listObjects(bucket: PlatformBucket, tenantId: string): Promise<{ path: string; size: number }[]> {
  assertScope(bucket, tenantId);
  const files = createPlatformClient().storage.from(bucket);
  const out: { path: string; size: number }[] = [];
  const walk = async (folder: string, depth: number): Promise<void> => {
    if (depth > MAX_DEPTH) fail("carpetas demasiado profundas");
    for (let offset = 0; ; offset += PAGE) {
      const { data, error } = await files.list(folder, { limit: PAGE, offset, sortBy: { column: "name", order: "asc" } });
      if (error) throw new Error("storage-admin: list falló");
      const items = data ?? [];
      for (const it of items) {
        const full = `${folder}/${it.name}`;
        assertStoragePath(tenantId, full); // lo que vuelve de Storage también se valida
        if (it.id === null || it.id === undefined) await walk(full, depth + 1); // carpeta
        else out.push({ path: full, size: Number((it as { metadata?: { size?: number } }).metadata?.size ?? 0) || 0 });
      }
      if (items.length < PAGE) break;
    }
  };
  await walk(tenantId, 0);
  return out;
}

/** Baja un objeto de la ONG (ruta completa dentro de `<tenantId>/`). */
export async function downloadObject(bucket: PlatformBucket, tenantId: string, path: string): Promise<Uint8Array> {
  assertScope(bucket, tenantId);
  assertStoragePath(tenantId, path);
  const { data, error } = await createPlatformClient().storage.from(bucket).download(path);
  if (error || !data) throw new Error("storage-admin: download falló");
  return new Uint8Array(await data.arrayBuffer());
}

/** Sube a `platform-exports/<tenantId>/<name>` (solo ese bucket). Acepta un Blob (parte de ZIP armada por trozos). Devuelve la ruta completa. */
export async function uploadExport(tenantId: string, name: string, body: Uint8Array | Blob): Promise<string> {
  assertScope(EXPORTS_BUCKET, tenantId);
  const full = `${tenantId}/${name}`;
  assertStoragePath(tenantId, full);
  const { error } = await createPlatformClient().storage.from(EXPORTS_BUCKET).upload(full, body, { contentType: "application/zip", upsert: true });
  if (error) throw new Error("storage-admin: upload falló");
  return full;
}

/** Borra exportaciones concretas de `platform-exports/<tenantId>/` (limpieza de una exportación fallida). */
export async function removeExportObjects(tenantId: string, paths: string[]): Promise<void> {
  assertScope(EXPORTS_BUCKET, tenantId);
  for (const p of paths) assertStoragePath(tenantId, p);
  if (paths.length === 0) return;
  const { error } = await createPlatformClient().storage.from(EXPORTS_BUCKET).remove(paths);
  if (error) throw new Error("storage-admin: remove falló");
}

/** URL firmada de una exportación. */
export async function signExport(tenantId: string, path: string, ttlSec: number): Promise<string> {
  assertScope(EXPORTS_BUCKET, tenantId);
  assertStoragePath(tenantId, path);
  const { data, error } = await createPlatformClient().storage.from(EXPORTS_BUCKET).createSignedUrl(path, ttlSec);
  if (error || !data?.signedUrl) throw new Error("storage-admin: signedUrl falló");
  return data.signedUrl;
}

/** Borra todo lo que hay bajo `<tenantId>/` del bucket. Idempotente: sin objetos devuelve 0. Devuelve cuántos borró. */
export async function removePrefix(bucket: PlatformBucket, tenantId: string): Promise<number> {
  const paths = await listPrefix(bucket, tenantId);
  const files = createPlatformClient().storage.from(bucket);
  for (let i = 0; i < paths.length; i += REMOVE_CHUNK) {
    const chunk = paths.slice(i, i + REMOVE_CHUNK);
    for (const p of chunk) assertStoragePath(tenantId, p);
    const { error } = await files.remove(chunk);
    if (error) throw new Error("storage-admin: remove falló");
  }
  return paths.length;
}
