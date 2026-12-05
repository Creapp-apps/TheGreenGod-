import { z } from "zod";

// Fotos de la landing que el admin puede cambiar y reencuadrar. Cada "slot" es un lugar
// del sitio con su propia foto: qué imagen, cuánto la oscurece el overlay (0–1), cuánto
// se desenfoca (px), el punto focal (% del ancho/alto) y el zoom.
export const LANDING_MEDIA_KEY = "landing_media";

export const SLOT_IDS = ["hero", "intro", "steps", "path1", "path2", "path3", "path4", "authz", "outro", "guias", "catalogo", "turnos", "asociarme", "contacto"] as const;
export type SlotId = (typeof SLOT_IDS)[number];

export type SlotConfig = {
  src: string;
  overlay: number;
  blur: number;
  fx: number;
  fy: number;
  zoom: number;
};
export type LandingMedia = Record<SlotId, SlotConfig>;

export type SlotMeta = {
  label: string;
  hint: string;
  /** Proporciones (ancho/alto) con que se previsualiza el encuadre. */
  desktopAspect: number;
  mobileAspect: number;
  /** Texto de muestra en la vista previa, para juzgar la legibilidad. */
  sample: string;
};

export const SLOT_META: Record<SlotId, SlotMeta> = {
  hero: { label: "Portada", hint: "Fondo del título principal.", desktopAspect: 16 / 9, mobileAspect: 9 / 16, sample: "TU ONG" },
  intro: { label: "Bloque «Nuestro club»", hint: "Foto grande junto al texto del club.", desktopAspect: 16 / 11, mobileAspect: 4 / 5, sample: "Nuestro club" },
  steps: { label: "Sección «Cómo funciona»", hint: "Fondo de los 4 pasos.", desktopAspect: 16 / 9, mobileAspect: 9 / 16, sample: "Cómo funciona" },
  authz: { label: "Sección «Qué permite la autorización»", hint: "Fondo de los alcances del REPROCANN.", desktopAspect: 16 / 9, mobileAspect: 9 / 16, sample: "Qué permite" },
  guias: { label: "Página Guías · portada", hint: "Fondo de la portada de Guías y de cada guía.", desktopAspect: 16 / 9, mobileAspect: 9 / 16, sample: "GUÍAS" },
  catalogo: { label: "Página Catálogo · portada", hint: "Fondo de la portada del catálogo.", desktopAspect: 16 / 9, mobileAspect: 9 / 16, sample: "CATÁLOGO" },
  turnos: { label: "Página Turnos · portada", hint: "Fondo de la portada de reserva de turnos.", desktopAspect: 16 / 9, mobileAspect: 9 / 16, sample: "TURNOS" },
  asociarme: { label: "Página Asociarme · portada", hint: "Fondo de la portada del alta al club.", desktopAspect: 16 / 9, mobileAspect: 9 / 16, sample: "SUMATE AL CLUB" },
  contacto: { label: "Contacto · fondo", hint: "Fondo de la sección y la página de contacto.", desktopAspect: 16 / 9, mobileAspect: 9 / 16, sample: "CONTACTO" },
  outro: { label: "Cierre «Sos parte»", hint: "Fondo del llamado final.", desktopAspect: 16 / 9, mobileAspect: 9 / 16, sample: "SOS PARTE." },
  path1: { label: "Camino 1 · Ya tengo REPROCANN", hint: "Panel de la galería de caminos.", desktopAspect: 11 / 10, mobileAspect: 9 / 16, sample: "Ya tengo REPROCANN" },
  path2: { label: "Camino 2 · Quiero tramitarlo", hint: "Panel de la galería de caminos.", desktopAspect: 11 / 10, mobileAspect: 9 / 16, sample: "Quiero tramitarlo" },
  path3: { label: "Camino 3 · Sos parte", hint: "Panel de la galería de caminos.", desktopAspect: 11 / 10, mobileAspect: 9 / 16, sample: "Sos parte" },
  path4: { label: "Camino 4 · Aprender primero", hint: "Panel de la galería de caminos.", desktopAspect: 11 / 10, mobileAspect: 9 / 16, sample: "Aprender primero" },
};

/** Fondo neutro (degradé liso): lo usan las ONG nuevas hasta que suben sus propias fotos. */
export const NEUTRAL_IMAGE = "/landing/neutral.webp";

// Fotos incluidas en el sitio (public/landing). Siempre disponibles en la biblioteca.
export const BUNDLED_IMAGES: { src: string; label: string }[] = [
  { src: NEUTRAL_IMAGE, label: "Fondo neutro (degradé)" },
  { src: "/landing/hero.webp", label: "Sala de cultivo (horizontal)" },
  { src: "/landing/dark.webp", label: "Planta en sala oscura (horizontal)" },
  { src: "/landing/bokeh.webp", label: "Cogollo con bokeh (horizontal)" },
  { src: "/landing/purple.webp", label: "Flor violeta" },
  { src: "/landing/night.webp", label: "Planta alta, noche" },
  { src: "/landing/green.webp", label: "Planta verde fresca" },
  { src: "/landing/macro.webp", label: "Macro con tricomas" },
  { src: "/landing/bud.webp", label: "Cogollo en primer plano" },
  { src: "/landing/room.webp", label: "Sala de cultivo (vertical)" },
  { src: "/landing/coins.webp", label: "Monedas del club" },
];

