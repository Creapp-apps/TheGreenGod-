import { randomBytes } from "node:crypto";
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { createSolicitudLink, openSolicitudLink, solicitudMensaje } from "./solicitud-link";

const T1 = "11111111-1111-4111-8111-111111111111";
const T2 = "22222222-2222-4222-8222-222222222222";
const LEAD = "33333333-3333-4333-8333-333333333333";
const NOW = new Date("2026-12-19T15:00:00Z");

beforeEach(() => {
  vi.stubEnv("INTEGRATIONS_KEK_1", randomBytes(32).toString("base64"));
  vi.stubEnv("INTEGRATIONS_KEK_CURRENT", "1");
});

describe("enlace de la solicitud de membresía", () => {
  test("ida y vuelta: el enlace abre el lead y el código; vence a las 48 h", () => {
    const l = createSolicitudLink(T1, LEAD, NOW);
    expect(l.code).toMatch(/^\d{6}$/);
    expect(l.expiresAt.getTime()).toBe(NOW.getTime() + 48 * 3600_000);
    expect(openSolicitudLink(T1, l.token, NOW)).toEqual({ leadId: LEAD, code: l.code, expiresAt: l.expiresAt });
    expect(openSolicitudLink(T1, l.token, new Date(NOW.getTime() + 48 * 3600_000 + 1))).toBeNull();
  });
  test("el enlace de la declaración jurada y el de la solicitud no se intercambian", () => {
    const dj = createSolicitudLink(T1, LEAD, NOW, "dj_lead_link");
    const sa = createSolicitudLink(T1, LEAD, NOW);
    expect(openSolicitudLink(T1, dj.token, NOW, "dj_lead_link")?.leadId).toBe(LEAD);
    expect(openSolicitudLink(T1, dj.token, NOW)).toBeNull();
    expect(openSolicitudLink(T1, sa.token, NOW, "dj_lead_link")).toBeNull();
  });
  test("no sirve en otra ONG ni con el token alterado o basura", () => {
    const l = createSolicitudLink(T1, LEAD, NOW);
    expect(openSolicitudLink(T2, l.token, NOW)).toBeNull();
    expect(openSolicitudLink(T1, l.token.slice(0, -2) + "xx", NOW)).toBeNull();
    for (const bad of ["", "abc", "1.", "1.%%%", "9.AAAA"]) expect(openSolicitudLink(T1, bad, NOW)).toBeNull();
  });
  test("dos enlaces del mismo lead son distintos", () => {
    expect(createSolicitudLink(T1, LEAD, NOW).token).not.toBe(createSolicitudLink(T1, LEAD, NOW).token);
  });
  test("el mensaje lleva nombre, enlace, código y vigencia", () => {
    const m = solicitudMensaje({ nombre: "Sebastian Entraiga", url: "https://x/y", code: "123456", horas: 48 });
    expect(m).toContain("Hola Sebastian!");
    expect(m).toContain("https://x/y");
    expect(m).toContain("*123456*");
    expect(m).toContain("48 horas");
  });
});
