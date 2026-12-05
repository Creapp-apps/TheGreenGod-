import { existsSync, readdirSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { isWithinBusinessHours } from "@/lib/bot/hours";
import { parseLandingMedia, DEFAULT_SLOTS, NEUTRAL_IMAGE, SLOT_IDS, isAllowedSrc } from "@/lib/landing/media";
import { orgSchema, parseOrg } from "@/lib/org/settings";
import { fillSiteCopy, parseOverrides, SITE_COPY_KEY, mergeCopy } from "@/lib/site-copy/copy";
import { FIELD_BY_KEY } from "@/lib/site-copy/schema";
import { LANDING_MEDIA_KEY } from "@/lib/landing/media";
import { ORG_SETTINGS_KEY } from "@/lib/org/settings";
import { NEUTRAL_BUSINESS_SETTINGS, NEUTRAL_KEYS } from "./neutral-defaults";

const NAME = "Club Demo";
const v = NEUTRAL_BUSINESS_SETTINGS(NAME);
const all = (x: unknown) => JSON.stringify(x);

describe("claves y formas", () => {
  test("trae exactamente organization, site_copy, landing_media y business_hours con las claves de cada módulo", () => {
    expect(Object.keys(v).sort()).toEqual([...NEUTRAL_KEYS].sort());
    expect([ORG_SETTINGS_KEY, SITE_COPY_KEY, LANDING_MEDIA_KEY, "business_hours"].sort()).toEqual([...NEUTRAL_KEYS].sort());
  });
  test("organization: pasa parseOrg sin perder nada, nombre visible = nombre, contacto vacío", () => {
    expect(parseOrg(v.organization)).toEqual(v.organization);
    expect(parseOrg(v.organization)).toMatchObject({ display_name: NAME, contact_email: null, contact_phone: null, legal_address: null });
  });
  test("organization con razón social y CUIT válidos cumple orgSchema", () => {
    const o = NEUTRAL_BUSINESS_SETTINGS(NAME, { legalName: "Asociación Demo", cuit: "20-12345678-6" }).organization;
    expect(orgSchema.safeParse(o).success).toBe(true);
  });
  test("site_copy: todos los campos existen y sobreviven a parseOverrides; usa {{ong.name}} y no el nombre escrito", () => {
    const o = v.site_copy as { fields: Record<string, string> };
    for (const k of Object.keys(o.fields)) expect(FIELD_BY_KEY[k], k).toBeDefined();
    expect(parseOverrides(o).fields).toEqual(o.fields);
    expect(all(o)).toContain("{{ong.name}}");
    expect(all(o)).not.toContain(NAME);
    const filled = fillSiteCopy(mergeCopy(parseOverrides(o)), { name: NAME, legalName: null, email: null, phone: null, address: null });
    expect(filled.v["hero.headline"]).toBe(`Bienvenidos a ${NAME}.`);
  });
  test("landing_media: todos los slots fijados al degradé neutro; ninguno resuelve a una foto de DEFAULT_SLOTS", () => {
    const parsed = parseLandingMedia(v.landing_media);
    expect(Object.keys(v.landing_media as object).sort()).toEqual([...SLOT_IDS].sort());
    const tggSrcs = new Set(Object.values(DEFAULT_SLOTS).map((s) => s.src));
    for (const [id, slot] of Object.entries(parsed)) {
      expect(slot.src, id).toBe(NEUTRAL_IMAGE);
      expect(tggSrcs.has(slot.src), id).toBe(false);
    }
    expect(existsSync(`public${NEUTRAL_IMAGE}`)).toBe(true);
    expect(isAllowedSrc(NEUTRAL_IMAGE, null, "x")).toBe(true);
  });
  test("business_hours: siempre abierto, a cualquier hora y día", () => {
    const h = v.business_hours as Parameters<typeof isWithinBusinessHours>[1];
    for (let d = 0; d < 7; d++) {
      for (const hh of ["00:00", "03:30", "12:00", "23:58"]) {
        const [H, M] = hh.split(":").map(Number);
        // 2026-12-06 es domingo (UTC-3: se fija la hora local sumando 3 h)
        const date = new Date(Date.UTC(2026, 11, 6 + d, H + 3, M));
        expect(isWithinBusinessHours(date, h), `${d} ${hh}`).toBe(true);
      }
    }
  });
});

describe("ningún valor neutro contiene datos de TGG", () => {
  const bundled = readdirSync("public/landing");
  const hay = all(NEUTRAL_BUSINESS_SETTINGS("Otra ONG", { legalName: "Otra Asociación", cuit: "20-12345678-6" }));
  test("ni nombre (en cualquier grafía), ni slug, ni correo, ni teléfono", () => {
    expect(hay).not.toMatch(/green[\s_-]?god/i);
    expect(hay).not.toMatch(/the-?green/i);
    expect(hay).not.toMatch(/[^\s"@]+@[^\s"@]+\.[a-z]{2,}/i); // ningún correo
    // ningún teléfono en lo que pone la plataforma (el CUIT es dato de entrada de la ONG, no un neutro: se lo deja afuera)
    expect(all(NEUTRAL_BUSINESS_SETTINGS("Otra ONG"))).not.toMatch(/\+?\d[\d\s().-]{7,}\d/);
  });
  test("ninguna ruta a public/landing ni nombre de sus fotos", () => {
    expect(bundled.length).toBeGreaterThan(0);
    expect(hay).not.toContain("public/landing");
    // la única ruta a /landing/ es el degradé neutro
    expect([...hay.matchAll(/\/landing\/[\w.-]+/g)].map((m) => m[0]).every((p) => p === NEUTRAL_IMAGE)).toBe(true);
    for (const f of bundled.filter((f) => f !== "neutral.webp")) expect(hay, f).not.toContain(f);
    for (const slot of Object.values(DEFAULT_SLOTS)) expect(hay).not.toContain(slot.src);
  });
});
