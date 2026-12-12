// Comprobante de pago adjunto por el paciente. Se guarda en el bucket privado de documentos de la ONG.
export const PROOF_BUCKET = "org-documents" as const;
export const PROOF_DIR = "payment-proofs";
// El comprobante viaja por una función de Vercel, que corta con 413 los pedidos de más de ~4,5 MB:
// por encima de este peso el navegador lo comprime solo antes de subirlo.
export const PROOF_MAX_BYTES = 4 * 1024 * 1024;
/** Tope de lo que la persona puede elegir (después se comprime hasta PROOF_MAX_BYTES). */
export const PROOF_PICK_MAX_BYTES = 30 * 1024 * 1024;
/** Tope de comprobantes por ONG cada 24 h: corta un ataque distribuido (muchas IP) que llenaría el almacenamiento. */
export const PROOF_DAILY_CAP = 200;
export const PROOF_EXT: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};
export const PROOF_ACCEPT = Object.keys(PROOF_EXT).join(",");
export const PROOF_FILE_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpg|png|webp)$/;

/** Resultado de la revisión automática; `sig` lo firma el servidor para que el navegador no pueda inventar «verificado». */
export type PaymentProofCheck = { status: "verificado" | "sin_verificar"; monto?: string; fecha?: string; motivo?: string; sig?: string };
export type PaymentProof = { file: string; name: string; check?: PaymentProofCheck };

/** Texto que se firma: liga el resultado a la ONG, al archivo y al estado. */
export const proofSigText = (tenantId: string, file: string, status: string) => `proof|${tenantId}|${file}|${status}`;

/** Valida lo que llega del navegador: solo el nombre generado por el servidor, nunca una ruta. */
export function parsePaymentProof(v: unknown): PaymentProof | null {
  if (!v || typeof v !== "object") return null;
  const { file, name, check } = v as { file?: unknown; name?: unknown; check?: unknown };
  if (typeof file !== "string" || !PROOF_FILE_RE.test(file)) return null;
  const out: PaymentProof = { file, name: typeof name === "string" ? name.slice(0, 120) : "comprobante" };
  if (check && typeof check === "object") {
    const c = check as Record<string, unknown>;
    const str = (x: unknown, n: number) => (typeof x === "string" && x ? x.slice(0, n) : undefined);
    if (c.status === "verificado" || c.status === "sin_verificar") {
      out.check = { status: c.status, monto: str(c.monto, 40), fecha: str(c.fecha, 40), motivo: str(c.motivo, 40), sig: str(c.sig, 128) };
    }
  }
  return out;
}

export const proofPath = (tenantId: string, file: string) => `${tenantId}/${PROOF_DIR}/${file}`;

/**
 * Tipo REAL del archivo por sus primeros bytes: el `type` que declara el navegador lo controla quien sube y no sirve de defensa.
 * Devuelve null si no es PDF, JPEG, PNG ni WebP.
 */
export function sniffProof(b: Uint8Array): { mime: string; ext: string } | null {
  const at = (i: number, ...v: number[]) => v.every((x, k) => b[i + k] === x);
  if (b.length < 12) return null;
  if (at(0, 0x25, 0x50, 0x44, 0x46, 0x2d)) return { mime: "application/pdf", ext: "pdf" }; // %PDF-
  if (at(0, 0xff, 0xd8, 0xff)) return { mime: "image/jpeg", ext: "jpg" };
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return { mime: "image/png", ext: "png" };
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return { mime: "image/webp", ext: "webp" }; // RIFF....WEBP
  return null;
}

/** Un comprobante de banco no lleva scripts ni archivos embebidos: se rechaza el PDF que los traiga. */
const PDF_ACTIVE = /\/(JavaScript|JS|Launch|EmbeddedFile|OpenAction|AA|RichMedia|SubmitForm|ImportData)\b/;
export function pdfHasActiveContent(b: Uint8Array): boolean {
  let s = "";
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, Math.min(i + 8192, b.length)));
  return PDF_ACTIVE.test(s);
}

/** Nombre original solo para mostrar: sin rutas ni caracteres de control. */
export function cleanProofName(n: string): string {
  // eslint-disable-next-line no-control-regex
  return (n.split(/[\\/]/).pop() ?? "").replace(/[\u0000-\u001f\u007f<>"'`]/g, "").trim().slice(0, 120) || "comprobante";
}
