import { readFile } from "node:fs/promises";
import path from "node:path";

export type LegalLogos = { reprocann: Uint8Array | null; salud: Uint8Array | null };

const read = (name: string) => readFile(path.join(process.cwd(), "public", "reprocann", name)).then((b) => new Uint8Array(b), () => null);

/** Logos oficiales (PNG blancos) para los PDF. Si no se pueden leer, el PDF sale igual sin ellos. */
export async function loadLegalLogos(): Promise<LegalLogos> {
  const [reprocann, salud] = await Promise.all([read("reprocann.png"), read("ministerio-salud.png")]);
  return { reprocann, salud };
}
