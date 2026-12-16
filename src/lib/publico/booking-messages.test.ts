import { describe, expect, it } from "vitest";
import { BOOKING_SUCCESS, bookingErrorMessage } from "./booking-messages";

describe("bookingErrorMessage", () => {
  it("mapea cada código conocido", () => {
    expect(bookingErrorMessage("datos_invalidos")).toMatch(/Revisá/);
    expect(bookingErrorMessage("demasiados_intentos")).toMatch(/unos minutos/);
    expect(bookingErrorMessage("demasiados_intentos", 150)).toMatch(/3 minutos/);
    expect(bookingErrorMessage("limite_turnos")).toMatch(/pendientes/);
    expect(bookingErrorMessage("slot_ocupado")).toMatch(/se acaba de ocupar/);
    expect(bookingErrorMessage("error")).toMatch(/salió mal/);
  });
  it("cae al genérico con código desconocido o ausente", () => {
    expect(bookingErrorMessage("xyz")).toMatch(/salió mal/);
    expect(bookingErrorMessage()).toMatch(/salió mal/);
    expect(bookingErrorMessage("constructor")).toMatch(/salió mal/);
  });
  it("el éxito no promete pago ni confirmación", () => {
    expect(BOOKING_SUCCESS).toMatch(/contactar para confirmar/);
    expect(BOOKING_SUCCESS).not.toMatch(/confirmado|pagado/i);
  });
});
