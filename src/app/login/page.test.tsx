import { describe, expect, test, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("server-only", () => ({}));
const st = vi.hoisted(() => ({ branding: null as unknown }));
vi.mock("@/lib/brand/branding", () => ({ getBranding: async () => st.branding }));
vi.mock("@/components/brand/brand-style", () => ({ BrandStyle: () => null }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ prefetch: () => {}, replace: () => {} }) }));
vi.mock("./actions", () => ({ signIn: async () => undefined }));

const page = await import("./page");
const { BRAND_ASSET_BUCKET } = await import("@/lib/brand/assets");

const TID = "00000000-0000-4000-8000-0000000000aa";
const bucketUrl = `https://sb.example/storage/v1/object/public/${BRAND_ASSET_BUCKET}/${TID}/brand/wordmark-6f1c2b9e-1a2b-4c3d-8e4f-0123456789ab.png`;
const brand = (name: string, logo: string | null) => ({ tenantId: TID, displayName: name, logoWordmarkUrl: logo, faviconUrl: null, ogImageUrl: null, tagline: null });

describe("/login", () => {
  test("es dinámica", () => {
    expect(page.dynamic).toBe("force-dynamic");
  });

  test("muestra el logo de la ONG con alt = nombre", async () => {
    st.branding = brand("ONG A", bucketUrl);
    const html = renderToStaticMarkup(await page.default());
    expect(html).toContain('alt="ONG A"');
    expect(html).toContain(bucketUrl);
    expect(html).not.toMatch(/Green God|logo-thegreengod/);
  });

  test("un logo que no es del bucket de la ONG no se muestra; el nombre sale saneado", async () => {
    st.branding = brand("ONG\u202E A", "https://evil.example/x.png");
    const html = renderToStaticMarkup(await page.default());
    expect(html).not.toContain("evil.example");
    expect(html).not.toContain("\u202E");
    expect(html).toContain("ONG A");
  });

  test("sin logo muestra el nombre de la ONG", async () => {
    st.branding = brand("ONG B", null);
    const html = renderToStaticMarkup(await page.default());
    expect(html).toContain("ONG B");
    expect(html).not.toContain("<img");
  });

  test("el título de la pestaña usa el nombre de la ONG", async () => {
    st.branding = brand("ONG A", null);
    const m = await page.generateMetadata();
    expect(m.title).toEqual({ absolute: "Ingresar | ONG A" });
  });
});
