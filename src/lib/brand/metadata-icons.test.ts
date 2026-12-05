import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/font/google", () => ({ Bricolage_Grotesque: () => ({ variable: "" }), Public_Sans: () => ({ variable: "" }) }));

import { BRAND_ASSET_BUCKET } from "./assets";
import type { Branding } from "./branding";
import { authPageMetadata, brandMetadata } from "./metadata";
import { metadata as rootMetadata } from "@/app/layout";

const TID = "00000000-0000-4000-8000-0000000000aa";
const fav = `https://sb.example/storage/v1/object/public/${BRAND_ASSET_BUCKET}/${TID}/brand/favicon-6f1c2b9e-1a2b-4c3d-8e4f-0123456789ab.png`;
const brand = (faviconUrl: string | null) => ({ tenantId: TID, displayName: "ONG A", faviconUrl, ogImageUrl: null, tagline: null }) as unknown as Branding;

describe("favicon: ONG con logo el suyo, ONG sin logo el neutro de MiONG", () => {
  it("el layout raíz declara el icono neutro de MiONG (lo heredan plataforma, errores y ONG sin favicon)", () => {
    expect(rootMetadata.icons).toEqual({ icon: "/miong/favicon.png" });
  });
  it("una ONG con favicon lo declara en su metadata (pisa el del layout)", () => {
    expect(brandMetadata(brand(fav)).icons).toEqual({ icon: fav });
    expect(authPageMetadata(brand(fav), "Ingresar").icons).toEqual({ icon: fav });
  });
  it("una ONG sin favicon no declara icono propio (hereda el neutro, nunca el de otra ONG)", () => {
    expect(brandMetadata(brand(null)).icons).toBeUndefined();
    expect(authPageMetadata(brand(null), "Ingresar").icons).toBeUndefined();
  });
});
