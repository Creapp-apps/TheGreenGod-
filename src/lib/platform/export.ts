import "server-only";
import { zipSync, strToU8, type Zippable } from "fflate";
import { createPlatformClient } from "@/lib/platform/db";
import { PLATFORM_TENANT_ID } from "@/lib/tenant/constants";
import { TENANT_TABLES } from "@/lib/tenant/db";
import { recordAudit } from "./audit";
import { can } from "./capability-table";
import type { Actor } from "./admin";
import { downloadObject, listObjects, signExport, TENANT_BUCKETS, uploadExport } from "./storage-admin";

// Exportación de los datos de una ONG (portabilidad antes de la baja): un ZIP con un CSV por tabla de ONG (más `tenants` y
// `tenant_users`) y los archivos de los 5 buckets. NUNCA incluye secretos ni hashes (`secrets_encrypted`, `token_hash`,
// `*_hash`, `webhook_key`, contraseñas) ni datos de Auth: las columnas sensibles se descartan por nombre en TODAS las tablas.
// Se sube a `platform-exports/<tenantId>/<fecha>.zip` (bucket privado) y se entrega por URL firmada de 24 h.

export const EXPORT_URL_TTL_SEC = 24 * 3600;
/** Tope de bytes de archivos (todo se arma en memoria dentro de una sola invocación serverless). */
export const EXPORT_MAX_BYTES = 200 * 1024 * 1024;

/** Error con mensaje listo para mostrar (es-AR). */
export class ExportError extends Error {
  constructor(readonly code: "export_too_large" | "tenant_purged", message: string) {
    super(message);
    this.name = "ExportError";
  }
}

// NOTA para quien llame a exportTenant (acción o ruta del panel, Task 5+): tiene que declarar `export const maxDuration = 60`
// (la exportación baja y comprime archivos) y mostrar el mensaje de ExportError tal cual.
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

function cell(v: unknown): string {
  if (v === null || v === undefined) return "";
  const s = typeof v === "object" ? JSON.stringify(v) : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Filas → CSV (UTF-8 con BOM para que Excel lo abra bien). Las columnas sensibles se descartan. */
export function toCsv(rows: Row[]): string {
  const cols = rows.length === 0 ? [] : Object.keys(rows[0]).filter((c) => !SENSITIVE_COLUMN.test(c));
  const lines = [cols.map(cell).join(",")];
  for (const r of rows) lines.push(cols.map((c) => cell(r[c])).join(","));
  return "﻿" + lines.join("\r\n") + "\r\n";
}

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

export async function exportTenant(
  actor: Actor,
  tenantId: string,
  now: () => Date = () => new Date(),
): Promise<{ url: string; expiresAt: string; tables: number; files: number }> {
  if (!can(actor.role, "tenants:write")) throw new Error("forbidden");
  if (typeof tenantId !== "string" || !UUID.test(tenantId)) throw new Error("tenant_not_found");
  tenantId = tenantId.toLowerCase();
  if (tenantId === PLATFORM_TENANT_ID) throw new Error("platform_tenant");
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
  if (total > EXPORT_MAX_BYTES) {
    throw new ExportError("export_too_large", `Los archivos de la ONG pesan más de ${EXPORT_MAX_BYTES / 1024 / 1024} MB: no se pueden exportar de una sola vez. Pedí una exportación por partes al equipo técnico.`);
  }

  const zip: Zippable = {};
  const names = [...TENANT_TABLES, ...Object.keys(EXTRA_TABLES)];
  for (const table of names) {
    zip[`tablas/${table}.csv`] = [strToU8(toCsv(await readTable(table, tenantId))), { level: 6 }];
  }
  let files = 0;
  for (const { bucket, path: full } of listed) {
    const bytes = await downloadObject(bucket, tenantId, full);
    zip[`archivos/${bucket}/${full.slice(tenantId.length + 1)}`] = [bytes, { level: 0 }]; // ya vienen comprimidos (imágenes, PDF)
    files++;
  }

  const at = now();
  const path = await uploadExport(tenantId, `${stamp(at)}.zip`, zipSync(zip));
  const url = await signExport(tenantId, path, EXPORT_URL_TTL_SEC);
  await recordAudit({ actor, tenantId, action: "tenant.export", meta: { tables: names.length, files } });
  return { url, expiresAt: new Date(at.getTime() + EXPORT_URL_TTL_SEC * 1000).toISOString(), tables: names.length, files };
}
