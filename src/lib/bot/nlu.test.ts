import { afterEach, describe, expect, test, vi } from "vitest";
import { classifyReply, mapLlmResult } from "./nlu";
import type { BotOption } from "./flow.types";

const OPTIONS: BotOption[] = [
  { id: "tramitar", label: "Tramitar REPROCANN por primera vez", next: "consentimiento" },
  { id: "renovar", label: "Renovar REPROCANN", next: "consentimiento" },
  { id: "asociarme", label: "Ya tengo REPROCANN: quiero asociarme al cultivo solidario", next: "consentimiento" },
  { id: "otra_consulta", label: "Otra consulta", next: "handoff" },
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
