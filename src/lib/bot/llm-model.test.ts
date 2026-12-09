import { afterEach, describe, expect, test, vi } from "vitest";
import { GEMINI_DEFAULT_MODEL, hasLlmKey, resolveBotModel } from "./llm-model";

const modelId = (m: unknown) => (m as { modelId: string }).modelId;

afterEach(() => vi.unstubAllEnvs());

describe("hasLlmKey", () => {
  test("false sin ninguna clave", () => {
    vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", "");
    vi.stubEnv("AI_GATEWAY_API_KEY", "");
    expect(hasLlmKey()).toBe(false);
  });
  test("true con la de Google o con la del Gateway", () => {
    vi.stubEnv("AI_GATEWAY_API_KEY", "");
    vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", "g");
    expect(hasLlmKey()).toBe(true);
    vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", "");
    vi.stubEnv("AI_GATEWAY_API_KEY", "k");
    expect(hasLlmKey()).toBe(true);
  });
});

describe("resolveBotModel", () => {
  test("sin clave de Google devuelve el id para el Gateway, sin tocarlo", () => {
    vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", "");
    expect(resolveBotModel("anthropic/claude-haiku-5.5")).toBe("anthropic/claude-haiku-5.5");
  });
  test("con clave de Google: gemini-x, google/gemini-x se resuelven directo", () => {
    vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", "g");
    expect(modelId(resolveBotModel("gemini-2.5-pro"))).toBe("gemini-2.5-pro");
    expect(modelId(resolveBotModel("google/gemini-2.5-flash-lite"))).toBe("gemini-2.5-flash-lite");
  });
  test("con clave de Google, un id de otro proveedor cae al modelo por defecto", () => {
    vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", "g");
    expect(modelId(resolveBotModel("anthropic/claude-haiku-5.5"))).toBe(GEMINI_DEFAULT_MODEL);
  });
});
