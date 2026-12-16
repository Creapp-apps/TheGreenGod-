import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@/lib/publico/motion", () => ({ prefersReducedMotion: () => true }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {} }) }));

import { AsociacionCelebration } from "./asociacion-celebration";

// El cierre vive en un portal: en SSR no renderiza nada hasta montar (no rompe la hidratación).
describe("AsociacionCelebration", () => {
  it("no renderiza en el servidor (usa portal)", () => {
    expect(renderToStaticMarkup(<AsociacionCelebration />)).toBe("");
  });
});
