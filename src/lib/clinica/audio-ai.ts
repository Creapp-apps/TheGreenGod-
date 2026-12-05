// Consulta por audio: transcribe (Deepgram) y estructura (Gemini). Solo corre en el servidor.
// Sin las dos claves en el entorno la función queda apagada (aiConfigured() = false) y la pantalla no la ofrece.
export const AUDIO_MAX_BYTES = 12 * 1024 * 1024;

export function aiConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return !!env.DEEPGRAM_API_KEY && !!env.GEMINI_API_KEY;
}

export type AiSummary = { motivo: string; sintomas: string; observaciones: string; recomendaciones: string; eva: number | null };

const PROMPT = `Sos un asistente de un médico. Recibís la transcripción de una consulta y devolvés SOLO un JSON con estas claves:
"motivo" (motivo de consulta), "sintomas", "observaciones", "recomendaciones" (indicaciones del médico) y "eva" (número de 0 a 10 si el paciente mencionó su nivel de dolor, si no null).
Resumí con claridad en español, sin inventar datos que no estén en la transcripción. Texto plano, sin markdown.`;

function clean(v: unknown): string {
  return typeof v === "string" ? v.trim().slice(0, 2000) : "";
}

export function parseSummary(raw: string): AiSummary | null {
  try {
    const j = JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g, "")) as Record<string, unknown>;
    const eva = typeof j.eva === "number" && j.eva >= 0 && j.eva <= 10 ? Math.round(j.eva) : null;
    return { motivo: clean(j.motivo), sintomas: clean(j.sintomas), observaciones: clean(j.observaciones), recomendaciones: clean(j.recomendaciones), eva };
  } catch {
    return null;
  }
}

export async function transcribe(audio: ArrayBuffer, contentType: string, key = process.env.DEEPGRAM_API_KEY ?? ""): Promise<string | null> {
  const res = await fetch("https://api.deepgram.com/v1/listen?model=nova-3&language=es&smart_format=true", {
    method: "POST",
    headers: { Authorization: `Token ${key}`, "Content-Type": contentType || "audio/webm" },
    body: audio,
  });
  if (!res.ok) return null;
  const j = (await res.json()) as { results?: { channels?: { alternatives?: { transcript?: string }[] }[] } };
  return j.results?.channels?.[0]?.alternatives?.[0]?.transcript?.trim() || null;
}

export async function summarize(transcript: string, key = process.env.GEMINI_API_KEY ?? ""): Promise<AiSummary | null> {
  const res = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: `${PROMPT}\n\nTranscripción:\n${transcript.slice(0, 30_000)}` }] }],
      generationConfig: { responseMimeType: "application/json", temperature: 0.2 },
    }),
  });
  if (!res.ok) return null;
  const j = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  const text = j.candidates?.[0]?.content?.parts?.[0]?.text;
  return text ? parseSummary(text) : null;
}
