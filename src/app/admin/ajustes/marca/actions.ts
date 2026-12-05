"use server";

import { z } from "zod";
import { requirePermission } from "@/lib/auth/roles";
import { BRAND_ASSET_BUCKET, BRAND_ASSET_KINDS, BRAND_ASSET_MAX_BYTES, BrandAssetError, isBrandAssetPath, uploadBrandAsset, type BrandAssetKind } from "@/lib/brand/assets";
import { readBrandLogoPaths, saveBranding as saveBrandingRow } from "@/lib/brand/branding";
import { fixPalette, isHex, validatePalette, type BrandPalette, type PaletteIssue } from "@/lib/brand/palette";
import { sanitizeMetaText } from "@/lib/brand/sanitize";
import { rethrowTenantDenial } from "@/lib/tenant/request-db";
import { getTenantStorage } from "@/lib/tenant/storage";
import { QuotaError, QUOTA_MESSAGES } from "@/lib/usage/quotas";
import { BRAND_NAME_MAX, BRAND_TAGLINE_MAX } from "@/lib/brand/limits";
import { LOGO_ERROR_MESSAGES, LOGO_GENERIC_ERROR, LOGO_MISSING_FILE } from "./messages";

// Reglas de esta pantalla (solo Presidente: permiso `marca`):
// - Cada action pide el permiso ANTES de leer nada del request. El tenantId sale SOLO de requirePermission (sesión
//   verificada): ningún campo del form, del input ni de los argumentos lo reemplaza (lo que traiga de más se descarta).
// - Sin permiso, requirePermission redirige (lanza): no se escribe nada y no hay resultado "permiso" que devolver.
// - El servidor revalida SIEMPRE: el cliente solo previsualiza. Rutas de logo nunca vienen del cliente: las genera
//   uploadBrandAsset (para la ONG de la sesión) y saveBranding solo acepta rutas propias.
// - Tamaño: bodySizeLimit de Server Actions es GLOBAL (12 MB en next.config.ts, por los comprobantes y documentos de
//   la ONG), así que no se puede bajar solo para los logos. El tope de 512 KB se aplica acá sobre `File.size`, ANTES
//   de leer los bytes, y de nuevo dentro de uploadBrandAsset.
// - Sin revalidatePath/revalidateTag: las páginas dependen del Host y son dinámicas.

export type SaveBrandingInput = { displayName: string; tagline: string | null; palette: BrandPalette };
export type SaveBrandingResult =
  | { ok: true }
  | { ok: false; error: "invalido" | "contraste" | "guardar"; issues?: PaletteIssue[]; suggestion?: BrandPalette };

const hex = z.string().refine(isHex);
const paletteSchema = z.object({
  primary: hex,
  primaryDark: hex,
  tint: hex,
  accent: hex,
  night: hex,
  onNight: hex,
  onNightDim: hex,
  line: hex,
  mist: hex,
  ink: hex,
  muted: hex,
});

const inputSchema = z.object({
  // Largo en el valor recibido (después de recortar), no en el saneado: un nombre pasado de largo se rechaza.
  displayName: z.string().trim().min(1).max(BRAND_NAME_MAX),
  tagline: z.string().trim().max(BRAND_TAGLINE_MAX).nullable(),
  palette: paletteSchema,
});

export async function saveBranding(input: SaveBrandingInput): Promise<SaveBrandingResult> {
  const { tenantId } = await requirePermission("marca");
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalido" };

  const displayName = sanitizeMetaText(parsed.data.displayName, BRAND_NAME_MAX);
  if (displayName === "") return { ok: false, error: "invalido" };
  const tagline = parsed.data.tagline === null ? null : sanitizeMetaText(parsed.data.tagline, BRAND_TAGLINE_MAX) || null;
  const palette = { ...parsed.data.palette } as BrandPalette;

  const issues = validatePalette(palette);
  if (issues.length > 0) {
    const suggestion = fixPalette(palette);
    return { ok: false, error: "contraste", issues, ...(validatePalette(suggestion).length === 0 ? { suggestion } : {}) };
  }

  // Los logos no se tocan acá (otra action): solo nombre, lema y colores.
  const res = await saveBrandingRow(tenantId, { displayName, tagline, palette });
  if (!res.ok) return { ok: false, error: res.error === "invalido" ? "invalido" : "guardar" };
  return { ok: true };
}

