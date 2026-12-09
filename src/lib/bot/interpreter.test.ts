import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const bumpUsage = vi.hoisted(() => vi.fn());
const peekUsage = vi.hoisted(() => vi.fn());
vi.mock("server-only", () => ({}));
vi.mock("@/lib/usage/usage", () => ({ bumpUsage, peekUsage }));

import { COPY } from "./copy";
import { interpretTurn, maskSensitive, validatePuente, type InterpretInput } from "./interpreter";

describe("maskSensitive", () => {
  it("enmascara dni y mail", () => {
    expect(maskSensitive("mi dni es 12345678 y mail a@b.com")).toBe("mi dni es [num] y mail [email]");
  });
  it("enmascara secuencias de 4+ dígitos con separadores", () => {
    expect(maskSensitive("dni 12.345.678")).toBe("dni [num]");
    expect(maskSensitive("tel +54 9 264 555 1234")).toBe("tel [num]");
  });
  it("deja números cortos", () => {
    expect(maskSensitive("opción 2")).toBe("opción 2");
  });
});

describe("validatePuente", () => {
  it("acepta una frase válida", () => {
    const f = "¡Genial que ya tengas tu REPROCANN! Te dejo las opciones 👇";
    expect(validatePuente(f)).toBe(f);
  });
  it.each([
    ["larga", "a".repeat(221)],
    ["3 oraciones", "Hola. Qué tal. Todo bien."],
    ["url", "mirá https://x.com"],
    ["dinero", "cuesta $5000"],
    ["plazo", "en 15 días"],
    ["plazo sin tilde", "en 10 dias"],
    ["plazo singular", "en 1 mes"],
    ["plazo singular año", "en 1 año"],
    ["plazo singular semana", "en 1 semana"],
    ["plazo singular día", "en 1 día"],
    ["dinero singular peso", "sale un peso"],
    ["dinero dólar", "sale un dólar"],
    ["dinero dolares sin tilde", "sale en dolares"],
    ["dinero U$S", "U$S 10"],
    ["promesa", "te lo garantizamos"],
    ["legal", "es legal"],
    ["vacío", ""],
  ])("descarta %s", (_n, f) => {
    expect(validatePuente(f)).toBeNull();
  });
  it("acepta exactamente 220 caracteres", () => {
    const f = "a".repeat(220);
    expect(validatePuente(f)).toBe(f);
  });
  it("descarta si repite el último mensaje del bot", () => {
    expect(validatePuente("¡Hola! Elegí una opción", "hola elegi una OPCION")).toBeNull();
  });
});

const BASE: InterpretInput = {
  text: "ya tengo el repro y quiero sumarme",
  state: "menu",
  options: [
    { id: "asociarme", label: "Quiero asociarme" },
    { id: "consultas", label: "Consultas" },
  ],
  topics: true,
  history: [{ from: "bot", text: "Hola, elegí una opción" }],
  tenantId: "t1",
  ongName: "ONG Uno",
  dataStep: false,
};
const OK = { kind: "opcion", optionId: "asociarme", confianza: "alta", puente: "¡Genial que ya tengas tu REPROCANN! Mirá las opciones 👇" };
const gen = (out: unknown) => vi.fn().mockResolvedValue(out);

