import { z } from "zod";

export const STRAIN_TYPES = ["indica", "sativa", "hibrida"] as const;
export type StrainType = (typeof STRAIN_TYPES)[number];

export const TYPE_LABEL: Record<StrainType, string> = {
  indica: "Índica",
  sativa: "Sativa",
  hibrida: "Híbrida",
};

export const MAX_STRAIN_PHOTOS = 3;

/** Slot (1–3) de una URL de foto guardada: `<id>.webp` = 1, `<id>-2.webp` = 2, `<id>-3.webp` = 3. */
export function photoSlot(url: string): number {
  const m = /-([2-9])\.webp$/.exec(url.split("?")[0]);
  return m ? Number(m[1]) : 1;
}

/** Fotos guardadas por slot (índice 0 = slot 1); null donde no hay. */
export function photosBySlot(images: string[]): (string | null)[] {
  const out: (string | null)[] = Array.from({ length: MAX_STRAIN_PHOTOS }, () => null);
  for (const u of images) out[photoSlot(u) - 1] = u;
  return out;
}

/** Ejes del radar de perfil (0–10). El orden define la figura, en sentido horario desde arriba. */
export const PROFILE_AXES = [
  { key: "citrico", label: "Cítrico" },
  { key: "dulce", label: "Dulce" },
  { key: "terroso", label: "Terroso" },
  { key: "potencia", label: "Potencia" },
  { key: "relajante", label: "Relajante" },
  { key: "energizante", label: "Energizante" },
] as const;
export type ProfileKey = (typeof PROFILE_AXES)[number]["key"];
export type StrainProfile = Record<ProfileKey, number>;
export const EMPTY_PROFILE: StrainProfile = { citrico: 5, dulce: 5, terroso: 5, potencia: 5, relajante: 5, energizante: 5 };

export type Strain = {
  id: string;
  slug: string;
  name: string;
  type: StrainType;
  description: string | null;
  lineage: string | null;
  thc_pct: number | null;
  /** Tope del rango (THC «18%–25%»); null = valor exacto (thc_pct). */
  thc_pct_max: number | null;
  cbd_pct: number | null;
  cbd_pct_max: number | null;
  terpenes: string[];
  effects: string[];
  uses: string[];
  flavors: string[];
  image_url: string | null;
  /** Hasta MAX_STRAIN_PHOTOS URLs, en orden de slot (la primera es la portada). */
  images: string[];
  profile: StrainProfile | null;
  published: boolean;
  /** «No disponible temporalmente»: sigue publicada, con la marca (la decide el admin). */
  unavailable: boolean;
  sort_order: number;
  /** Precio por gramo para los pedidos del portal del paciente (sin precio: no se puede pedir). */
  price_per_gram?: number | null;
  /** Plan mínimo (rank 1..4) para pedirla en la dispensa; vacío = todos los planes. */
  desde_plan?: number | null;
};

/** Slug URL-safe a partir del nombre ("Blue Dream #2" -> "blue-dream-2"). */
export function slugify(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

/** "a, b ;c" -> ["a","b","c"] (sin vacíos ni duplicados, máx. 12). */
export function parseTags(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[,;\n]/)) {
    const t = part.trim().slice(0, 40);
    const k = t.toLowerCase();
    if (t && !seen.has(k)) {
      seen.add(k);
      out.push(t);
    }
  }
  return out.slice(0, 12);
}

const emptyToNull = (v: unknown) => (v === "" || v === undefined || v === null ? null : v);
const optText = (max: number) =>
  z.preprocess((v) => (typeof v === "string" ? v.trim() || null : emptyToNull(v)), z.string().max(max).nullable());
const pct = z.preprocess(
  (v) => (typeof v === "string" ? (v.trim() === "" ? null : Number(v.replace(",", "."))) : emptyToNull(v)),
  z.number("Ingresá un número.").min(0, "Mínimo 0.").max(100, "Máximo 100.").nullable(),
);
const price = z.preprocess(
  (v) => (typeof v === "string" ? (v.trim() === "" ? null : Number(v.replace(/\./g, "").replace(",", "."))) : emptyToNull(v)),
  z.number("Ingresá un número.").min(0, "Mínimo 0.").max(100_000_000, "Valor demasiado alto.").nullable(),
);
const tags = z.array(z.string().trim().min(1).max(40)).max(12).default([]);

const axis = z.coerce.number().int().min(0).max(10);
const profileSchema = z
  .object({ citrico: axis, dulce: axis, terroso: axis, potencia: axis, relajante: axis, energizante: axis })
  .nullable()
  .default(null);

/** «18%–25%» (rango) o «18%» (valor exacto). Los decimales usan coma. */
export function formatPct(min: number | null, max: number | null): string | null {
  if (min == null) return null;
  const f = (n: number) => String(n).replace(".", ",");
  return max != null && max !== min ? `${f(min)}%–${f(max)}%` : `${f(min)}%`;
}

export const strainSchema = z.object({
  name: z.string().trim().min(2, "Ingresá el nombre.").max(80),
  type: z.enum(STRAIN_TYPES, "Elegí el tipo."),
  description: optText(2000),
  lineage: optText(200),
  thc_pct: pct,
  thc_pct_max: pct,
  cbd_pct: pct,
  cbd_pct_max: pct,
  effects: tags,
  uses: tags,
  flavors: tags,
  profile: profileSchema,
  published: z.boolean().default(false),
  unavailable: z.boolean().default(false),
  price_per_gram: price.default(null),
  desde_plan: z.preprocess((v) => (v === "" || v == null ? null : Number(v)), z.number().int().min(1).max(4).nullable()).default(null),
  sort_order: z.coerce.number().int().min(0).max(9999).default(0),
}).superRefine((v, ctx) => {
  for (const k of ["thc", "cbd"] as const) {
    const min = v[`${k}_pct`];
    const max = v[`${k}_pct_max`];
    if (max == null) continue;
    if (min == null) ctx.addIssue({ code: "custom", path: [`${k}_pct`], message: "Ingresá el valor mínimo del rango." });
    else if (max < min) ctx.addIssue({ code: "custom", path: [`${k}_pct_max`], message: "El máximo no puede ser menor que el mínimo." });
  }
});
export type StrainInput = z.input<typeof strainSchema>;
export type StrainOutput = z.output<typeof strainSchema>;

/** Filtra y ordena el catálogo para la vista pública. */
export function filterStrains(
  list: Strain[],
  f: { q?: string; type?: StrainType | ""; effects?: string[] },
): Strain[] {
  const q = f.q?.trim().toLowerCase();
  return list.filter((s) => {
    if (f.type && s.type !== f.type) return false;
    if (f.effects?.length && !f.effects.every((e) => s.effects.some((x) => x.toLowerCase() === e.toLowerCase()))) return false;
    if (q) {
      const hay = [s.name, s.lineage, ...s.effects, ...s.uses, ...s.flavors].join(" ").toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

/** Efectos distintos del catálogo, ordenados por frecuencia (para los filtros). */
export function collectEffects(list: Strain[]): string[] {
  const count = new Map<string, { label: string; n: number }>();
  for (const s of list)
    for (const e of s.effects) {
      const k = e.toLowerCase();
      const cur = count.get(k);
      if (cur) cur.n++;
      else count.set(k, { label: e, n: 1 });
    }
  return [...count.values()].sort((a, b) => b.n - a.n || a.label.localeCompare(b.label)).map((v) => v.label);
}
