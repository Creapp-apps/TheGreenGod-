import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { highlightWords, mergeCopy, parseHighlight, parseOverrides, plain, tx } from "./copy";
import { ALL_FIELDS, DEFAULT_COPY, DEFAULT_FAQ, FIELD_BY_KEY, GROUPS } from "./schema";

describe("schema", () => {
  it("las claves son únicas", () => expect(new Set(ALL_FIELDS.map((f) => f.key)).size).toBe(ALL_FIELDS.length));
  it("cada original entra en su largo máximo", () => {
    for (const f of ALL_FIELDS) expect(f.def.length, f.key).toBeLessThanOrEqual(f.max);
  });
  it("las líneas no tienen saltos", () => {
    for (const f of ALL_FIELDS.filter((x) => x.kind === "line")) expect(f.def, f.key).not.toContain("\n");
  });
  it("los asteriscos de los originales están balanceados", () => {
    for (const f of ALL_FIELDS) expect((f.def.match(/\*/g) ?? []).length % 2, f.key).toBe(0);
  });
  it("hay grupos por área", () => expect(new Set(GROUPS.map((g) => g.area))).toEqual(new Set(["Inicio", "Sitio", "Páginas"])));
});

describe("parseOverrides", () => {
  it("acepta cambios válidos", () => {
    const o = parseOverrides({ fields: { "hero.headline": "  Nuestra ONG  " } });
    expect(o.fields["hero.headline"]).toBe("Nuestra ONG");
  });
  it("ignora claves desconocidas, no-texto, vacíos y pasados de largo", () => {
    const o = parseOverrides({ fields: { nope: "x", "hero.headline": 5, "hero.badge": "  ", "hero.brand": "x".repeat(99) } });
    expect(o.fields).toEqual({});
  });
  it("ignora lo igual al original", () => expect(parseOverrides({ fields: { "hero.headline": DEFAULT_COPY["hero.headline"] } }).fields).toEqual({}));
  it("una línea no conserva saltos", () => expect(parseOverrides({ fields: { "hero.headline": "a\nb" } }).fields["hero.headline"]).toBe("a b"));
  it("tolera basura", () => {
    expect(parseOverrides(null)).toEqual({ fields: {}, faq: null });
    expect(parseOverrides("x")).toEqual({ fields: {}, faq: null });
  });
  it("faq: descarta ítems incompletos y respeta el original", () => {
    expect(parseOverrides({ faq: [{ q: "¿Hola?", a: "" }] }).faq).toBeNull();
    expect(parseOverrides({ faq: DEFAULT_FAQ }).faq).toBeNull();
    expect(parseOverrides({ faq: [{ q: "¿Hola?", a: "Chau" }] }).faq).toEqual([{ q: "¿Hola?", a: "Chau" }]);
  });
});

describe("mergeCopy / tx", () => {
  it("sin cambios devuelve los originales", () => {
    const c = mergeCopy({ fields: {}, faq: null });
    expect(c.v).toEqual(DEFAULT_COPY);
    expect(c.faq).toBe(DEFAULT_FAQ);
  });
  it("los cambios pisan al original", () => expect(tx(mergeCopy({ fields: { "nav.home": "Home" }, faq: null }).v, "nav.home")).toBe("Home"));
});

describe("resaltado", () => {
  it("parte en tramos", () => expect(parseHighlight("a *b* c")).toEqual([{ text: "a ", hl: false }, { text: "b", hl: true }, { text: " c", hl: false }]));
  it("asterisco sin cerrar no resalta", () => expect(parseHighlight("a *b")).toEqual([{ text: "a b", hl: false }]));
  it("palabras con marca", () => expect(highlightWords("un *gran día* hoy")).toEqual([{ word: "un", hl: false }, { word: "gran", hl: true }, { word: "día", hl: true }, { word: "hoy", hl: false }]));
  it("plain saca los marcadores", () => expect(plain("¿Preferís que *te contactemos?*")).toBe("¿Preferís que te contactemos?"));
});

// Guarda contra typos: toda clave que el código del sitio pide existe en el esquema.
describe("claves dinámicas", () => {
  const rng = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
  it("existen todas las que arman los componentes con plantillas", () => {
    const keys = [
      ...rng(3).flatMap((n) => [`club.trust${n}_kicker`, `club.trust${n}_title`, `club.trust${n}_text`]),
      ...rng(4).flatMap((n) => [`steps.s${n}_title`, `steps.s${n}_text`]),
      ...rng(4).flatMap((n) => [`paths.p${n}_title`, `paths.p${n}_tag1`, `paths.p${n}_tag2`, `paths.p${n}_body`, `paths.p${n}_cta`]),
      ...rng(4).flatMap((n) => [`alcance.a${n}_title`, `alcance.a${n}_text`]),
    ];
    for (const k of keys) expect(FIELD_BY_KEY[k], k).toBeDefined();
  });
});

describe("uso en el sitio", () => {
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((n) => {
      const p = join(dir, n);
      return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(n) && !/\.test\./.test(n) ? [p] : [];
    });
  it("todas las claves usadas con tx()/c() existen", () => {
    const files = [...walk("src/components/publico"), ...walk("src/app/(public)")];
    const used = new Set<string>();
    for (const f of files) {
      for (const m of readFileSync(f, "utf8").matchAll(/\b(?:tx\([\w.]+,|c\(|c\[)\s*"([a-z_0-9.]+)"/g)) used.add(m[1]);
    }
    for (const k of used) expect(FIELD_BY_KEY[k], `clave desconocida: ${k}`).toBeDefined();
  });
});
