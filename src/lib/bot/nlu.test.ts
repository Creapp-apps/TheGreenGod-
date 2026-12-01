import { afterEach, describe, expect, test, vi } from "vitest";
import { classifyReply, detectGlobalIntent, mapLlmResult } from "./nlu";
import type { BotOption } from "./flow.types";

const OPTIONS: BotOption[] = [
  { id: "tramitar", label: "Tramitar REPROCANN por primera vez" },
  { id: "renovar", label: "Renovar REPROCANN" },
  { id: "asociarme", label: "Ya tengo REPROCANN: quiero asociarme a la ONG" },
  { id: "otra_consulta", label: "Otra consulta" },
];

afterEach(() => vi.unstubAllEnvs());

describe("classifyReply (determinista)", () => {
  test("match numérico directo", async () => {
    expect(await classifyReply({ text: "2", options: OPTIONS })).toEqual({
      kind: "option",
      optionId: "renovar",
    });
  });

  test("número fuera de rango no matchea", async () => {
    vi.stubEnv("AI_GATEWAY_API_KEY", "");
    expect(await classifyReply({ text: "9", options: OPTIONS })).toEqual({
      kind: "intent",
      intent: "no_entendido",
    });
  });

  test("match exacto de label (sin tildes/mayúsculas)", async () => {
    expect(await classifyReply({ text: "renovar reprocann", options: OPTIONS })).toEqual({
      kind: "option",
      optionId: "renovar",
    });
  });

  test("pedido de humano determinista", async () => {
    expect(await classifyReply({ text: "quiero hablar con una persona", options: OPTIONS })).toEqual({
      kind: "intent",
      intent: "humano",
    });
    expect(await classifyReply({ text: "Me atiende alguien?" })).toEqual({
      kind: "intent",
      intent: "humano",
    });
  });

  test("la palabra sola «persona»/«humano» deriva (classifyReply y detectGlobalIntent)", async () => {
    for (const text of ["persona", "Persona.", "humano", "una persona", "HUMANO!", "asesora", "operador", "agente"]) {
      expect(await classifyReply({ text, options: OPTIONS })).toEqual({ kind: "intent", intent: "humano" });
      expect(detectGlobalIntent(text)).toEqual({ kind: "intent", intent: "humano" });
    }
  });
  test("«persona» dentro de una frase más larga no deriva (detectGlobalIntent)", () => {
    for (const text of ["Calle La Persona 123", "dolor que afecta a la persona", "persona jurídica", "humano 12"]) {
      expect(detectGlobalIntent(text)).toBeNull();
    }
  });

  test("consultas de compra, catálogo o dispensa se derivan a una persona", async () => {
    for (const text of ["¿tienen catálogo de genéticas?", "quiero comprar flores", "cuánto sale el gramo de aceite", "hacen dispensa?"]) {
      expect(await classifyReply({ text })).toEqual({ kind: "intent", intent: "humano" });
    }
  });
  test("preguntas del trámite no se derivan", async () => {
    for (const text of ["cuánto cuesta el trámite", "cuánto tarda el reprocann", "quiero asociarme"]) {
      expect(await classifyReply({ text })).not.toEqual({ kind: "intent", intent: "humano" });
    }
  });
  test("intent menu por palabras clave", async () => {
    for (const text of ["menu", "Menú", "inicio", "Volver", "volver al menú", "empezar de nuevo", "Empezar de nuevo!"]) {
      expect(await classifyReply({ text, options: OPTIONS })).toEqual({ kind: "intent", intent: "menu" });
    }
  });
  test("menu no se dispara dentro de texto largo", async () => {
    vi.stubEnv("AI_GATEWAY_API_KEY", "");
    for (const text of ["vivo en inicio de calle 5", "quiero volver a tramitar el reprocann"]) {
      expect(await classifyReply({ text })).not.toEqual({ kind: "intent", intent: "menu" });
    }
  });
  test("sin match en modo simulado → no_entendido", async () => {
    vi.stubEnv("AI_GATEWAY_API_KEY", "");
    expect(await classifyReply({ text: "qué onda con el clima", options: OPTIONS })).toEqual({
      kind: "intent",
      intent: "no_entendido",
    });
    expect(await classifyReply({ text: "asdf" })).toEqual({
      kind: "intent",
      intent: "no_entendido",
    });
  });
});

describe("mapLlmResult", () => {
  test("optionId válido → option", () => {
    expect(mapLlmResult({ optionId: "renovar" }, OPTIONS)).toEqual({ kind: "option", optionId: "renovar" });
  });
  test("optionId inventado → no_entendido", () => {
    expect(mapLlmResult({ optionId: "xxx" }, OPTIONS)).toEqual({ kind: "intent", intent: "no_entendido" });
  });
  test("intent humano → humano", () => {
    expect(mapLlmResult({ intent: "humano" }, OPTIONS)).toEqual({ kind: "intent", intent: "humano" });
  });
  test("vacío → no_entendido", () => {
    expect(mapLlmResult({}, undefined)).toEqual({ kind: "intent", intent: "no_entendido" });
  });
});
