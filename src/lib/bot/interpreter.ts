import { normalize } from "./nlu";

// Enmascara datos sensibles antes de mandar texto al LLM: mails y secuencias
// de 4+ dígitos (aun con puntos, guiones o espacios entre grupos).
export function maskSensitive(text: string): string {
  return text
    .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, "[email]")
    .replace(/\+?\d(?:[ .-]?\d){3,}/g, "[num]");
}

const PUENTE_MAX_CHARS = 220;
const PUENTE_MAX_ORACIONES = 2;

const PUENTE_PROHIBIDO: RegExp[] = [
  /https?:\/\/|www\./i,
  /\$|\bpesos\b|\busd\b|d[oó]lares/i,
  /\d+\s*(d[ií]as|semanas|meses|a[nñ]os)/i,
  /garantiz|seguro te|es legal|100\s*%/i,
];

// Valida la frase puente que propone el LLM. Devuelve la frase recortada o
// null si hay que descartarla.
export function validatePuente(puente: string, lastBotBody?: string): string | null {
  const frase = puente.trim();
  if (!frase || frase.length > PUENTE_MAX_CHARS) return null;
  const oraciones = frase.split(/[.!?¡¿]+/).filter((s) => s.trim().length > 0);
  if (oraciones.length > PUENTE_MAX_ORACIONES) return null;
  if (PUENTE_PROHIBIDO.some((re) => re.test(frase))) return null;
  if (lastBotBody && normalize(frase) === normalize(lastBotBody)) return null;
  return frase;
}
