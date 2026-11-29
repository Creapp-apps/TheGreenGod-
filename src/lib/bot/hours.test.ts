import { describe, expect, test } from "vitest";
import { isWithinBusinessHours, type BusinessHours } from "./hours";

// Lun-Vie 09:00-18:00 en Buenos Aires (UTC-3, sin DST); sábado y domingo cerrado.
const weekday = { open: "09:00", close: "18:00" };
const cfg: BusinessHours = {
  tz: "America/Argentina/Buenos_Aires",
  days: { 0: null, 1: weekday, 2: weekday, 3: weekday, 4: weekday, 5: weekday, 6: null },
};
// 2026-11-30 es lunes. 12:00 ART = 15:00Z.
const at = (day: string, hhmmART: string) => new Date(`${day}T${hhmmART}:00-03:00`);

describe("isWithinBusinessHours", () => {
  test("dentro de la ventana => true", () => {
    expect(isWithinBusinessHours(at("2026-11-30", "12:00"), cfg)).toBe(true);
  });
  test("antes de abrir / después de cerrar => false", () => {
    expect(isWithinBusinessHours(at("2026-11-30", "08:59"), cfg)).toBe(false);
    expect(isWithinBusinessHours(at("2026-11-30", "18:30"), cfg)).toBe(false);
  });
  test("domingo cerrado (days[0]=null) => false", () => {
    expect(isWithinBusinessHours(at("2026-11-29", "12:00"), cfg)).toBe(false);
  });
  test("día ausente en la config => cerrado", () => {
    expect(isWithinBusinessHours(at("2026-11-30", "12:00"), { tz: cfg.tz, days: {} })).toBe(false);
  });
  test("borde: apertura inclusiva, cierre exclusivo", () => {
    expect(isWithinBusinessHours(at("2026-11-30", "09:00"), cfg)).toBe(true);
    expect(isWithinBusinessHours(at("2026-11-30", "17:59"), cfg)).toBe(true);
    expect(isWithinBusinessHours(at("2026-11-30", "18:00"), cfg)).toBe(false);
  });
  test("usa la tz configurada, no la del servidor (UTC)", () => {
    // 02:00Z lunes = domingo 23:00 ART => cerrado
    expect(isWithinBusinessHours(new Date("2026-11-30T02:00:00Z"), cfg)).toBe(false);
    // 13:00Z lunes = 10:00 ART => abierto
    expect(isWithinBusinessHours(new Date("2026-11-30T13:00:00Z"), cfg)).toBe(true);
  });
});
