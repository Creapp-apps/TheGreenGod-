import "server-only";
import { timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createPlatformClient } from "@/lib/platform/db";
import { hashToken, newToken } from "@/lib/identity/tokens";
import { hostConfigFromEnv } from "@/lib/tenant/host";
import { hostCache } from "@/lib/tenant/host-cache";
import type { Database } from "@/types/database.types";
import { nodeDnsVerifier, type DnsVerifier } from "./dns";
import { FakeDomainProvider } from "./fake";
import { normalizeCustomHostname } from "./hostname";
import type { DnsRecord, DomainProvider } from "./provider";
import { createVercelDomainProvider } from "./vercel";

// Servicio de dominios propios (spec §8.4/§8.6). Toda operación recibe el tenantId de la SESIÓN verificada y
// filtra por él: un domainId de otra ONG es "no_encontrado" y no se toca nada (set_primary_domain no valida la ONG,
// por eso se comprueba acá ANTES de llamarla). Verificación: el cliente carga un TXT `_miong-verify.<host>` con
// `miong-verify=<token>`; el token (256 bits) se muestra una sola vez y en base queda solo su hash SHA-256.

export const VERIFY_TXT_NAME = (h: string) => "_miong-verify." + h;
const TXT_PREFIX = "miong-verify=";

export type DomainDeps = { provider: DomainProvider; dns: DnsVerifier; db?: SupabaseClient<Database>; now?: () => Date };

export type DomainStatus = "pending" | "verified" | "misconfigured";

export type DomainView = {
  id: string;
  hostname: string;
  status: DomainStatus | "error";
  isPrimary: boolean;
  verifiedAt: string | null;
  lastCheckedAt: string | null;
  /** Registros que el cliente tiene que cargar (sin el valor del TXT propio, que no se guarda). */
  records: DnsRecord[];
  txtName: string;
};

// Proveedor de dev/test: un solo fake por proceso para que el estado sobreviva entre requests.
let devProvider: FakeDomainProvider | undefined;

/** Producción: Vercel desde el entorno; falla cerrado si falta algo. Dev/test: el fake (nunca red). */
export function defaultDomainDeps(env: Record<string, string | undefined> = process.env): { provider: DomainProvider; dns: DnsVerifier } {
  // Mismo criterio que hostConfigFromEnv: solo development/test son "no producción"; cualquier otro valor falla cerrado.
  if (env.NODE_ENV !== "development" && env.NODE_ENV !== "test") {
    const token = env.VERCEL_API_TOKEN;
    const projectId = env.VERCEL_PROJECT_ID;
    if (!token || !projectId) throw new Error("Faltan VERCEL_API_TOKEN o VERCEL_PROJECT_ID");
    return {
      provider: createVercelDomainProvider({ token, projectId, teamId: env.VERCEL_TEAM_ID || undefined }),
      dns: nodeDnsVerifier,
    };
  }
  devProvider ??= new FakeDomainProvider(true);
  return { provider: devProvider, dns: nodeDnsVerifier };
}

const clientOf = (deps: DomainDeps) => deps.db ?? createPlatformClient();
const COLS = "id, tenant_id, hostname, status, is_primary, verified_at, last_checked_at, dns_records";
type Row = {
  id: string;
  tenant_id: string;
  hostname: string;
  status: string;
  is_primary: boolean;
  verified_at: string | null;
  last_checked_at: string | null;
  dns_records: unknown;
};

function invalidate(tenantId: string, hostname?: string) {
  hostCache.invalidateTenant(tenantId);
  if (hostname) hostCache.invalidateHost(hostname); // también el not_found cacheado de un dominio recién verificado
}

async function ownedRow(db: SupabaseClient<Database>, tenantId: string, domainId: string): Promise<Row | null> {
  const { data, error } = await db.from("tenant_domains").select(COLS).eq("id", domainId).eq("tenant_id", tenantId).eq("kind", "custom").maybeSingle();
  if (error) throw new Error(`domains: ${error.code ?? "db"}`);
  return (data as Row | null) ?? null;
}

