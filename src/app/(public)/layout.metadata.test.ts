import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));
const st = vi.hoisted(() => ({ branding: null as unknown }));
vi.mock("@/lib/brand/branding", () => ({ getBranding: async () => st.branding }));
vi.mock("@/components/brand/brand-style", () => ({ BrandStyle: () => null }));
vi.mock("next/font/google", () => ({ Oswald: () => ({ variable: "" }), Bricolage_Grotesque: () => ({ variable: "" }), Public_Sans: () => ({ variable: "" }) }));
vi.mock("@/components/publico/chat-widget", () => ({}));
vi.mock("@/components/publico/landing/smooth-scroll", () => ({}));
vi.mock("@/components/publico/site-footer", () => ({}));
vi.mock("@/components/publico/site-header", () => ({}));
vi.mock("@/components/publico/splash-screen", () => ({}));
vi.mock("@/components/publico/splash-boot", () => ({ SPLASH_BOOT_SCRIPT: "" }));

const { generateMetadata } = await import("./layout");

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const UUID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const url = (t: string, kind: string, ext = "png") => `https://sb.example/storage/v1/object/public/landing-media/${t}/brand/${kind}-${UUID}.${ext}`;
const brand = (t: string, name: string, extra: Record<string, unknown> = {}) => ({
  tenantId: t, displayName: name, tagline: null, faviconUrl: null, ogImageUrl: null, ...extra,
});

describe("generateMetadata del sitio público", () => {
  beforeEach(() => {
    st.branding = null;
  });

  test("dos ONG en pedidos consecutivos: cada una con su nombre, favicon e imagen, sin mezcla", async () => {
    st.branding = brand(A, "ONG A", { faviconUrl: url(A, "favicon"), ogImageUrl: url(A, "og", "jpg") });
    const a = await generateMetadata();
    st.branding = brand(B, "ONG B", { faviconUrl: url(B, "favicon"), ogImageUrl: url(B, "og") });
    const b = await generateMetadata();
    expect(a.title).toEqual({ default: "ONG A", template: "%s | ONG A" });
    expect(a.icons).toEqual({ icon: url(A, "favicon") });
    expect(a.openGraph).toMatchObject({ siteName: "ONG A", images: [{ url: url(A, "og", "jpg") }] });
    expect(b.title).toEqual({ default: "ONG B", template: "%s | ONG B" });
    expect(b.icons).toEqual({ icon: url(B, "favicon") });
    expect(JSON.stringify(b)).not.toContain(A);
    expect(JSON.stringify(a)).not.toContain(B);
  });

  test("sin favicon ni imagen social: sin icons ni images", async () => {
    st.branding = brand(A, "ONG A");
    const m = await generateMetadata();
    expect(m.icons).toBeUndefined();
    expect((m.openGraph as { images?: unknown }).images).toBeUndefined();
    expect(m.twitter).toBeUndefined();
    expect(JSON.stringify(m)).not.toMatch(/Green God/i);
  });

  test("un logo de otra ONG o fuera del bucket de marca se descarta", async () => {
    st.branding = brand(A, "ONG A", { faviconUrl: url(B, "favicon"), ogImageUrl: "https://evil.example/og.png" });
    const m = await generateMetadata();
    expect(m.icons).toBeUndefined();
    expect((m.openGraph as { images?: unknown }).images).toBeUndefined();
  });

  test("nombre y tagline: sin caracteres de control ni bidi, y con largo acotado", async () => {
    const RLO = String.fromCharCode(0x202e), NUL = String.fromCharCode(0), ZW = String.fromCharCode(0x200b), LRI = String.fromCharCode(0x2066);
    st.branding = brand(A, `${RLO}ONG${NUL}\n A${LRI}${ZW}`, { tagline: `Hola\r\n${RLO}mundo ${"x".repeat(400)}` });
    const m = await generateMetadata();
    expect(m.title).toEqual({ default: "ONG A", template: "%s | ONG A" });
    const d = m.description as string;
    expect(d.startsWith("Hola mundo x")).toBe(true);
    expect(d.length).toBeLessThanOrEqual(160);
    for (const ch of d) expect(ch.codePointAt(0)! >= 0x20 && !(ch.codePointAt(0)! >= 0x202a && ch.codePointAt(0)! <= 0x202e)).toBe(true);
  });

  test("nombre que queda vacío: MiONG", async () => {
    st.branding = brand(A, String.fromCharCode(0x202e, 0x200b));
    expect((await generateMetadata()).title).toEqual({ default: "MiONG", template: "%s | MiONG" });
  });
});
