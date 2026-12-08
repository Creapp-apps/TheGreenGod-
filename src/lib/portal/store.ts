import "server-only";
import { createPlatformClient } from "@/lib/platform/db";
import type { GateSnapshot, PortalMode } from "./gate";
import { PORTAL_MODES } from "./gate";

// Datos del portal de ingreso (access_portal_config y access_entries, tablas de plataforma). Cada operación recibe el
// tenantId ya resuelto por el servidor (proxy firmado o sesión del panel); nunca sale de input del usuario.

const GATE_TTL_MS = 10_000;
const gateCache = new Map<string, { until: number; snap: GateSnapshot }>();

const asMode = (m: unknown): PortalMode => ((PORTAL_MODES as readonly unknown[]).includes(m) ? (m as PortalMode) : "off");

/** Estado de la compuerta de la ONG, con caché de 10 s por proceso. Lanza si la base falla (el proxy falla abierto). */
export async function getGateSnapshot(tenantId: string): Promise<GateSnapshot> {
  const hit = gateCache.get(tenantId);
  if (hit && hit.until > Date.now()) return hit.snap;
  const db = createPlatformClient();
  const { data: cfg, error } = await db.from("access_portal_config").select("mode, capacity").eq("tenant_id", tenantId).maybeSingle();
  if (error) throw new Error(error.message);
  const mode = asMode(cfg?.mode);
  let hashes: string[] = [];
  if (mode === "open" || mode === "paused") {
    const { data, error: e2 } = await db.from("access_entries").select("token_hash").eq("tenant_id", tenantId).limit(1000);
    if (e2) throw new Error(e2.message);
    hashes = (data ?? []).map((r) => r.token_hash);
  }
  const snap: GateSnapshot = { mode, capacity: cfg?.capacity ?? 30, tokenHashes: new Set(hashes) };
  gateCache.set(tenantId, { until: Date.now() + GATE_TTL_MS, snap });
  return snap;
}

/** Olvida la caché de esa ONG (cambió el modo o los ingresos). Solo este proceso: las demás instancias lo ven en ≤10 s. */
export function invalidateGate(tenantId: string): void {
  gateCache.delete(tenantId);
}

export type PortalState = { mode: PortalMode; capacity: number; taken: number[] };

/** Lo que ve el visitante: modo, capacidad y los números de ingreso ocupados (nunca nombres). */
export async function getPortalState(tenantId: string): Promise<PortalState> {
  const db = createPlatformClient();
  const [cfg, entries] = await Promise.all([
    db.from("access_portal_config").select("mode, capacity").eq("tenant_id", tenantId).maybeSingle(),
    db.from("access_entries").select("seq").eq("tenant_id", tenantId).order("seq"),
  ]);
  if (cfg.error) throw new Error(cfg.error.message);
  if (entries.error) throw new Error(entries.error.message);
  return { mode: asMode(cfg.data?.mode), capacity: cfg.data?.capacity ?? 30, taken: (entries.data ?? []).map((r) => r.seq) };
}

export type ClaimResult = { result: "ok"; seq: number } | { result: "off" | "locked" | "paused" | "full" | "ip_limit" | "code_used" };

export async function claimAccess(tenantId: string, input: { first: string; last: string; tokenHash: string; ipHash: string; codeHash: string; codeLast4: string }): Promise<ClaimResult> {
  const { data, error } = await createPlatformClient().rpc("claim_access", {
    p_tenant: tenantId,
    p_first: input.first,
    p_last: input.last,
    p_token_hash: input.tokenHash,
    p_ip_hash: input.ipHash,
    p_code_hash: input.codeHash,
    p_code_last4: input.codeLast4,
  });
  if (error) throw new Error(error.message);
  const r = data?.[0];
  if (!r) throw new Error("claim_access: respuesta vacía");
  if (r.result === "ok" && typeof r.seq === "number") return { result: "ok", seq: r.seq };
  if (r.result === "off" || r.result === "locked" || r.result === "paused" || r.result === "full" || r.result === "ip_limit" || r.result === "code_used") return { result: r.result };
  throw new Error("claim_access: resultado desconocido");
}

// ── panel de administración ──────────────────────────────────────────────────────────────────────────────

export type AdminEntry = { id: string; seq: number; firstName: string; lastName: string; claimedAt: string };
export type AdminState = { mode: PortalMode; capacity: number; entries: AdminEntry[] };

export async function getAdminState(tenantId: string): Promise<AdminState> {
  const db = createPlatformClient();
  const [cfg, entries] = await Promise.all([
    db.from("access_portal_config").select("mode, capacity").eq("tenant_id", tenantId).maybeSingle(),
    db.from("access_entries").select("id, seq, first_name, last_name, claimed_at").eq("tenant_id", tenantId).order("seq"),
  ]);
  if (cfg.error) throw new Error(cfg.error.message);
  if (entries.error) throw new Error(entries.error.message);
  return {
    mode: asMode(cfg.data?.mode),
    capacity: cfg.data?.capacity ?? 30,
    entries: (entries.data ?? []).map((e) => ({ id: e.id, seq: e.seq, firstName: e.first_name, lastName: e.last_name, claimedAt: e.claimed_at })),
  };
}

/** Guarda modo y capacidad. No deja bajar la capacidad por debajo del mayor ingreso ocupado. */
export async function saveConfig(tenantId: string, input: { mode: PortalMode; capacity: number }): Promise<{ ok: true } | { ok: false; error: "ocupados"; maxSeq: number }> {
  const db = createPlatformClient();
  const { data: top, error: e1 } = await db.from("access_entries").select("seq").eq("tenant_id", tenantId).order("seq", { ascending: false }).limit(1);
  if (e1) throw new Error(e1.message);
  const maxSeq = top?.[0]?.seq ?? 0;
  if (input.capacity < maxSeq) return { ok: false, error: "ocupados", maxSeq };
  const { error } = await db.from("access_portal_config").upsert({ tenant_id: tenantId, mode: input.mode, capacity: input.capacity }, { onConflict: "tenant_id" });
  if (error) throw new Error(error.message);
  invalidateGate(tenantId);
  return { ok: true };
}

/** Libera un ingreso: el cupo vuelve a quedar disponible y el dispositivo que lo tenía deja de entrar. */
export async function releaseEntry(tenantId: string, entryId: string): Promise<void> {
  const { error } = await createPlatformClient().from("access_entries").delete().eq("tenant_id", tenantId).eq("id", entryId);
  if (error) throw new Error(error.message);
  invalidateGate(tenantId);
}