const asRecords = (v: unknown): DnsRecord[] => (Array.isArray(v) ? (v as DnsRecord[]) : []);

export async function listDomains(tenantId: string, deps: Pick<DomainDeps, "db"> = {}): Promise<DomainView[]> {
  const db = deps.db ?? createPlatformClient();
  const { data, error } = await db.from("tenant_domains").select(COLS).eq("tenant_id", tenantId).eq("kind", "custom").order("hostname");
  if (error) throw new Error(`domains: ${error.code ?? "db"}`);
  return ((data ?? []) as Row[]).map((r) => ({
    id: r.id,
    hostname: r.hostname,
    status: r.status as DomainView["status"],
    isPrimary: r.is_primary,
    verifiedAt: r.verified_at,
    lastCheckedAt: r.last_checked_at,
    records: asRecords(r.dns_records),
    txtName: VERIFY_TXT_NAME(r.hostname),
  }));
}

export type AddResult =
  | { ok: true; domainId: string; records: DnsRecord[] }
  | { ok: false; error: "invalido" | "ya_existe" | "proveedor" };

/**
 * Alta de un dominio propio en estado pending. `records` incluye el TXT propio con el token en claro: es la única
 * vez que se devuelve. Volver a agregar un dominio pending de la misma ONG genera un token nuevo.
 */
export async function addCustomDomain(tenantId: string, raw: string, deps: DomainDeps): Promise<AddResult> {
  const hostname = normalizeCustomHostname(raw, hostConfigFromEnv());
  if (!hostname) return { ok: false, error: "invalido" };
  const db = clientOf(deps);
  const { token, hash } = newToken();
  const txt: DnsRecord = { type: "TXT", name: VERIFY_TXT_NAME(hostname), value: TXT_PREFIX + token };

  const { data: existing, error: e1 } = await db.from("tenant_domains").select(COLS).eq("hostname", hostname).maybeSingle();
  if (e1) throw new Error(`domains: ${e1.code ?? "db"}`);
  const ex = existing as Row | null;
  // Cargado por otra ONG (o ya verificado acá): mismo error, sin revelar de quién ni llamar al proveedor.
  if (ex && (ex.tenant_id !== tenantId || ex.status !== "pending")) return { ok: false, error: "ya_existe" };
  if (ex) {
    const { error } = await db.from("tenant_domains").update({ verify_token_hash: hash }).eq("id", ex.id).eq("tenant_id", tenantId);
    if (error) throw new Error(`domains: ${error.code ?? "db"}`);
    return { ok: true, domainId: ex.id, records: [...asRecords(ex.dns_records), txt] };
  }

  // La fila reserva el hostname (único global) ANTES de tocar el proveedor: quien pierde la carrera no pisa al ganador.
  const { data: ins, error: e2 } = await db
    .from("tenant_domains")
    .insert({ tenant_id: tenantId, hostname, kind: "custom", status: "pending", verify_token_hash: hash })
    .select("id")
    .single();
  if (e2) {
    if (e2.code === "23505") return { ok: false, error: "ya_existe" };
    throw new Error(`domains: ${e2.code ?? "db"}`);
  }
  const id = (ins as { id: string }).id;
  let records: DnsRecord[];
  try {
    records = (await deps.provider.add(hostname)).records;
  } catch {
    await db.from("tenant_domains").delete().eq("id", id).eq("tenant_id", tenantId);
    return { ok: false, error: "proveedor" };
  }
  await db.from("tenant_domains").update({ dns_records: records as unknown as Database["public"]["Tables"]["tenant_domains"]["Update"]["dns_records"] }).eq("id", id).eq("tenant_id", tenantId);
  invalidate(tenantId, hostname);
  return { ok: true, domainId: id, records: [...records, txt] };
}

function txtMatches(values: string[], storedHash: string | null): boolean {
  if (!storedHash || !/^[0-9a-f]{64}$/.test(storedHash)) return false;
  const want = Buffer.from(storedHash, "hex");
  let ok = false;
  for (const v of values) {
    if (!v.startsWith(TXT_PREFIX)) continue;
    const got = Buffer.from(hashToken(v.slice(TXT_PREFIX.length).trim()), "hex");
    if (got.length === want.length && timingSafeEqual(got, want)) ok = true; // sin cortocircuito entre valores
  }
  return ok;
}

