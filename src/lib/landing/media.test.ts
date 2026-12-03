import { describe, expect, it } from "vitest";
import {
  clampFocal,
  DEFAULT_SLOTS,
  focalDelta,
  isAllowedSrc,
  isSlotId,
  parseLandingMedia,
  withoutSlot,
  withSlot,
} from "./media";

const SUPA = "https://abc.supabase.co";

describe("parseLandingMedia", () => {
  it("sin datos devuelve los valores por defecto", () => {
    expect(parseLandingMedia(null)).toEqual(DEFAULT_SLOTS);
    expect(parseLandingMedia(undefined)).toEqual(DEFAULT_SLOTS);
    expect(parseLandingMedia("basura")).toEqual(DEFAULT_SLOTS);
  });

  it("respeta un slot válido y deja el resto por defecto", () => {
    const hero = { src: "/landing/bud.webp", overlay: 0.4, blur: 2, fx: 30, fy: 70, zoom: 1.5 };
    const out = parseLandingMedia({ hero });
    expect(out.hero).toEqual(hero);
    expect(out.outro).toEqual(DEFAULT_SLOTS.outro);
  });

  it("un slot inválido o fuera de rango cae al valor por defecto", () => {
    const out = parseLandingMedia({
      hero: { src: "/landing/bud.webp", overlay: 5, blur: 2, fx: 30, fy: 70, zoom: 1.5 },
      intro: { src: "/landing/bud.webp" },
    });
    expect(out.hero).toEqual(DEFAULT_SLOTS.hero);
    expect(out.intro).toEqual(DEFAULT_SLOTS.intro);
  });
});

describe("withSlot / withoutSlot", () => {
  it("guarda un slot sin tocar los demás", () => {
    const cfg = { ...DEFAULT_SLOTS.hero, zoom: 2 };
    const out = withSlot({ outro: DEFAULT_SLOTS.outro }, "hero", cfg);
    expect(out).toEqual({ outro: DEFAULT_SLOTS.outro, hero: cfg });
  });
  it("tolera un valor crudo inválido", () => {
    expect(withSlot(null, "hero", DEFAULT_SLOTS.hero)).toEqual({ hero: DEFAULT_SLOTS.hero });
  });
  it("quita un slot (restaurar original)", () => {
    expect(withoutSlot({ hero: DEFAULT_SLOTS.hero, outro: DEFAULT_SLOTS.outro }, "hero")).toEqual({
      outro: DEFAULT_SLOTS.outro,
    });
  });
});

describe("isAllowedSrc", () => {
  const TGG = "00000000-0000-4000-8000-000000000001";
  const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const own = `${SUPA}/storage/v1/object/public/landing-media/${TGG}/a.webp`;
  it("acepta fotos incluidas y las de la carpeta de la ONG en el bucket propio", () => {
    expect(isAllowedSrc("/landing/hero.webp", SUPA, TGG)).toBe(true);
    expect(isAllowedSrc(own, SUPA, TGG)).toBe(true);
  });
  it("rechaza fotos del bucket sin prefijo de ONG o de otra ONG", () => {
    expect(isAllowedSrc(`${SUPA}/storage/v1/object/public/landing-media/a.webp`, SUPA, TGG)).toBe(false);
    expect(isAllowedSrc(`${SUPA}/storage/v1/object/public/landing-media/${B}/a.webp`, SUPA, TGG)).toBe(false);
    expect(isAllowedSrc(`${SUPA}/storage/v1/object/public/landing-media/${TGG}/../${B}/a.webp`, SUPA, TGG)).toBe(false);
  });
  it("rechaza hosts ajenos, otros buckets, http y rutas fuera de /landing", () => {
    expect(isAllowedSrc(`https://evil.com/storage/v1/object/public/landing-media/${TGG}/a.webp`, SUPA, TGG)).toBe(false);
    expect(isAllowedSrc(`${SUPA}/storage/v1/object/public/strain-images/${TGG}/a.webp`, SUPA, TGG)).toBe(false);
    expect(isAllowedSrc(`http://abc.supabase.co/storage/v1/object/public/landing-media/${TGG}/a.webp`, SUPA, TGG)).toBe(false);
    expect(isAllowedSrc("/admin/secreto.webp", SUPA, TGG)).toBe(false);
    expect(isAllowedSrc("/landing/../x.webp", SUPA, TGG)).toBe(false);
    expect(isAllowedSrc("javascript:alert(1)", SUPA, TGG)).toBe(false);
  });
  it("sin URL de Supabase solo acepta las incluidas", () => {
    expect(isAllowedSrc(own, null, TGG)).toBe(false);
  });
});

describe("isSlotId", () => {
  it("valida ids", () => {
    expect(isSlotId("hero")).toBe(true);
    expect(isSlotId("nope")).toBe(false);
    expect(isSlotId(3)).toBe(false);
  });
});

describe("focalDelta", () => {
  const frame = { w: 480, h: 270 }; // 16:9
  const portrait = { w: 1066, h: 1600 };
  it("foto vertical en recuadro horizontal: solo se mueve en Y", () => {
    expect(focalDelta(10, frame, portrait, 1, "x")).toBe(0);
    // cover: 480 x 720; sobran 450 px → arrastrar 45 px abajo baja el foco 10 puntos
    expect(focalDelta(45, frame, portrait, 1, "y")).toBeCloseTo(-10, 1);
  });
  it("con zoom aparece margen horizontal", () => {
    expect(Math.abs(focalDelta(10, frame, portrait, 2, "x"))).toBeGreaterThan(0);
  });
  it("arrastrar a la izquierda sube el foco", () => {
    expect(focalDelta(-20, frame, portrait, 2, "x")).toBeGreaterThan(0);
  });
});

describe("clampFocal", () => {
  it("acota a 0–100", () => {
    expect(clampFocal(-5)).toBe(0);
    expect(clampFocal(140)).toBe(100);
    expect(clampFocal(42)).toBe(42);
  });
});
