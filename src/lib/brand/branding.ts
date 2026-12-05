import "server-only";
import { cache } from "react";
import { raiseTenantAlert } from "@/lib/platform/alerts";
import { getTenantNameById } from "@/lib/platform/tenants";
import { PLATFORM_TENANT_ID } from "@/lib/tenant/constants";
import { getTenant } from "@/lib/tenant/current";
import { getTenantDb } from "@/lib/tenant/db";
import { rethrowTenantDenial } from "@/lib/tenant/request-db";
import { getTenantStorage } from "@/lib/tenant/storage";
import type { Database } from "@/types/database.types";
import { BRAND_ASSET_BUCKET, BRAND_ASSET_KINDS, isBrandAssetPath, type BrandAssetKind } from "./assets";
import { BRAND_NAME_MAX, BRAND_TAGLINE_MAX } from "./limits";
import { BASE_PALETTE, MIONG_BRAND } from "./defaults";
import { fixPalette, isHex, type BrandPalette, type PaletteKey } from "./palette";
import { stripControlAndBidi } from "./sanitize";

/**
 * Marca de una ONG (tabla tenant_branding, migración 0044).
 * - Se lee SIEMPRE con getTenantDb(tenantId) del pedido o de la sesión verificada: nunca de un parámetro del usuario.
 * - getBranding() usa cache() de React: vale solo dentro del mismo pedido. No hay caché de módulo (mezclaría ONG).
 * - Sin fila, o con columnas nulas o inválidas: paleta base (BASE_PALETTE) y el nombre de la ONG. Nunca la de otra.
 * - En el host de plataforma: la marca MiONG fija, sin ir a la base.
 * - saveBranding valida cada color (isHex), pasa la paleta por fixPalette y guarda solo rutas de logo de la ONG.
 *   El permiso (solo Presidente) lo controla la action que la llama, ANTES de llamarla (Task 9).
 */

type BrandingTable = Database["public"]["Tables"]["tenant_branding"]["Row"];
export type BrandingRow = Omit<BrandingTable, "tenant_id" | "updated_at">;

export type Branding = {
  tenantId: string;
  displayName: string;
  tagline: string | null;
  palette: BrandPalette;
  logoMarkUrl: string | null;
  logoWordmarkUrl: string | null;
  faviconUrl: string | null;
  ogImageUrl: string | null;
};

/** Columna de cada color, en el orden de PaletteKey (spec §5.1). */
export const COLOR_COLUMNS: Readonly<Record<PaletteKey, keyof BrandingRow>> = Object.freeze({
  primary: "color_primary",
  primaryDark: "color_primary_dark",
  tint: "color_tint",
  accent: "color_accent",
  night: "color_night",
  onNight: "color_on_night",
  onNightDim: "color_on_night_dim",
  line: "color_line",
  mist: "color_mist",
  ink: "color_ink",
  muted: "color_muted",
});

/** Columna de cada logo. */
export const LOGO_COLUMNS: Readonly<Record<BrandAssetKind, keyof BrandingRow>> = Object.freeze({
  mark: "logo_mark_path",
  wordmark: "logo_wordmark_path",
  favicon: "favicon_path",
  og: "og_image_path",
});


const PALETTE_KEYS = Object.keys(COLOR_COLUMNS) as PaletteKey[];

const text = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);

/**
 * Arma la marca a partir de la fila (o de ninguna). Pura.
 * Cada color nulo o inválido cae al de BASE_PALETTE; sin nombre propio, el de la ONG.
 * `publicUrl` convierte una ruta guardada en URL pública; si lanza (ruta ajena o rota), ese logo queda en null.
 */
export function brandingFromRow(row: BrandingRow | null, tenant: { id: string; name: string }, publicUrl: (path: string) => string | null): Branding {
  const palette = { ...BASE_PALETTE };
  for (const k of PALETTE_KEYS) {
    const v = row?.[COLOR_COLUMNS[k]];
    if (typeof v === "string" && isHex(v)) palette[k] = v.toLowerCase();
  }
  const url = (kind: BrandAssetKind): string | null => {
    const path = text(row?.[LOGO_COLUMNS[kind]]);
    if (!path) return null;
    try {
      return publicUrl(path) ?? null;
    } catch {
      return null;
    }
  };
  return {
    tenantId: tenant.id,
    displayName: text(row?.display_name) ?? tenant.name,
    tagline: text(row?.tagline),
    palette,
    logoMarkUrl: url("mark"),
    logoWordmarkUrl: url("wordmark"),
    faviconUrl: url("favicon"),
    ogImageUrl: url("og"),
  };
}

