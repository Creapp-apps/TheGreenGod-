import "server-only";
import { randomBytes } from "node:crypto";
import { raiseTenantAlert } from "@/lib/platform/alerts";
import { createPlatformClient } from "@/lib/platform/db";
import {
  decryptSecrets,
  encryptSecrets,
  fromPgBytea,
  last4,
  toPgBytea,
  type IntegrationProvider,
  type SecretPayload,
} from "@/lib/crypto/integration-secrets";
import type { Database } from "@/types/database.types";

// Servicio de integraciones por ONG (tenant_integrations, tabla de plataforma). Cada operación recibe el tenantId
// de la sesión o de la fila ya resuelta y filtra por él; nunca sale de input del usuario. Los secretos se descifran
// solo acá, para módulos de servidor; la fila pública (IntegrationRow) solo trae los últimos 4 de cada uno.

export type IntegrationStatus = "connected" | "disconnected" | "error";

export type IntegrationRow = {
  id: string;
  tenantId: string;
  provider: IntegrationProvider;
  webhookKey: string;
  publicIdentifiers: Record<string, string>;
  status: IntegrationStatus;
  hasSecrets: boolean;
  secretHints: Record<string, string>;
  lastOkAt: string | null;
  lastErrorAt: string | null;
  lastPolledAt: string | null;
};

type DbRow = Database["public"]["Tables"]["tenant_integrations"]["Row"];

const REQUIRED_SECRETS: Record<IntegrationProvider, readonly string[]> = {
  meta: ["appSecret", "verifyToken", "graphToken"],
  mercadopago: [],
  whatsapp: [],
  instagram: [],
};

// Caché de proceso de 15 s. Limitación conocida: solo se invalida en ESTA instancia; las demás instancias del servidor
// (y el shim legado, que lee por este servicio) siguen viendo el valor viejo hasta 15 s después de guardar,
// desconectar o rotar. Ver docs/runbooks/integraciones-meta.md.
const CACHE_TTL_MS = 15_000;
// Generación por ONG (más una global para el borrado total): una lectura en vuelo que empezó antes de una
// invalidación no puede volver a poblar el caché con el valor viejo.
const generations = new Map<string, number>();
let globalGeneration = 0;
const generationOf = (tenantId: string) => `${globalGeneration}.${generations.get(tenantId) ?? 0}`;
const cache = new Map<string, { at: number; value: { row: IntegrationRow; secrets: SecretPayload } | null }>();
const cacheKey = (tenantId: string, provider: IntegrationProvider) => `${tenantId}|${provider}`;

export function invalidateIntegrationCache(tenantId?: string): void {
  if (!tenantId) {
    globalGeneration++;
    return cache.clear();
  }
  generations.set(tenantId, (generations.get(tenantId) ?? 0) + 1);
  for (const k of [...cache.keys()]) if (k.startsWith(`${tenantId}|`)) cache.delete(k);
}

function decryptRow(r: DbRow): SecretPayload {
  if (!r.secrets_encrypted || r.key_version == null) return {};
  return decryptSecrets(r.tenant_id, r.provider as IntegrationProvider, fromPgBytea(r.secrets_encrypted), r.key_version);
}

function toResult(r: DbRow, preSecrets?: SecretPayload): { row: IntegrationRow; secrets: SecretPayload } {
  const secrets = preSecrets ?? decryptRow(r);
  const hints: Record<string, string> = {};
  for (const [k, v] of Object.entries(secrets)) hints[k] = last4(v);
  return {
    secrets,
    row: {
      id: r.id,
      tenantId: r.tenant_id,
      provider: r.provider as IntegrationProvider,
      webhookKey: r.webhook_key,
      publicIdentifiers: (r.public_identifiers ?? {}) as Record<string, string>,
      status: r.status as IntegrationStatus,
      hasSecrets: Object.keys(secrets).length > 0,
      secretHints: hints,
      lastOkAt: r.last_ok_at,
      lastErrorAt: r.last_error_at,
      lastPolledAt: r.last_polled_at,
    },
  };
}

async function readRow(tenantId: string, provider: IntegrationProvider): Promise<DbRow | null> {
  const { data, error } = await createPlatformClient()
    .from("tenant_integrations")
    .select("*")
    .eq("tenant_id", tenantId)
    .eq("provider", provider)
    .maybeSingle();
  if (error) throw new Error(`integrations_read_failed: ${error.message}`);
  return data;
}

export async function getIntegration(tenantId: string, provider: IntegrationProvider): Promise<IntegrationRow | null> {
  const r = await readRow(tenantId, provider);
  if (!r) return null;
  try {
    return toResult(r).row;
  } catch {
    // un ciphertext ilegible no rompe la pantalla de ajustes: se muestra como error, sin pistas de secretos
    const row = toResult(r, {}).row;
    return { ...row, status: "error", hasSecrets: true, secretHints: {} };
  }
}

