import { fillOng, fillOngRecord, type OngTextVars } from "@/lib/brand/ong-fill";
import { DEFAULT_COPY, DEFAULT_FAQ, FAQ_LIMITS, FIELD_BY_KEY, type FaqItem } from "./schema";

/** Textos ya resueltos (originales + cambios), listos para usar en el sitio. */
export type SiteCopy = { v: Record<string, string>; faq: FaqItem[] };

/** Lo que se guarda: solo lo que la ONG cambió respecto del original. */
export type CopyOverrides = { fields: Record<string, string>; faq: FaqItem[] | null };

export const SITE_COPY_KEY = "site_copy";

export const DEFAULT_SITE_COPY: SiteCopy = { v: DEFAULT_COPY, faq: DEFAULT_FAQ };

const clean = (s: string) => s.replace(/\r\n?/g, "\n").trim();

/**
 * Lee lo guardado. Tolerante: lo desconocido, no-texto, vacío o pasado de largo se ignora y el
 * sitio vuelve al texto original, así un dato corrupto nunca deja un hueco en la página.
 */
export function parseOverrides(raw: unknown): CopyOverrides {
  const out: CopyOverrides = { fields: {}, faq: null };
  if (!raw || typeof raw !== "object") return out;
  const o = raw as { fields?: unknown; faq?: unknown };

  if (o.fields && typeof o.fields === "object") {
    for (const [key, val] of Object.entries(o.fields as Record<string, unknown>)) {
      const def = FIELD_BY_KEY[key];
      if (!def || typeof val !== "string") continue;
      const v = clean(val);
      if (!v || v.length > def.max || v === def.def) continue;
      out.fields[key] = def.kind === "line" ? v.replace(/\s*\n+\s*/g, " ") : v;
    }
  }

  if (Array.isArray(o.faq)) {
    const items: FaqItem[] = [];
    for (const it of o.faq.slice(0, FAQ_LIMITS.maxItems)) {
      if (!it || typeof it !== "object") continue;
      const { q, a } = it as { q?: unknown; a?: unknown };
      if (typeof q !== "string" || typeof a !== "string") continue;
      const qq = clean(q);
      const aa = clean(a);
      if (!qq || !aa || qq.length > FAQ_LIMITS.q || aa.length > FAQ_LIMITS.a) continue;
      items.push({ q: qq, a: aa });
    }
    if (items.length > 0 && JSON.stringify(items) !== JSON.stringify(DEFAULT_FAQ)) out.faq = items;
  }
  return out;
}

export function mergeCopy(overrides: CopyOverrides): SiteCopy {
  return { v: { ...DEFAULT_COPY, ...overrides.fields }, faq: overrides.faq ?? DEFAULT_FAQ };
}

/** Completa los {{ong.*}} de los textos y la FAQ con los datos de la ONG. Pura; una sola pasada por texto. */
export function fillSiteCopy(copy: SiteCopy, ong: OngTextVars): SiteCopy {
  return {
    v: fillOngRecord(copy.v, ong),
    faq: copy.faq.map((it) => ({ q: fillOng(it.q, ong), a: fillOng(it.a, ong) })),
  };
}

/** Un texto. Una clave desconocida devuelve "" (los tests impiden que el sitio use una). */
export function tx(copy: Record<string, string>, key: string): string {
  return copy[key] ?? DEFAULT_COPY[key] ?? "";
}

export type Piece = { text: string; hl: boolean };

/** Parte un texto en tramos normales y resaltados (*así*). Un asterisco sin cerrar no resalta nada. */
export function parseHighlight(s: string): Piece[] {
  const parts = s.split("*");
  // Cantidad impar de partes = asteriscos pares = todos cerrados. Si no, se ignoran los marcadores.
  if (parts.length % 2 === 0) return [{ text: s.replace(/\*/g, ""), hl: false }];
  return parts.map((text, i) => ({ text, hl: i % 2 === 1 })).filter((p) => p.text !== "");
}

/** Palabras del texto con su marca de resaltado (para revelar palabra por palabra). */
export function highlightWords(s: string): { word: string; hl: boolean }[] {
  return parseHighlight(s).flatMap((p) => p.text.split(/\s+/).filter(Boolean).map((word) => ({ word, hl: p.hl })));
}

/** El texto sin marcadores (para atributos, títulos y lectores de pantalla). */
export const plain = (s: string): string => parseHighlight(s).map((p) => p.text).join("");
