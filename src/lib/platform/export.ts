import "server-only";
import { strToU8, Zip, ZipDeflate, ZipPassThrough } from "fflate";
import { createPlatformClient } from "@/lib/platform/db";
import { PLATFORM_TENANT_ID } from "@/lib/tenant/constants";
import { TENANT_TABLES } from "@/lib/tenant/db";
import { recordAudit } from "./audit";
import { can } from "./capability-table";
import type { Actor } from "./admin";
import { downloadObject, listObjects, removeExportObjects, signExport, TENANT_BUCKETS, uploadExport } from "./storage-admin";

// Exportación de los datos de una ONG (portabilidad antes de la baja): ZIPs de hasta 100 MB con un CSV por tabla de ONG
// (más `tenants` y `tenant_users`; nunca partido entre ZIPs) y los archivos de los 5 buckets repartidos entre las partes.
// Se escribe en streaming (fflate `Zip`): solo vive en memoria la parte en curso, que se sube y se descarta antes de armar la siguiente. NUNCA incluye secretos ni hashes (`secrets_encrypted`, `token_hash`,
// `*_hash`, `webhook_key`, contraseñas) ni datos de Auth: las columnas sensibles se descartan por nombre en TODAS las tablas.
// Si algo falla, se borran las partes ya subidas. Cada parte se sube a `platform-exports/<tenantId>/<fecha>-parte-NN.zip` (bucket privado) y se entrega por URL firmada de 24 h.

export const EXPORT_URL_TTL_SEC = 24 * 3600;
/** Tamaño máximo de cada ZIP. */
export const EXPORT_PART_BYTES = 100 * 1024 * 1024;
/**
 * Tope total (archivos de Storage) de una exportación; configurable por llamada con `opts.maxTotalBytes`.
 * 1 GB entra en `maxDuration = 300` (página del detalle de la ONG) suponiendo ~10 MB/s sostenidos entre bajar, comprimir y
 * subir (1 GB ≈ 100 s, con margen 3x para tablas y firmas). Subir este tope exige subir también `maxDuration` (Fluid: hasta 800 s).
 */
export const EXPORT_MAX_TOTAL_BYTES = 1024 * 1024 * 1024;
const MB = 1024 * 1024;
/** Margen para el directorio central y el cierre del ZIP. */
const PART_RESERVE = 1 * MB;
const CHUNK = 1 * MB;

/** Error con mensaje listo para mostrar (es-AR). */
export class ExportError extends Error {
  constructor(readonly code: "export_too_large" | "tenant_purged" | "export_part_overflow", message: string) {
    super(message);
    this.name = "ExportError";
  }
}

// NOTA para quien llame a exportTenant (acción o ruta del panel): tiene que declarar un `maxDuration` holgado (la exportación
// baja, comprime y sube archivos; hoy lo declara la página del detalle) y mostrar el mensaje de ExportError tal cual.
const PAGE = 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Columnas que jamás salen en una exportación, en ninguna tabla. */
const SENSITIVE_COLUMN = /(hash|secret|password|passwd|token|webhook_key|encrypted|api_?key)/i;
/** `tenants` y `tenant_users` por lista explícita (sin alias_email interno de login). */
const EXTRA_TABLES: Record<string, string> = {
  tenants: "id, slug, name, legal_name, cuit, status, created_at, updated_at, suspended_at, cancelled_at, purge_after, status_reason",
  tenant_users: "tenant_id, login_email, created_at, disabled_at",
};
const ORDER_BY: Record<string, string> = { business_settings: "key", tenant_branding: "tenant_id", tenant_users: "login_email", tenants: "id" };

type Row = Record<string, unknown>;

/** Inicios que una planilla interpreta como fórmula (OWASP CSV injection). */
const FORMULA_START = /^[=+\-@\t\r]/;
/** Número plano con signo: un saldo negativo legítimo no es una fórmula y no se toca. */
const PLAIN_NUMBER = /^-\d+(\.\d+)?$/;

