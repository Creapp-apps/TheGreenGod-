import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MembershipCard } from "./membership-card";

describe("MembershipCard", () => {
  it("describe la tarjeta con plan, nombre, número y desde, en español", () => {
    const html = renderToString(<MembershipCard name="Juan Maza" number="0042" tier="Plata" since="dic 2026" tone="plata" />);
    expect(html).toContain("Plata");
    expect(html).toContain("Juan Maza");
    expect(html).toContain("0042");
    expect(html).toContain("Miembro");
    expect(html).toContain("Desde");
    expect(html).not.toContain(">Member<");
    expect(html).not.toContain(">Since<");
  });
  it("cada plan lleva su material", () => {
    const oro = renderToString(<MembershipCard name="A" tone="oro" />);
    const grafito = renderToString(<MembershipCard name="A" tone="grafito" />);
    expect(oro).toContain("#c9a24b");
    expect(grafito).toContain("#232427");
  });
});
