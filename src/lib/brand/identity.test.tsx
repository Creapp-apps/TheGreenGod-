import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { renderToStaticMarkup } from "react-dom/server";
import { FallbackMark, BrandGlyph } from "@/components/brand/fallback-mark";
import { brandIdentity } from "./identity";
import type { Branding } from "./branding";
import { BASE_PALETTE } from "./defaults";

const base: Branding = { tenantId: "t1", displayName: "Club‮ Sol", tagline: null, palette: BASE_PALETTE, logoMarkUrl: null, logoWordmarkUrl: "https://evil.example/x.png", faviconUrl: null, ogImageUrl: null };

describe("brandIdentity", () => {
  it("sanea el nombre y descarta logos que no son del bucket de la ONG", () => {
    const id = brandIdentity(base);
    expect(id.name).toBe("Club Sol");
    expect(id.markUrl).toBeNull();
    expect(id.wordmarkUrl).toBeNull();
  });
});

describe("FallbackMark", () => {
  it("muestra la inicial y escapa el nombre", () => {
    expect(renderToStaticMarkup(<FallbackMark name="sol" />)).toContain(">S<");
    expect(renderToStaticMarkup(<FallbackMark name="<b>x" />)).not.toContain("<b>");
  });
  it("BrandGlyph sin url usa el isotipo", () => {
    expect(renderToStaticMarkup(<BrandGlyph name="Sol" url={null} />)).toContain("bg-pub-green-600");
  });
});
