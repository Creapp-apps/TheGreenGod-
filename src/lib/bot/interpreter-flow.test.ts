import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { mergeTemaRespuesta, planInterpretation } from "./interpreter-flow";
import type { InterpretResult } from "./interpreter";
import { freshSession } from "./state-machine";
import type { OutMessage } from "./out-message";

const btn: OutMessage = { body: "Texto fijo largo\n\nVer más: https://ong.example/x", buttons: [{ id: "a", title: "A" }] };

describe("mergeTemaRespuesta", () => {
  it("un solo mensaje con botones: cuerpo = respuesta + enlace, botones intactos", () => {
    expect(mergeTemaRespuesta([btn], "Respuesta.")).toEqual([{ ...btn, body: "Respuesta.\n\nVer más: https://ong.example/x" }]);
  });
  it("más de un mensaje => null (queda el comportamiento de siempre)", () => {
    expect(mergeTemaRespuesta([{ body: "uno" }, btn], "Respuesta.")).toBeNull();
  });
  it("sin mensajes o sin botones/lista => null", () => {
    expect(mergeTemaRespuesta([], "R.")).toBeNull();
    expect(mergeTemaRespuesta([{ body: "solo texto" }], "R.")).toBeNull();
  });
});

describe("planInterpretation: info (respuesta propia de la ONG)", () => {
  const renderCurrent = async (): Promise<OutMessage[]> => [{ body: "MENU", buttons: [{ id: "a", title: "A" }] }];
  const input = (o: { retries?: number; isNew?: boolean } = {}) => ({
    prev: { ...freshSession(), retries: o.retries ?? 0 },
    options: [{ id: "a", label: "A" }],
    channel: "whatsapp",
    nowIso: "2026-12-09T10:00:00.000Z",
    isNew: o.isNew ?? false,
    renderCurrent,
  });
  const info = (o: Partial<InterpretResult> = {}): InterpretResult => ({ kind: "info", confianza: "alta", puente: "Te entiendo.", respuesta: "Sí, enviamos a todo el país.", ...o });

  it("con respuesta válida: respuesta + paso actual, sin sumar reintento ni derivar", async () => {
    const p = await planInterpretation(info(), input({ retries: 1 }));
    if (!p || !("outcome" in p)) throw new Error("se esperaba outcome");
    expect(p.outcome.out.map((m) => m.body)).toEqual(["Sí, enviamos a todo el país.", "MENU"]);
    expect(p.outcome.session.retries).toBe(1);
    expect(p.outcome.handoff).toBeFalsy();
  });
  it("con confianza media también responde", async () => {
    const p = await planInterpretation(info({ confianza: "media" }), input());
    expect(p && "outcome" in p && p.outcome.out[0].body).toBe("Sí, enviamos a todo el país.");
  });
  it("sesión nueva: bienvenida con la respuesta primero", async () => {
    const p = await planInterpretation(info(), input({ isNew: true }));
    if (!p || !("outcome" in p)) throw new Error("se esperaba outcome");
    expect(p.outcome.out[0].body).toBe("Sí, enviamos a todo el país.");
    expect(p.outcome.out.length).toBeGreaterThan(1);
    expect(p.outcome.handoff).toBeFalsy();
  });
  it.each([
    ["sin respuesta válida", { respuesta: undefined }],
    ["confianza baja", { confianza: "baja" as const }],
  ])("%s: igual que fuera_de_tema", async (_n, over) => {
    const a = await planInterpretation(info(over), input({ retries: 0 }));
    const b = await planInterpretation({ ...info(over), kind: "fuera_de_tema", respuesta: undefined }, input({ retries: 0 }));
    expect(a).toEqual(b);
    if (!a || !("outcome" in a)) throw new Error("se esperaba outcome");
    expect(a.outcome.session.retries).toBe(1);
    expect(a.outcome.out[0].body).toBe("Te entiendo.");
  });
});