function cell(v: unknown): string {
  if (v === null || v === undefined) return "";
  let s = typeof v === "object" ? JSON.stringify(v) : String(v);
  // Neutraliza fórmulas: apóstrofo al inicio de los textos (no de los números reales, que llegan como number o como
  // numeric plano "-12.50"). Un texto cargado por un usuario que empiece con = + - @ queda como '=...; al reimportar
  // basta con sacar el apóstrofo inicial.
  if (typeof v !== "number" && typeof v !== "bigint" && FORMULA_START.test(s) && !PLAIN_NUMBER.test(s)) s = "'" + s;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Filas → CSV (UTF-8 con BOM para que Excel lo abra bien). Las columnas sensibles se descartan. */
export function toCsv(rows: Row[]): string {
  const cols = rows.length === 0 ? [] : Object.keys(rows[0]).filter((c) => !SENSITIVE_COLUMN.test(c));
  const lines = [cols.map(cell).join(",")];
  for (const r of rows) lines.push(cols.map((c) => cell(r[c])).join(","));
  return "﻿" + lines.join("\r\n") + "\r\n";
}

// Limitación conocida: el CSV de UNA tabla se arma entero en memoria antes de entrar al ZIP (hace falta saber su tamaño para
// decidir en qué parte cae sin partirlo). Solo se retiene una tabla a la vez; con los topes de una ONG piloto alcanza.
async function readTable(table: string, tenantId: string): Promise<Row[]> {
  const db = createPlatformClient();
  const out: Row[] = [];
  const filterCol = table === "tenants" ? "id" : "tenant_id";
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db
      .from(table as never)
      .select((EXTRA_TABLES[table] ?? "*") as never)
      .eq(filterCol as never, tenantId as never)
      .order((ORDER_BY[table] ?? "id") as never)
      .range(from, from + PAGE - 1);
    if (error) throw new Error("export_read_failed");
    const rows = ((data ?? []) as unknown as Row[]).map((r) =>
      table === "tenants" && typeof r.status_reason === "string" && r.status_reason.startsWith("alta:") ? { ...r, status_reason: null } : r,
    ); // `alta:<hash>` es la marca interna del alta: no sale
    out.push(...rows);
    if (rows.length < PAGE) break;
  }
  return out;
}

const stamp = (d: Date) => d.toISOString().replace(/\.\d+Z$/, "Z").replace(/:/g, "-");

export type ExportPart = { path: string; bytes: number; signedUrl: string };
type ExportOptions = { maxTotalBytes?: number; partBytes?: number };

/** Una parte en curso: ZIP en streaming; los trozos de salida se guardan sin concatenar. */
class PartWriter {
  private chunks: Uint8Array[] = [];
  bytes = 0;
  entries = 0;
  tables = 0;
  files = 0;
  private zip = new Zip((err, chunk) => {
    if (err) throw err;
    this.chunks.push(chunk);
    this.bytes += chunk.length;
  });
  /** Bytes que sumaría una entrada (datos + cabecera local + directorio central), con margen. */
  static cost(name: string, size: number): number {
    return size + 2 * strToU8(name).length + 200;
  }
  /** Bytes comprometidos (estimación conservadora) para decidir si una entrada entra. */
  committed = 0;
  add(name: string, data: Uint8Array, deflate: boolean): void {
    const file = deflate ? new ZipDeflate(name, { level: 6 }) : new ZipPassThrough(name);
    this.zip.add(file);
    if (data.length === 0) file.push(new Uint8Array(0), true);
    for (let o = 0; o < data.length; o += CHUNK) file.push(data.subarray(o, o + CHUNK), o + CHUNK >= data.length);
    this.entries++;
    this.committed += PartWriter.cost(name, data.length);
  }
  finish(): Blob {
    this.zip.end();
    return new Blob(this.chunks as BlobPart[], { type: "application/zip" });
  }
}