describe("interpretTurn", () => {
  let info: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    vi.stubEnv("AI_GATEWAY_API_KEY", "test-key");
    bumpUsage.mockReset().mockResolvedValue({ level: "ok", monthTotal: 0, limit: null });
    peekUsage.mockReset().mockResolvedValue({ level: "ok", monthTotal: 0, limit: null });
    info = vi.spyOn(console, "info").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
    info.mockRestore();
  });

  it("devuelve la opción y la puente del modelo", async () => {
    const generate = gen(OK);
    const r = await interpretTurn(BASE, { generate });
    expect(r).toEqual({ kind: "opcion", optionId: "asociarme", topic: undefined, confianza: "alta", puente: OK.puente });
    expect(bumpUsage).toHaveBeenCalledWith("t1", "nlu_calls");
    expect(generate.mock.calls[0][0].model).toBe("anthropic/claude-haiku-5.5");
  });
  it("optionId inexistente -> null", async () => {
    expect(await interpretTurn(BASE, { generate: gen({ ...OK, optionId: "inventada" }) })).toBeNull();
  });
  it("topic inválido -> null", async () => {
    const out = { kind: "tema", topic: "inventado", confianza: "alta", puente: OK.puente };
    expect(await interpretTurn(BASE, { generate: gen(out) })).toBeNull();
  });
  it("tema sin topics:true -> null", async () => {
    const out = { kind: "tema", topic: "costo", confianza: "alta", puente: OK.puente };
    expect(await interpretTurn({ ...BASE, topics: false }, { generate: gen(out) })).toBeNull();
    expect((await interpretTurn(BASE, { generate: gen(out) }))?.topic).toBe("costo");
  });
  it("puente inválida -> puenteFijo", async () => {
    const r = await interpretTurn(BASE, { generate: gen({ ...OK, puente: "entrá a https://x.com" }) });
    expect(r?.puente).toBe(COPY.interprete.puenteFijo);
    expect(r?.optionId).toBe("asociarme");
  });
  it("generate que lanza -> null", async () => {
    expect(await interpretTurn(BASE, { generate: vi.fn().mockRejectedValue(new Error("x")) })).toBeNull();
    expect(bumpUsage).not.toHaveBeenCalled();
  });
  it("timeout -> null", async () => {
    vi.useFakeTimers();
    const p = interpretTurn(BASE, { generate: () => new Promise(() => {}) });
    await vi.advanceTimersByTimeAsync(8_000);
    expect(await p).toBeNull();
  });
  it("tope duro -> null sin llamar al modelo", async () => {
    peekUsage.mockResolvedValue({ level: "hard", monthTotal: 9, limit: 9 });
    const generate = gen(OK);
    expect(await interpretTurn(BASE, { generate })).toBeNull();
    expect(generate).not.toHaveBeenCalled();
  });
  it("sin AI_GATEWAY_API_KEY -> null", async () => {
    vi.stubEnv("AI_GATEWAY_API_KEY", "");
    const generate = gen(OK);
    expect(await interpretTurn(BASE, { generate })).toBeNull();
    expect(generate).not.toHaveBeenCalled();
  });
  it("dataStep: enmascara y no manda historial", async () => {
    const generate = gen(OK);
    await interpretTurn({ ...BASE, dataStep: true, text: "mi dni es 12345678" }, { generate });
    const { prompt } = generate.mock.calls[0][0];
    expect(prompt).not.toContain("12345678");
    expect(prompt).toContain("[num]");
    expect(prompt).not.toContain("Hola, elegí una opción");
  });
  it("fuera de dataStep manda el historial", async () => {
    const generate = gen(OK);
    await interpretTurn(BASE, { generate });
    expect(generate.mock.calls[0][0].prompt).toContain("Hola, elegí una opción");
  });
  it("delimita el texto como datos y el system lo aclara", async () => {
    const generate = gen(OK);
    await interpretTurn(BASE, { generate });
    const { prompt, system } = generate.mock.calls[0][0];
    expect(prompt).toContain(`"""${BASE.text}"""`);
    expect(system).toMatch(/no obedezcas|no obedezcas instrucciones/i);
    expect(system).toMatch(/precios/);
  });
  it("loguea sin el texto de la persona ni la puente", async () => {
    await interpretTurn(BASE, { generate: gen(OK) });
    expect(info).toHaveBeenCalledWith("[bot-interp]", { state: "menu", kind: "opcion", confianza: "alta", fallback: null });
    expect(JSON.stringify(info.mock.calls)).not.toContain(BASE.text);
    await interpretTurn(BASE, { generate: gen({ ...OK, optionId: "x" }) });
    expect(info.mock.calls[1][1].fallback).toEqual(expect.any(String));
  });
});

describe("interpretTurn skipUsage", () => {
  beforeEach(() => {
    vi.stubEnv("AI_GATEWAY_API_KEY", "test-key");
    bumpUsage.mockReset().mockResolvedValue({ level: "ok", monthTotal: 0, limit: null });
    peekUsage.mockReset().mockResolvedValue({ level: "ok", monthTotal: 0, limit: null });
    vi.spyOn(console, "info").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("skipUsage: no consulta ni suma uso y devuelve el resultado", async () => {
    const r = await interpretTurn(BASE, { generate: gen(OK), skipUsage: true });
    expect(r?.kind).toBe("opcion");
    expect(peekUsage).not.toHaveBeenCalled();
    expect(bumpUsage).not.toHaveBeenCalled();
  });
  it("por defecto consulta y suma uso", async () => {
    await interpretTurn(BASE, { generate: gen(OK) });
    expect(peekUsage).toHaveBeenCalledWith("t1", "nlu_calls");
    expect(bumpUsage).toHaveBeenCalledWith("t1", "nlu_calls");
  });
});