/** Marca fija de la plataforma (MiONG). Los logos de MiONG los pone la Task 10. */
function miongBranding(): Branding {
  return {
    tenantId: PLATFORM_TENANT_ID,
    displayName: MIONG_BRAND.name,
    tagline: null,
    palette: { ...MIONG_BRAND.palette },
    logoMarkUrl: null,
    logoWordmarkUrl: null,
    faviconUrl: null,
    ogImageUrl: null,
  };
}

async function readRow(tenantId: string): Promise<BrandingRow | null> {
  // select explícito (sin `*`) y literal: usage-scan lo lee del código
  const { data, error } = await getTenantDb(tenantId)
    .from("tenant_branding")
    .select(
      "display_name,tagline,logo_mark_path,logo_wordmark_path,favicon_path,og_image_path,color_primary,color_primary_dark,color_tint,color_accent,color_night,color_on_night,color_on_night_dim,color_line,color_mist,color_ink,color_muted",
    )
    .maybeSingle();
  if (error) throw new Error(`tenant_branding: ${error.code ?? ""} ${error.message}`.trim());
  return (data as BrandingRow | null) ?? null;
}

/** Rutas de logo guardadas hoy para `tenantId` (null = sin logo). Lanza si la lectura falla o la ONG está inactiva. */
export async function readBrandLogoPaths(tenantId: string): Promise<Record<BrandAssetKind, string | null>> {
  const row = await readRow(tenantId);
  const out = {} as Record<BrandAssetKind, string | null>;
  for (const k of BRAND_ASSET_KINDS) out[k] = text(row?.[LOGO_COLUMNS[k]]);
  return out;
}

/** ¿El error es de tabla o columna inexistente (esquema sin migrar)? PostgREST: PGRST205 / 42P01 / 42703. */
function isMissingBrandingTable(e: unknown): boolean {
  const msg = e instanceof Error ? e.message : "";
  return /PGRST20[0-9]|42P01|42703|schema cache|does not exist/i.test(msg);
}

/** Lee y arma la marca de `tenantId`. Una denegación de ONG (inactiva, sin firma) se relanza; otro error → marca base. */
async function loadBranding(tenantId: string, tenantName: () => Promise<string>): Promise<Branding> {
  let row: BrandingRow | null = null;
  try {
    row = await readRow(tenantId);
  } catch (e) {
    rethrowTenantDenial(e);
    console.error("[marca] no se pudo leer tenant_branding", e);
    // Si falta la tabla (migración 0045 sin aplicar) la marca base tapa el problema: se avisa a la plataforma.
    if (isMissingBrandingTable(e)) {
      await raiseTenantAlert({ kind: "branding_table_missing", severity: "critical", tenantId, scope: "tenant_branding", meta: { table: "tenant_branding" } });
    }
  }
  const name = text(row?.display_name) ?? (await tenantName());
  const storage = getTenantStorage(tenantId);
  return brandingFromRow(row, { id: tenantId, name }, (path) => storage.publicUrl(BRAND_ASSET_BUCKET, path));
}

/**
 * Marca de la ONG del pedido (Host firmado). cache() de React: una lectura por pedido y nunca entre pedidos.
 * En el host de plataforma devuelve la marca MiONG sin ir a la base.
 */
export const getBranding = cache(async (): Promise<Branding> => {
  const tenant = await getTenant();
  if (tenant.id === PLATFORM_TENANT_ID) return miongBranding();
  return loadBranding(tenant.id, async () => tenant.name);
});

/**
 * Marca de una ONG fuera de un pedido (PDF, bot, correos). `tenantId` sale de la sesión verificada o de la fila que
 * se procesa (ej. la conversación del webhook), nunca de input del usuario.
 */
export async function getBrandingForTenant(tenantId: string): Promise<Branding> {
  if (tenantId === PLATFORM_TENANT_ID) return miongBranding();
  return loadBranding(tenantId, () => getTenantNameById(tenantId));
}

/**
 * Marca para un documento (PDF): si la lectura de la marca falla (incluida una denegación de ONG, ya cubierta por el
 * permiso verificado antes), el documento sale con la marca neutra MiONG en vez de un 500. Solo cubre la lectura de marca.
 */
