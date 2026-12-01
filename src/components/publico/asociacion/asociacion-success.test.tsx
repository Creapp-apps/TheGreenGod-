import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@/lib/publico/motion", () => ({ prefersReducedMotion: () => true }));

import { AsociacionSuccess } from "./asociacion-success";

describe("AsociacionSuccess cta", () => {
  it("sin cta no renderiza link", () => {
    expect(renderToStaticMarkup(<AsociacionSuccess />)).not.toContain("<a ");
  });
  it("con cta renderiza un <a> con href y rel", () => {
    const html = renderToStaticMarkup(<AsociacionSuccess cta={{ label: "Volver a WhatsApp", href: "https://wa.me/5491128481641" }} />);
    expect(html).toContain('href="https://wa.me/5491128481641"');
    expect(html).toContain('rel="noopener"');
    expect(html).toContain("Volver a WhatsApp");
  });
});