export async function exportTenant(
  actor: Actor,
  tenantId: string,
  now: () => Date = () => new Date(),
  opts: ExportOptions = {},
): Promise<{ parts: ExportPart[]; expiresAt: string; tables: number; files: number }> {
  if (!can(actor.role, "tenants:write")) throw new Error("forbidden");
  if (typeof tenantId !== "string" || !UUID.test(tenantId)) throw new Error("tenant_not_found");
  tenantId = tenantId.toLowerCase();
  if (tenantId === PLATFORM_TENANT_ID) throw new Error("platform_tenant");
  const maxTotal = opts.maxTotalBytes ?? EXPORT_MAX_TOTAL_BYTES;
  const partLimit = opts.partBytes ?? EXPORT_PART_BYTES;
  const partMax = partLimit - PART_RESERVE;
  const { data: t, error: te } = await createPlatformClient().from("tenants").select("id, status, purge_after, purged_at").eq("id", tenantId).maybeSingle();
  if (te) throw new Error("export_read_failed");
  if (!t) throw new Error("tenant_not_found");
  // purgada, o con la purga ya habilitada: exportar ahora dejaría un ZIP huérfano en platform-exports
  if (t.purged_at || (t.status === "cancelled" && t.purge_after && new Date(t.purge_after).getTime() <= Date.now())) {
    throw new ExportError("tenant_purged", "La ONG ya fue purgada o su plazo de retención venció: no se puede exportar.");
  }
  // se listan los 5 buckets y se suman los tamaños ANTES de bajar nada
  const listed: { bucket: (typeof TENANT_BUCKETS)[number]; path: string; size: number }[] = [];
  for (const bucket of TENANT_BUCKETS) for (const o of await listObjects(bucket, tenantId)) listed.push({ bucket, ...o });
  const total = listed.reduce((s, o) => s + o.size, 0);
  if (total > maxTotal) {
    throw new ExportError("export_too_large", `Los archivos de la ONG pesan más de ${Math.round(maxTotal / 1024 / MB)} GB: no se pueden exportar de una sola vez. Pedí una exportación a medida al equipo técnico.`);
  }
  const tooBig = listed.find((o) => PartWriter.cost("archivos/" + o.bucket + "/" + o.path, o.size) > partMax);
  if (tooBig) {
    throw new ExportError("export_too_large", `Hay un archivo de más de ${Math.round(partMax / MB)} MB: no entra en una parte de la exportación. Pedí una exportación a medida al equipo técnico.`);
  }

  const at = now();
  const base = stamp(at);
  const uploadedPaths: string[] = [];
  const parts: ExportPart[] = [];
  let part = new PartWriter();
  const tablesNames = [...TENANT_TABLES, ...Object.keys(EXTRA_TABLES)];
  let tablesDone = 0;
  let filesDone = 0; // totales de la exportación

  /** Cierra la parte en curso: la sube, la firma, la audita y suelta su memoria. */
  const flush = async () => {
    if (part.entries === 0) return;
    const blob = part.finish();
    if (blob.size > partLimit) {
      throw new ExportError("export_part_overflow", "Una de las partes de la exportación superó los 100 MB (una tabla muy grande). Pedí una exportación a medida al equipo técnico.");
    }
    const name = `${base}-parte-${String(parts.length + 1).padStart(2, "0")}.zip`;
    const path = await uploadExport(tenantId, name, blob);
    uploadedPaths.push(path);
    const signedUrl = await signExport(tenantId, path, EXPORT_URL_TTL_SEC);
    parts.push({ path, bytes: blob.size, signedUrl });
    await recordAudit({ actor, tenantId, action: "tenant.export", meta: { part: parts.length, bytes: blob.size, tables: part.tables, files: part.files } });
    part = new PartWriter();
  };
  const place = async (name: string, data: Uint8Array, deflate: boolean) => {
    if (part.entries > 0 && part.committed + PartWriter.cost(name, data.length) > partMax) await flush();
    part.add(name, data, deflate);
    if (deflate) part.tables++;
    else part.files++;
  };

  try {
    for (const table of tablesNames) {
      await place(`tablas/${table}.csv`, strToU8(toCsv(await readTable(table, tenantId))), true);
      tablesDone++;
    }
    for (const { bucket, path: full } of listed) {
      const bytes = await downloadObject(bucket, tenantId, full);
      await place(`archivos/${bucket}/${full.slice(tenantId.length + 1)}`, bytes, false); // ya vienen comprimidos (imágenes, PDF)
      filesDone++;
    }
    await flush();
  } catch (e) {
    // Falló después de subir partes (o durante): se borran las ya subidas (a mejor esfuerzo) para no dejar enlaces ni archivos huérfanos, y se audita.
    let cleaned = true;
    if (uploadedPaths.length > 0) cleaned = await removeExportObjects(tenantId, uploadedPaths).then(() => true, () => false);
    await recordAudit({ actor, tenantId, action: "tenant.export.failed", meta: { parts_uploaded: uploadedPaths.length, cleaned, reason: e instanceof ExportError ? e.code : "error" } }).catch(() => {});
    throw e;
  }
  return { parts, expiresAt: new Date(at.getTime() + EXPORT_URL_TTL_SEC * 1000).toISOString(), tables: tablesDone, files: filesDone };
}
