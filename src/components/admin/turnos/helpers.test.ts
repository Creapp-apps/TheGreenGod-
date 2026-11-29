import { describe, expect, it } from "vitest";
import { allowedEvents, dayKey, errorMessage, slotLabel } from "./helpers";

const TZ = "America/Argentina/Buenos_Aires";

describe("turnos helpers", () => {
  it("mapea códigos de error a es-AR", () => {
    expect(errorMessage("slot_ocupado")).toMatch(/reservado/);
    expect(errorMessage("slot_invalido")).toMatch(/no está disponible/);
    expect(errorMessage("zzz")).toMatch(/error/i);
    expect(errorMessage()).toMatch(/error/i);
  });
  it("formatea slot en tz del club", () => {
    expect(slotLabel("2026-12-01T12:00:00Z", "2026-12-01T12:20:00Z", TZ)).toBe("09:00 - 09:20");
  });
  it("dayKey usa día local", () => {
    expect(dayKey("2026-12-01T01:00:00Z", TZ)).toBe("2026-11-30");
  });
  it("eventos permitidos por estado", () => {
    expect(allowedEvents("pendiente_pago")).toEqual(["confirmar", "cancelar"]);
    expect(allowedEvents("confirmado")).toEqual(["atender", "ausente", "cancelar"]);
    expect(allowedEvents("cancelado")).toEqual([]);
  });
});