export async function getBrandingForDocument(tenantId: string): Promise<Branding> {
  try {
    return await getBrandingForTenant(tenantId);
  } catch (e) {
    // Solo el tipo de error: nada de la ONG ni del mensaje.
    console.error("[marca] no se pudo leer la marca para el documento; se usa la neutra", { name: (e as Error)?.name });
    return { ...miongBranding(), tenantId };
  }
}

// ── guardar ────────────────────────────────────────────────────────────────────────────────────────────────────

export type BrandingInput = {
  displayName?: string | null;
  tagline?: string | null;
  /** Colores a cambiar. Cada uno tiene que ser `#rrggbb`. La paleta completa pasa por fixPalette. */
  palette?: Partial<Record<PaletteKey, string>>;
  /** Rutas devueltas por uploadBrandAsset para ESTA ONG, o null para quitar el logo. */
  logos?: Partial<Record<BrandAssetKind, string | null>>;
};

export type SaveBrandingResult = { ok: true; palette: BrandPalette | null } | { ok: false; error: "invalido" | "error_guardar" };

type BrandingPatch = Partial<BrandingRow>;

/** Valida la entrada y arma el patch. null = algo inválido (no se guarda nada). */
function buildPatch(tenantId: string, input: BrandingInput, current: BrandingRow | null): { patch: BrandingPatch; palette: BrandPalette | null } | null {
  if (!input || typeof input !== "object") return null;
  const patch: BrandingPatch = {};

  if (input.displayName !== undefined) {
    if (input.displayName !== null && typeof input.displayName !== "string") return null;
    const v = text(stripControlAndBidi(input.displayName ?? ""));
    if (v !== null && v.length > BRAND_NAME_MAX) return null;
    patch.display_name = v;
  }
  if (input.tagline !== undefined) {
    if (input.tagline !== null && typeof input.tagline !== "string") return null;
    const v = text(stripControlAndBidi(input.tagline ?? ""));
    if (v !== null && v.length > BRAND_TAGLINE_MAX) return null;
    patch.tagline = v;
  }

  let palette: BrandPalette | null = null;
  if (input.palette !== undefined) {
    if (!input.palette || typeof input.palette !== "object") return null;
    const base = brandingFromRow(current, { id: tenantId, name: "" }, () => "").palette;
    for (const [k, v] of Object.entries(input.palette)) {
      if (!PALETTE_KEYS.includes(k as PaletteKey)) return null;
      if (typeof v !== "string" || !isHex(v)) return null;
      base[k as PaletteKey] = v.toLowerCase();
    }
    palette = fixPalette(base);
    for (const k of PALETTE_KEYS) {
      const fixed = palette[k].toLowerCase();
      if (!isHex(fixed)) return null;
      patch[COLOR_COLUMNS[k]] = fixed;
    }
  }

  if (input.logos !== undefined) {
    if (!input.logos || typeof input.logos !== "object") return null;
    for (const [k, v] of Object.entries(input.logos)) {
      if (!(BRAND_ASSET_KINDS as readonly string[]).includes(k)) return null;
      const kind = k as BrandAssetKind;
      if (v !== null && !isBrandAssetPath(tenantId, kind, v)) return null;
      patch[LOGO_COLUMNS[kind]] = v;
    }
  }
  return { patch, palette };
}

/**
 * Guarda la marca de `tenantId` (crea la fila si no existe). `tenantId` sale de la sesión verificada y la action ya
 * controló el permiso. No pone tenant_id en el cuerpo: lo agrega getTenantDb.
 */
export async function saveBranding(tenantId: string, input: BrandingInput): Promise<SaveBrandingResult> {
  let current: BrandingRow | null;
  try {
    current = await readRow(tenantId);
  } catch (e) {
    rethrowTenantDenial(e);
    console.error("[marca] saveBranding: no se pudo leer", e);
    return { ok: false, error: "error_guardar" };
  }
  const built = buildPatch(tenantId, input, current);
  if (!built) return { ok: false, error: "invalido" };
  if (Object.keys(built.patch).length === 0) return { ok: true, palette: built.palette };
  try {
    const { error } = await getTenantDb(tenantId).from("tenant_branding").upsert(built.patch, { onConflict: "tenant_id" });
    if (error) throw new Error(error.message);
  } catch (e) {
    rethrowTenantDenial(e);
    console.error("[marca] saveBranding: no se pudo guardar", e);
    return { ok: false, error: "error_guardar" };
  }
  return { ok: true, palette: built.palette };
}
