import { describe, expect, it } from "vitest";
import { asTransferLog, delegatedAfter, isOpenCase } from "./transfer";

describe("delegatedAfter", () => {
  it("delega a todos los que hoy lo ven y a los que ya lo habían delegado, menos el destino", () => {
    expect(delegatedAfter(["a"], ["b", "c"], "d").sort()).toEqual(["a", "b", "c"]);
  });
  it("volver a trasladar al destino lo saca de los delegados", () => {
    expect(delegatedAfter(["a", "d"], ["a"], "d")).toEqual(["a"]);
  });
  it("sin nadie que lo viera: queda vacío", () => expect(delegatedAfter([], [], "d")).toEqual([]));
});

describe("asTransferLog / isOpenCase", () => {
  it("descarta basura del historial", () => {
    expect(asTransferLog(null)).toEqual([]);
    expect(asTransferLog([{ at: "2026-12-13T10:00:00Z", to: "x" }, { nope: 1 }, null])).toHaveLength(1);
  });
  it("rechazado y vencido no son trámites abiertos", () => {
    expect(isOpenCase("consentimiento")).toBe(true);
    expect(isOpenCase("aprobado")).toBe(true);
    expect(isOpenCase("rechazado")).toBe(false);
    expect(isOpenCase("vencido")).toBe(false);
  });
});
