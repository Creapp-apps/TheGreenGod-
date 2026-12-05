import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("server-only", () => ({}));
// Si la página tocara la marca de una ONG, este mock la delataría.
vi.mock("@/lib/brand/branding", () => ({ getBranding: async () => ({ tenantId: "t", displayName: "ONG Secreta" }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ prefetch: () => {}, replace: () => {} }) }));
vi.mock("./actions", () => ({ platformSignIn: async () => undefined }));

import PlatformLayout, { metadata as layoutMetadata } from "../layout";
import PlatformLoginPage, { metadata } from "./page";

describe("/plataforma/login", () => {
  it("usa el logo de MiONG con alt MiONG y ninguna marca de ONG", () => {
    const html = renderToStaticMarkup(<PlatformLoginPage />);
    expect(html).toContain('alt="MiONG"');
    expect(html).toContain('src="/miong/logo-texto.png"');
    expect(html).not.toContain("ONG Secreta");
  });

  it("no se indexa (página y layout)", () => {
    expect(metadata.robots).toMatchObject({ index: false });
    expect(layoutMetadata.robots).toMatchObject({ index: false });
    expect(layoutMetadata.title).toMatchObject({ default: "MiONG" });
  });

  it("el layout inyecta los colores fijos de MiONG", () => {
    const html = renderToStaticMarkup(<PlatformLayout>x</PlatformLayout>);
    expect(html).toContain("--color-pub-green-600:#0a8562");
  });
});
