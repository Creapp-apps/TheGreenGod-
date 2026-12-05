// Lógica pura de los scripts de la Fase 5 (scripts/migrate-tgg-integration.ts y scripts/rotate-integrations-kek.ts).
// Vive acá para poder probarla con vitest. Sin cliente de base propio: el script le pasa lo que necesita.
import { currentKeyVersion, reencryptSecrets, fromPgBytea, toPgBytea, type IntegrationProvider } from "../crypto/integration-secrets";
import { assertLocalSupabaseUrl, confirmHost } from "../platform/create-admin";

export { confirmHost };

export type RunMode = { kind: "dry" } | { kind: "local" } | { kind: "hosted" };

/**
 * Simulacro por defecto. `--yes` escribe solo contra Supabase local; `--yes-hosted` escribe contra cualquier URL y
 * exige además `--i-have-a-backup`. Lanza (mensaje es-AR) ante una combinación peligrosa.
 */
export function parseRunMode(args: readonly string[], supabaseUrl: string): RunMode {
  const yes = args.includes("--yes");
  const hosted = args.includes("--yes-hosted");
  const backup = args.includes("--i-have-a-backup");
  if (yes && hosted) throw new Error("Usá --yes (local) o --yes-hosted (hospedado), no las dos.");
  if (hosted) {
    if (!backup) throw new Error("Me niego: --yes-hosted exige también --i-have-a-backup (hacé el respaldo antes: docs/runbooks/backup-restore.md).");
    return { kind: "hosted" };
  }
  if (yes) {
    assertLocalSupabaseUrl(supabaseUrl, false); // lanza si la URL no es local
    return { kind: "local" };
  }
  return { kind: "dry" };
}

/** "••••1234": nunca más de los últimos 4. */
export function maskSecret(v: string): string {
  return v.length <= 4 ? "••••" : `••••${v.slice(-4)}`;
}

/** Reemplaza cualquier aparición de un secreto completo por su máscara (red de seguridad antes de imprimir). */
export function redact(text: string, secrets: readonly string[]): string {
  let out = text;
  for (const s of [...secrets].filter((x) => x.length > 0).sort((a, b) => b.length - a.length)) out = out.split(s).join(maskSecret(s));
  return out;
}

export type TggPlan =
  | { ok: true; secrets: { appSecret: string; verifyToken: string; graphToken: string }; publicIdentifiers: Record<string, string> }
  | { ok: false; missing: string[] };

type Env = Record<string, string | undefined>;

export function buildTggPlan(env: Env): TggPlan {
  const need = { appSecret: "META_APP_SECRET", verifyToken: "META_VERIFY_TOKEN", graphToken: "META_GRAPH_TOKEN" } as const;
  const missing = Object.values(need).filter((k) => !env[k]?.trim());
  if (missing.length > 0) return { ok: false, missing };
  const pub: Record<string, string> = {};
  const put = (key: string, raw: string | undefined, digitsOnly = false) => {
    const v = (digitsOnly ? (raw ?? "").replace(/\D/g, "") : (raw ?? "").trim());
    if (v) pub[key] = v;
  };
  put("phone_number_id", env.WHATSAPP_PHONE_NUMBER_ID);
  put("ig_user_id", env.IG_USER_ID);
  put("page_id", env.PAGE_ID);
  put("chat_number", env.WHATSAPP_CHAT_NUMBER, true);
  return {
    ok: true,
    secrets: { appSecret: env.META_APP_SECRET!.trim(), verifyToken: env.META_VERIFY_TOKEN!.trim(), graphToken: env.META_GRAPH_TOKEN!.trim() },
    publicIdentifiers: pub,
  };
}

/** Ids públicos: lo que ya hay se conserva y lo que trae el entorno pisa solo las claves que trae. */
export function mergePublicIdentifiers(existing: Record<string, string> | undefined, fromEnv: Record<string, string>): Record<string, string> {
  return { ...(existing ?? {}), ...fromEnv };
}

/**
 * ¿Ya hay una fila de la integración? Avisos es-AR (para simulacro y apply). Con credenciales ya guardadas, aplicar
 * exige --force (las variables de entorno pueden estar desactualizadas respecto de lo que se cargó en la pantalla).
 */
export function assessExisting(
  row: { status: string; hasSecrets: boolean; publicIdentifiers: Record<string, string> } | null,
  opts: { force: boolean; applying: boolean },
): { warnings: string[]; abort: string | null } {
  if (!row) return { warnings: [], abort: null };
  const warnings = [`YA EXISTE una integración meta para esta ONG (estado: ${row.status}).`];
  if (row.hasSecrets) warnings.push("Tiene credenciales guardadas: aplicar las reemplazaría por las del entorno del script (solo con --force).");
  warnings.push(`Los ids públicos se combinan: se conservan los que ya tiene (${Object.keys(row.publicIdentifiers).join(", ") || "ninguno"}) y se pisan solo los que trae el entorno.`);
  const abort = opts.applying && row.hasSecrets && !opts.force ? "Me niego a pisar credenciales ya guardadas sin --force. Revisá Ajustes → Integraciones o agregá --force a propósito." : null;
  return { warnings, abort };
}

/** Líneas legibles del plan, con secretos enmascarados. */
export function describePlan(plan: Extract<TggPlan, { ok: true }>): string[] {
  return [
    ...Object.entries(plan.secrets).map(([k, v]) => `  secreto ${k}: ${maskSecret(v)}`),
    ...Object.entries(plan.publicIdentifiers).map(([k, v]) => `  ${k}: ${v}`),
  ];
}

export type RotationRow = { tenant_id: string; provider: IntegrationProvider; secrets_encrypted: string; key_version: number };
export type RotationStore = {
  /** Filas con credenciales y key_version menor a la indicada. */
  listOlderThan(version: number): Promise<RotationRow[]>;
  /**
   * Escribe solo si la fila sigue en su versión vieja (evita pisar una rotación o un guardado en paralelo).
   * Devuelve false ante un conflicto de versión; lanza ante un error de base.
   */
  update(row: RotationRow, secretsEncrypted: string, version: number): Promise<boolean>;
};

/** Re-cifra con la versión actual. Con apply=false descifra y re-cifra en memoria (detecta filas ilegibles) y no escribe. */
export async function rotateKek(store: RotationStore, opts: { apply: boolean }): Promise<{ current: number; pending: number; rotated: number; failed: number; conflicts: number; dbErrors: number }> {
  const current = currentKeyVersion();
  const rows = await store.listOlderThan(current);
  let rotated = 0;
  let failed = 0;
  let conflicts = 0;
  let dbErrors = 0;
  for (const row of rows) {
    let enc: ReturnType<typeof reencryptSecrets>;
    try {
      enc = reencryptSecrets(row.tenant_id, row.provider, fromPgBytea(row.secrets_encrypted), row.key_version);
    } catch {
      failed++; // clave vieja ausente o credenciales ilegibles
      continue;
    }
    if (!opts.apply) continue;
    try {
      if (await store.update(row, toPgBytea(enc.bytes), enc.keyVersion)) rotated++;
      else {
        conflicts++;
        failed++;
      }
    } catch {
      dbErrors++;
      failed++;
    }
  }
  return { current, pending: rows.length, rotated, failed, conflicts, dbErrors };
}
