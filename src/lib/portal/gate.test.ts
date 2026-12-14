import { describe, expect, it } from "vitest";
import { decideGate, hashToken, type GateSnapshot } from "./gate";

const tokenHashes = new Set([hashToken("buen-token")]);
const snap = (mode: GateSnapshot["mode"]): GateSnapshot => ({ mode, capacity: 30, tokenHashes });

describe("decideGate", () => {
  it("con el portal apagado el sitio queda abierto y /portal vuelve al inicio", () => {
    expect(decideGate("/asociarme", snap("off"), null)).toEqual({ kind: "pass" });
    expect(decideGate("/portal", snap("off"), null)).toEqual({ kind: "redirect", to: "/" });
  });
  it("sin ingreso, el sitio público manda al portal", () => {
    expect(decideGate("/", snap("open"), null)).toEqual({ kind: "redirect", to: "/portal" });
    expect(decideGate("/catalogo/x", snap("paused"), "token-ajeno")).toEqual({ kind: "redirect", to: "/portal" });
  });
  it("con ingreso válido pasa; y desde /portal va al formulario de asociación", () => {
    expect(decideGate("/", snap("open"), "buen-token")).toEqual({ kind: "pass" });
    expect(decideGate("/portal", snap("open"), "buen-token")).toEqual({ kind: "redirect", to: "/asociarme" });
  });
  it("pausado: quien ya ingresó sigue entrando; el resto ve el portal", () => {
    expect(decideGate("/", snap("paused"), "buen-token")).toEqual({ kind: "pass" });
    expect(decideGate("/portal", snap("paused"), null)).toEqual({ kind: "pass" });
  });
  it("bloqueado: nadie entra, ni con ingreso válido", () => {
    expect(decideGate("/", snap("locked"), "buen-token")).toEqual({ kind: "redirect", to: "/portal" });
    expect(decideGate("/portal", snap("locked"), "buen-token")).toEqual({ kind: "pass" });
  });
  it("el panel, el login, la API y las páginas legales nunca se bloquean", () => {
    for (const p of ["/admin/ajustes", "/login", "/api/x", "/.well-known/oauth-authorization-server", "/privacidad", "/terminos", "/eliminar-datos", "/plataforma", "/invitacion/abc", "/recuperar", "/acceso-denegado/x"]) {
      expect(decideGate(p, snap("locked"), null)).toEqual({ kind: "pass" });
    }
  });
  it("no confunde prefijos: /portalx no es /portal", () => {
    expect(decideGate("/portalx", snap("open"), null)).toEqual({ kind: "redirect", to: "/portal" });
  });
  it("la vista previa muestra el portal aunque haya ingreso o esté apagado", () => {
    expect(decideGate("/portal", snap("open"), "buen-token", true)).toEqual({ kind: "pass" });
    expect(decideGate("/portal", snap("off"), null, true)).toEqual({ kind: "pass" });
  });
});
