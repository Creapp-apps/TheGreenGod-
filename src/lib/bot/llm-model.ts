import { google } from "@ai-sdk/google";
import type { LanguageModel } from "ai";

/** Modelo de Gemini por defecto cuando se usa la clave de Google AI Studio. */
export const GEMINI_DEFAULT_MODEL = "gemini-3.5-flash-lite";

/** ¿Hay alguna clave de LLM? Google AI Studio (directo) o el AI Gateway de Vercel. */
export const hasLlmKey = (): boolean => !!(process.env.GOOGLE_GENERATIVE_AI_API_KEY || process.env.AI_GATEWAY_API_KEY);

/**
 * Modelo para `generateText`. Con `GOOGLE_GENERATIVE_AI_API_KEY` se habla directo con Google (Gemini) y gana sobre el
 * Gateway: acepta `gemini-…` o `google/gemini-…`; un id de otro proveedor («anthropic/…») no existe ahí y se
 * reemplaza por el modelo por defecto. Sin esa clave se devuelve el id tal cual y lo resuelve el AI Gateway.
 */
export function resolveBotModel(id: string): LanguageModel {
  if (!process.env.GOOGLE_GENERATIVE_AI_API_KEY) return id;
  if (id.startsWith("google/")) return google(id.slice("google/".length));
  if (!id.includes("/")) return google(id);
  return google(GEMINI_DEFAULT_MODEL);
}