export type CheckResult = { status: DomainStatus | "error" } | { error: "no_encontrado" };

/**
 * Verifica un dominio. `verified_at` se fija SOLO si el TXT propio coincide Y el proveedor lo da por verificado
 * Y su configuración DNS no está mal. Un dominio ya verificado no vuelve a pedir el TXT: se re-chequea el proveedor.
 */
export async function checkDomain(tenantId: string, domainId: string, deps: DomainDeps): Promise<CheckResult> {
  const db = clientOf(deps);
  const row = await ownedRow(db, tenantId, domainId);
  if (!row) return { error: "no_encontrado" };
  const now = (deps.now?.() ?? new Date()).toISOString();
  const wasVerified = row.verified_at !== null;

  let status: DomainStatus;
  try {
    let owns = wasVerified;
    if (!owns) {
      const { data: h } = await db.from("tenant_domains").select("verify_token_hash").eq("id", row.id).eq("tenant_id", tenantId).maybeSingle();
      owns = txtMatches(await deps.dns.txt(VERIFY_TXT_NAME(row.hostname)), (h as { verify_token_hash: string | null } | null)?.verify_token_hash ?? null);
    }
    if (!owns) status = "pending";
    else if (!(await deps.provider.verify(row.hostname)).verified) status = wasVerified ? "misconfigured" : "pending";
    else status = (await deps.provider.config(row.hostname)).misconfigured ? "misconfigured" : "verified";
  } catch {
    return { status: "error" }; // DNS o proveedor caído: no se cambia nada
  }

  const { error } = await db
    .from("tenant_domains")
    .update({ status, verified_at: status === "pending" ? null : (row.verified_at ?? now), last_checked_at: now })
    .eq("id", row.id)
    .eq("tenant_id", tenantId);
  if (error) throw new Error(`domains: ${error.code ?? "db"}`);
  invalidate(tenantId, row.hostname);
  return { status };
}

export type PrimaryResult = { ok: true } | { ok: false; error: "no_encontrado" | "no_verificado" | "error" };

export async function setPrimaryDomain(tenantId: string, domainId: string, deps: DomainDeps): Promise<PrimaryResult> {
  const db = clientOf(deps);
  // La función SQL no valida la ONG: se comprueba acá, antes de llamarla.
  const row = await ownedRow(db, tenantId, domainId);
  if (!row) return { ok: false, error: "no_encontrado" };
  if (row.status !== "verified") return { ok: false, error: "no_verificado" };
  const { error } = await db.rpc("set_primary_domain", { p_domain_id: row.id });
  if (error) return { ok: false, error: "error" };
  invalidate(tenantId, row.hostname);
  return { ok: true };
}

export type RemoveResult = { ok: true } | { ok: false; error: "no_encontrado" | "es_primario" | "proveedor" | "error" };

export async function removeDomain(tenantId: string, domainId: string, deps: DomainDeps): Promise<RemoveResult> {
  const db = clientOf(deps);
  const row = await ownedRow(db, tenantId, domainId);
  if (!row) return { ok: false, error: "no_encontrado" };
  if (row.is_primary) {
    // El primario solo se borra si es el último dominio verificado; si hay otros, primero se elige otro primario.
    const { count } = await db
      .from("tenant_domains")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", tenantId)
      .eq("kind", "custom")
      .eq("status", "verified")
      .neq("id", row.id);
    if ((count ?? 0) > 0) return { ok: false, error: "es_primario" };
  }
  try {
    await deps.provider.remove(row.hostname);
  } catch {
    return { ok: false, error: "proveedor" };
  }
  const { error } = await db.from("tenant_domains").delete().eq("id", row.id).eq("tenant_id", tenantId);
  if (error) return { ok: false, error: "error" };
  invalidate(tenantId, row.hostname);
  return { ok: true };
}