export const DEFAULT_SLOTS: LandingMedia = {
  hero: { src: "/landing/hero.webp", overlay: 0.62, blur: 3, fx: 50, fy: 50, zoom: 1.05 },
  intro: { src: "/landing/dark.webp", overlay: 0.5, blur: 0, fx: 60, fy: 50, zoom: 1 },
  steps: { src: "/landing/dark.webp", overlay: 0.78, blur: 2, fx: 50, fy: 40, zoom: 1 },
  authz: { src: "/landing/macro.webp", overlay: 0.78, blur: 3, fx: 50, fy: 50, zoom: 1.05 },
  guias: { src: "/landing/macro.webp", overlay: 0.72, blur: 3, fx: 50, fy: 45, zoom: 1.05 },
  catalogo: { src: "/landing/purple.webp", overlay: 0.72, blur: 3, fx: 50, fy: 35, zoom: 1.05 },
  turnos: { src: "/landing/night.webp", overlay: 0.72, blur: 3, fx: 50, fy: 35, zoom: 1.05 },
  asociarme: { src: "/landing/hero.webp", overlay: 0.7, blur: 3, fx: 30, fy: 50, zoom: 1.05 },
  contacto: { src: "/landing/bokeh.webp", overlay: 0.74, blur: 4, fx: 50, fy: 50, zoom: 1.05 },
  outro: { src: "/landing/bokeh.webp", overlay: 0.72, blur: 4, fx: 50, fy: 50, zoom: 1.05 },
  path1: { src: "/landing/night.webp", overlay: 0.35, blur: 1, fx: 50, fy: 30, zoom: 1 },
  path2: { src: "/landing/green.webp", overlay: 0.35, blur: 1, fx: 50, fy: 25, zoom: 1 },
  path3: { src: "/landing/purple.webp", overlay: 0.35, blur: 1, fx: 50, fy: 30, zoom: 1 },
  path4: { src: "/landing/macro.webp", overlay: 0.35, blur: 1, fx: 50, fy: 45, zoom: 1 },
};

export const LIMITS = {
  overlay: { min: 0, max: 0.9 },
  blur: { min: 0, max: 12 },
  zoom: { min: 1, max: 3 },
} as const;

export const BUCKET = "landing-media";

/**
 * La URL es una foto incluida (/landing/…) o una subida a nuestro bucket público, dentro de la carpeta
 * de la ONG (`landing-media/<tenantId>/…`, migración 0031).
 */
export function isAllowedSrc(src: string, supabaseUrl: string | null | undefined, tenantId: string): boolean {
  if (/^\/landing\/[\w.-]+\.(webp|jpe?g|png)$/i.test(src)) return true;
  if (!supabaseUrl) return false;
  try {
    const base = new URL(supabaseUrl);
    const u = new URL(src);
    return (
      u.protocol === "https:" &&
      u.hostname === base.hostname &&
      u.pathname.startsWith(`/storage/v1/object/public/${BUCKET}/${tenantId}/`)
    );
  } catch {
    return false;
  }
}

export const slotSchema = z.object({
  src: z.string().min(1).max(600),
  overlay: z.number().min(LIMITS.overlay.min).max(LIMITS.overlay.max),
  blur: z.number().min(LIMITS.blur.min).max(LIMITS.blur.max),
  fx: z.number().min(0).max(100),
  fy: z.number().min(0).max(100),
  zoom: z.number().min(LIMITS.zoom.min).max(LIMITS.zoom.max),
});

export function isSlotId(v: unknown): v is SlotId {
  return typeof v === "string" && (SLOT_IDS as readonly string[]).includes(v);
}

/**
 * Lee lo guardado en business_settings. Tolerante: un slot ausente o inválido usa su
 * valor por defecto, así un dato corrupto nunca rompe la portada. Solo se confía en el
 * formato (la URL se valida al guardar, con el host de Supabase del servidor).
 */
export function parseLandingMedia(raw: unknown): LandingMedia {
  const out = { ...DEFAULT_SLOTS };
  if (!raw || typeof raw !== "object") return out;
  for (const id of SLOT_IDS) {
    const parsed = slotSchema.safeParse((raw as Record<string, unknown>)[id]);
    if (parsed.success) out[id] = parsed.data;
  }
  return out;
}

/** Guarda un slot dentro del objeto crudo, sin tocar los demás. */
export function withSlot(raw: unknown, id: SlotId, cfg: SlotConfig): Record<string, unknown> {
  const base = raw && typeof raw === "object" ? { ...(raw as Record<string, unknown>) } : {};
  base[id] = cfg;
  return base;
}

/** Quita un slot (vuelve a su valor original). */
export function withoutSlot(raw: unknown, id: SlotId): Record<string, unknown> {
  const base = raw && typeof raw === "object" ? { ...(raw as Record<string, unknown>) } : {};
  delete base[id];
  return base;
}

/**
 * Cuánto cambia el punto focal (en %) al arrastrar la foto `deltaPx` píxeles en el eje dado.
 * `frame` es el recuadro visible y `img` el tamaño natural de la foto. Arrastrar hacia la
 * derecha muestra la parte izquierda (el foco baja). Devuelve 0 en el eje donde la foto no
 * sobra: no hay nada que mover.
 */
export function focalDelta(
  deltaPx: number,
  frame: { w: number; h: number },
  img: { w: number; h: number },
  zoom: number,
  axis: "x" | "y",
): number {
  const r = img.w / img.h;
  const cover = r > frame.w / frame.h ? { w: frame.h * r, h: frame.h } : { w: frame.w, h: frame.w / r };
  const overflow = axis === "x" ? cover.w * zoom - frame.w : cover.h * zoom - frame.h;
  if (overflow < 0.5) return 0;
  return (-deltaPx / overflow) * 100;
}

export const clampFocal = (v: number) => Math.min(100, Math.max(0, v));
