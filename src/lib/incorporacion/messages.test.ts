import { describe, expect, it } from "vitest";
import { moveErrorMessage } from "./messages";

describe("moveErrorMessage", () => {
  it("explica cada motivo de rechazo en castellano", () => {
    expect(moveErrorMessage("salto_invalido")).toBe("Ese movimiento no está permitido.");
    expect(moveErrorMessage("paso_cerrado")).toBe("Esa incorporación ya está cerrada.");
    expect(moveErrorMessage("cambio_concurrente")).toBe("Alguien más movió esta tarjeta. Actualizamos el tablero.");
  });

  it("un código desconocido o ausente da el mensaje genérico", () => {
    expect(moveErrorMessage("lo_que_sea")).toBe("No pudimos mover la tarjeta. Probá de nuevo.");
    expect(moveErrorMessage(undefined)).toBe("No pudimos mover la tarjeta. Probá de nuevo.");
  });

  it("deja pasar un mensaje ya escrito en castellano (como el del RPC de Finanzas)", () => {
    expect(moveErrorMessage("No tenés permiso para esta acción.")).toBe("No tenés permiso para esta acción.");
  });
});