export async function getIntegrationSecrets(
  tenantId: string,
  provider: IntegrationProvider,
): Promise<{ row: IntegrationRow; secrets: SecretPayload } | null> {
  const key = cacheKey(tenantId, provider);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.value ? structuredClone(hit.value) : null;
  const gen = generationOf(tenantId);
  const r = await readRow(tenantId, provider);
  const value = r ? toResult(r) : null;
  if (gen === generationOf(tenantId)) cache.set(key, { at: Date.now(), value: value ? structuredClone(value) : null });
  return value;
}

/** Número público del chat de WhatsApp de la ONG (enlace wa.me del sitio). null sin integración o sin número. No descifra nada. */
export async function getPublicChatNumber(tenantId: string): Promise<string | null> {
  const r = await readRow(tenantId, "meta");
  const n = (r?.public_identifiers as Record<string, string> | null | undefined)?.chat_number;
  return typeof n === "string" && n !== "" ? n : null;
}

/** Resuelve la integración por la clave de la URL del webhook. null = clave inexistente, ONG no activa o integración no conectada. */
export async function findByWebhookKey(webhookKey: string): Promise<{ row: IntegrationRow; secrets: SecretPayload } | null> {
  const db = createPlatformClient();
  const { data, error } = await db.from("tenant_integrations").select("*").eq("webhook_key", webhookKey).maybeSingle();
  if (error) throw new Error(`integrations_read_failed: ${error.message}`);
  if (!data || data.status !== "connected") return null;
  const t = await db.from("tenants").select("status").eq("id", data.tenant_id).maybeSingle();
  if (t.error) throw new Error(`integrations_read_failed: ${t.error.message}`);
  if (t.data?.status !== "active") return null;
  try {
    return toResult(data);
  } catch (e) {
    // credenciales ilegibles (ciphertext de otra ONG, clave ausente): igual que una clave inexistente, nunca un 500 con detalle
    if (isSecretUnreadableError(e)) {
      console.error(JSON.stringify({ event: "webhook_integration_unreadable", tenant_id: data.tenant_id }));
      await raiseTenantAlert({ kind: "integration_unreadable", severity: "critical", tenantId: data.tenant_id });
      return null;
    }
    throw e;
  }
}

/** ¿El error es de credenciales que no se pueden leer (descifrado o clave de cifrado), y no de la base? */
export function isSecretUnreadableError(e: unknown): boolean {
  const m = e instanceof Error ? e.message : "";
  return m === "integrations_decrypt_failed" || m === "integrations_secret_invalid" || m === "integrations_bytea_invalid" || m.startsWith("integrations_kek_");
}

const SAVE_MAX_ATTEMPTS = 3;

// Ids públicos: `publicIdentifiers` reemplaza el mapa entero (scripts de migración); `identifierPatch` aplica solo los
// cambios (set/delete) sobre lo que haya guardado en el momento de escribir, en cada reintento, para no pisar lo que
// otro guardado concurrente haya cambiado.
export type SaveInput = {
  publicIdentifiers?: Record<string, string>;
  identifierPatch?: { set?: Record<string, string>; delete?: string[] };
  secrets: Partial<SecretPayload>;
};

/**
 * Guarda con concurrencia optimista: lee la fila (y su updated_at), mezcla los secretos y escribe condicionando a
 * ese updated_at. Si otra escritura se coló en el medio no afecta filas: se relee, se vuelve a mezclar y se
 * reintenta (hasta 3 veces; después `integrations_conflict`). Así dos guardados concurrentes de secretos
 * distintos conservan ambos. El caché se invalida después de la escritura, también si falló.
 */
export async function saveIntegration(
  tenantId: string,
  provider: IntegrationProvider,
  input: SaveInput,
): Promise<IntegrationRow> {
  try {
    for (let attempt = 0; attempt < SAVE_MAX_ATTEMPTS; attempt++) {
      const saved = await trySave(tenantId, provider, input);
      if (saved) return saved;
    }
    throw new Error("integrations_conflict");
  } finally {
    invalidateIntegrationCache(tenantId);
  }
}

