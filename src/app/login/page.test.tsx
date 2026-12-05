import { describe, expect, test, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("server-only", () => ({}));
const st = vi.hoisted(() => ({ branding: null as unknown }));
vi.mock("@/lib/brand/branding", () => ({ getBranding: async () => st.branding }));
vi.mock("@/components/brand/brand-style", () => ({ BrandStyle: () => null }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ prefetch: () => {}, replace: () => {} }) }));
vi.mock("./actions", () => ({ signIn: async () => undefined }));

const page = await import("./page");

const brand = (name: string, logo: string | null) => ({ tenantId: "t", displayName: name, logoWordmarkUrl: logo, faviconUrl: null, ogImageUrl: null, tagline: null });

describe("/login", () => {
  test("es dinámica", () => {
    expect(page.dynamic).toBe("force-dynamic");
  });

  test("muestra el logo de la ONG con alt = nombre", async () => {
    st.branding = brand("ONG A", "https://sb.example/a.png");
    const html = renderToStaticMarkup(await page.default());
    expect(html).toContain('alt="ONG A"');
    expect(html).toContain("https://sb.example/a.png");
    expect(html).not.toMatch(/Green God|logo-thegreengod/);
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
