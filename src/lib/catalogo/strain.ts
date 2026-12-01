import { z } from "zod";

export const STRAIN_TYPES = ["indica", "sativa", "hibrida"] as const;
export type StrainType = (typeof STRAIN_TYPES)[number];

export const TYPE_LABEL: Record<StrainType, string> = {
  indica: "Índica",
  sativa: "Sativa",
  hibrida: "Híbrida",
};

/** Sugerencias para cargar rápido; el campo acepta cualquier valor. */
export const EFFECT_SUGGESTIONS = ["Relajante", "Energizante", "Creativo", "Eufórico", "Sedante", "Enfocado", "Alegre", "Calmante"];
export const USE_SUGGESTIONS = ["Dolor crónico", "Insomnio", "Ansiedad", "Estrés", "Falta de apetito", "Náuseas", "Espasticidad", "Inflamación"];
export const TERPENE_SUGGESTIONS = ["Mirceno", "Limoneno", "Cariofileno", "Pineno", "Linalool", "Humuleno", "Terpinoleno"];

export type Strain = {
  id: string;
  slug: string;
  name: string;
  type: StrainType;
  description: string | null;
  lineage: string | null;
  thc_pct: number | null;
  cbd_pct: number | null;
  terpenes: string[];
  effects: string[];
  uses: string[];
  flavors: string[];
  image_url: string | null;
  published: boolean;
  sort_order: number;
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
const tags = z.array(z.string().trim().min(1).max(40)).max(12).default([]);

export const strainSchema = z.object({
  name: z.string().trim().min(2, "Ingresá el nombre.").max(80),
  type: z.enum(STRAIN_TYPES, "Elegí el tipo."),
  description: optText(2000),
  lineage: optText(200),
  thc_pct: pct,
  cbd_pct: pct,
  terpenes: tags,
  effects: tags,
  uses: tags,
  flavors: tags,
  published: z.boolean().default(false),
  sort_order: z.coerce.number().int().min(0).max(9999).default(0),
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
      const hay = [s.name, s.lineage, ...s.terpenes, ...s.effects, ...s.uses, ...s.flavors].join(" ").toLowerCase();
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