async function trySave(
  tenantId: string,
  provider: IntegrationProvider,
  input: SaveInput,
): Promise<IntegrationRow | null> {
  const existing = await readRow(tenantId, provider);
  const required = REQUIRED_SECRETS[provider];
  const provided = Object.entries(input.secrets).filter(([, v]) => typeof v === "string" && v !== "");
  let merged: SecretPayload = {};
  try {
    merged = existing ? decryptRow(existing) : {};
  } catch {
    // credenciales guardadas ilegibles: solo se pueden reemplazar si llegan completas
    const complete = provided.length > 0 && required.every((k) => provided.some(([pk]) => pk === k));
    if (!complete) throw new Error("No se pueden leer las credenciales guardadas. Cargá todas las credenciales de nuevo para reemplazarlas.");
    merged = {};
  }
  for (const [k, v] of provided) merged[k] = v as string;

  const keys = Object.keys(merged);
  const complete = required.every((k) => merged[k]) && (required.length > 0 || keys.length > 0);
  const enc = keys.length > 0 ? encryptSecrets(tenantId, provider, merged) : null;
  let publicIdentifiers: Record<string, string> = { ...input.publicIdentifiers };
  if (input.identifierPatch) {
    publicIdentifiers = { ...(input.publicIdentifiers ?? ((existing?.public_identifiers ?? {}) as Record<string, string>)) };
    for (const k of input.identifierPatch.delete ?? []) delete publicIdentifiers[k];
    Object.assign(publicIdentifiers, input.identifierPatch.set ?? {});
  }
  const values = {
    public_identifiers: publicIdentifiers,
    secrets_encrypted: enc ? toPgBytea(enc.bytes) : null,
    key_version: enc ? enc.keyVersion : null,
    status: complete ? "connected" : "disconnected",
  };
  const db = createPlatformClient();

  if (existing) {
    const { data, error } = await db
      .from("tenant_integrations")
      .update(values)
      .eq("tenant_id", tenantId)
      .eq("provider", provider)
      .eq("updated_at", existing.updated_at)
      .select("*")
      .maybeSingle();
    if (error) throw new Error(`integrations_save_failed: ${error.message}`);
    return data ? toResult(data).row : null; // null = otra escritura se adelantó
  }
  const { data, error } = await db
    .from("tenant_integrations")
    .insert({ tenant_id: tenantId, provider, ...values })
    .select("*")
    .single();
  // otra escritura creó la fila de esta ONG entre la lectura y el insert: se reintenta como actualización
  if (error && /tenant_integrations_tenant_provider_key/.test(error.message)) return null;
  if (error) throw new Error(`integrations_save_failed: ${error.message}`);
  return toResult(data).row;
}

async function patch(tenantId: string, provider: IntegrationProvider, values: Database["public"]["Tables"]["tenant_integrations"]["Update"], invalidate = true) {
  const { error } = await createPlatformClient()
    .from("tenant_integrations")
    .update(values)
    .eq("tenant_id", tenantId)
    .eq("provider", provider);
  if (invalidate) invalidateIntegrationCache(tenantId);
  if (error) throw new Error(`integrations_update_failed: ${error.message}`);
}

export async function disconnectIntegration(tenantId: string, provider: IntegrationProvider): Promise<void> {
  await patch(tenantId, provider, { secrets_encrypted: null, key_version: null, status: "disconnected" });
}

export async function rotateWebhookKey(tenantId: string, provider: IntegrationProvider): Promise<string> {
  const webhookKey = randomBytes(24).toString("hex");
  await patch(tenantId, provider, { webhook_key: webhookKey });
  return webhookKey;
}

export const markIntegrationOk = (tenantId: string, provider: IntegrationProvider) =>
  patch(tenantId, provider, { last_ok_at: new Date().toISOString() }, false);

export const markIntegrationError = (tenantId: string, provider: IntegrationProvider) =>
  patch(tenantId, provider, { last_error_at: new Date().toISOString() }, false);

export const markPolled = (tenantId: string, provider: IntegrationProvider) =>
  patch(tenantId, provider, { last_polled_at: new Date().toISOString() }, false);

/** Marca la corrida del cron de inactividad para estas ONG (las que se procesaron, bien o mal), para rotar. No lanza. */
export async function markInactivityRun(tenantIds: string[]): Promise<void> {
  if (tenantIds.length === 0) return;
  try {
    const { error } = await createPlatformClient()
      .from("tenant_integrations")
      .update({ last_inactivity_run_at: new Date().toISOString() })
      .eq("provider", "meta")
      .in("tenant_id", tenantIds);
    if (error) console.error("[integraciones] no se pudo marcar la corrida de inactividad", { code: error.code });
  } catch {
    console.error("[integraciones] no se pudo marcar la corrida de inactividad");
  }
}

/** ONG activas con Meta conectada, las nunca consultadas primero. Para los crons por ONG. */
export async function listActiveMetaTenants(
  // `rotateBy`: columna que ordena (las nunca procesadas primero). instagram-sync rota por last_polled_at; el cron de
  // inactividad, por la suya (last_inactivity_run_at), para que los dos no se pisen.
  opts: { requireIg?: boolean; limit?: number; rotateBy?: "last_polled_at" | "last_inactivity_run_at" } = {},
): Promise<Array<{ tenantId: string; publicIdentifiers: Record<string, string> }>> {
  let q = createPlatformClient()
    .from("tenant_integrations")
    .select("tenant_id, public_identifiers, tenants!inner(status)")
    .eq("provider", "meta")
    .eq("status", "connected")
    .eq("tenants.status", "active");
  if (opts.requireIg) q = q.not("public_identifiers->>ig_user_id", "is", null);
  q = q.order(opts.rotateBy ?? "last_polled_at", { ascending: true, nullsFirst: true });
  if (opts.limit) q = q.limit(opts.limit);
  const { data, error } = await q;
  if (error) throw new Error(`integrations_list_failed: ${error.message}`);
  return (data ?? []).map((r) => ({ tenantId: r.tenant_id, publicIdentifiers: (r.public_identifiers ?? {}) as Record<string, string> }));
}
