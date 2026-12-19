import { describe, expect, it } from "vitest";
import { lastOrderByMember, formatDispensa } from "./last-order";

const r = (member_id: string | null, submitted_at: string | null, status: string) => ({ member_id, submitted_at, status });

describe("lastOrderByMember", () => {
  it("toma el pedido más reciente de cada socio", () => {
    const m = lastOrderByMember([r("a", "2026-12-01T10:00:00Z", "entregado"), r("a", "2026-12-18T10:00:00Z", "pago_por_verificar"), r("b", "2026-12-05T10:00:00Z", "preparado")]);
    expect(m.get("a")).toBe("2026-12-18T10:00:00Z");
    expect(m.get("b")).toBe("2026-12-05T10:00:00Z");
  });
  it("ignora borradores, rechazados, sin fecha y sin socio", () => {
    const m = lastOrderByMember([r("a", "2026-12-18T10:00:00Z", "borrador"), r("a", "2026-12-17T10:00:00Z", "rechazado"), r("a", null, "entregado"), r(null, "2026-12-01T10:00:00Z", "entregado")]);
    expect(m.size).toBe(0);
  });
});

describe("formatDispensa", () => {
  it("muestra día/mes/año en hora argentina", () => {
    expect(formatDispensa("2026-12-19T01:30:00Z")).toBe("18/12/2026");
    expect(formatDispensa("2026-12-19T15:00:00Z")).toBe("19/12/2026");
  });
});