export type UploadBrandLogoResult = { ok: true; url: string } | { ok: false; error: "archivo"; message: string };
export type RemoveBrandLogoResult = { ok: true } | { ok: false; error: "archivo" | "guardar"; message: string };

const isKind = (k: unknown): k is BrandAssetKind => typeof k === "string" && (BRAND_ASSET_KINDS as readonly string[]).includes(k);

/** Borra el archivo viejo del logo (mejor esfuerzo: si falla queda huérfano, nunca se muestra). Solo rutas propias. */
async function removeStored(tenantId: string, kind: BrandAssetKind, path: string | null): Promise<void> {
  if (!path || !isBrandAssetPath(tenantId, kind, path)) return;
  try {
    await getTenantStorage(tenantId).remove(BRAND_ASSET_BUCKET, [path]);
  } catch (e) {
    console.error("[marca] no se pudo borrar un logo anterior", { name: (e as Error)?.name });
  }
}

/** FormData: `file` (PNG, JPG o WebP de hasta 500 KB). Sube el logo, guarda la ruta nueva y recién después borra el anterior. */
export async function uploadBrandLogo(kind: BrandAssetKind, form: FormData): Promise<UploadBrandLogoResult> {
  const { tenantId } = await requirePermission("marca");
  const fail = (message: string): UploadBrandLogoResult => ({ ok: false, error: "archivo", message });
  if (!isKind(kind)) return fail(LOGO_ERROR_MESSAGES.kind);
  const file = form instanceof FormData ? form.get("file") : null;
  if (!(file instanceof Blob) || file.size === 0) return fail(LOGO_MISSING_FILE);
  // Antes de leer un solo byte (bodySizeLimit es global y mayor).
  if (file.size > BRAND_ASSET_MAX_BYTES) return fail(LOGO_ERROR_MESSAGES.tamano);

  let previous: string | null = null;
  try {
    previous = (await readBrandLogoPaths(tenantId))[kind];
  } catch (e) {
    rethrowTenantDenial(e);
    console.error("[marca] no se pudo leer el logo actual", { name: (e as Error)?.name });
    return fail(LOGO_GENERIC_ERROR);
  }

  let path: string;
  try {
    path = await uploadBrandAsset(tenantId, kind, { bytes: await file.arrayBuffer(), type: file.type });
  } catch (e) {
    if (e instanceof BrandAssetError) return fail(LOGO_ERROR_MESSAGES[e.code]);
    if (e instanceof QuotaError) return fail(QUOTA_MESSAGES[e.code]);
    rethrowTenantDenial(e);
    console.error("[marca] falló la subida de un logo", { name: (e as Error)?.name });
    return fail(LOGO_GENERIC_ERROR);
  }

  const saved = await saveBrandingRow(tenantId, { logos: { [kind]: path } });
  if (!saved.ok) {
    await removeStored(tenantId, kind, path); // no queda huérfano el archivo recién subido
    return fail(LOGO_GENERIC_ERROR);
  }
  if (previous !== path) await removeStored(tenantId, kind, previous);
  return { ok: true, url: getTenantStorage(tenantId).publicUrl(BRAND_ASSET_BUCKET, path) };
}

/** Quita el logo de ese tipo (la ONG vuelve al isotipo neutro) y borra el archivo. */
export async function removeBrandLogo(kind: BrandAssetKind): Promise<RemoveBrandLogoResult> {
  const { tenantId } = await requirePermission("marca");
  if (!isKind(kind)) return { ok: false, error: "archivo", message: LOGO_ERROR_MESSAGES.kind };
  let previous: string | null = null;
  try {
    previous = (await readBrandLogoPaths(tenantId))[kind];
  } catch (e) {
    rethrowTenantDenial(e);
    return { ok: false, error: "guardar", message: "No pudimos quitar el logo. Probá de nuevo." };
  }
  const saved = await saveBrandingRow(tenantId, { logos: { [kind]: null } });
  if (!saved.ok) return { ok: false, error: "guardar", message: "No pudimos quitar el logo. Probá de nuevo." };
  await removeStored(tenantId, kind, previous);
  return { ok: true };
}
