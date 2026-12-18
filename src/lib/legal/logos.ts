import { REPROCANN_PNG_B64, SALUD_PNG_B64 } from "./logos-data";

export type LegalLogos = { reprocann: Uint8Array | null; salud: Uint8Array | null };

const bytes = (b64: string) => new Uint8Array(Buffer.from(b64, "base64"));

/** Logos oficiales en tinta oscura (para papel claro) para los PDF, embebidos en el código: no se leen del disco en producción. */
export async function loadLegalLogos(): Promise<LegalLogos> {
  return { reprocann: bytes(REPROCANN_PNG_B64), salud: bytes(SALUD_PNG_B64) };
}
