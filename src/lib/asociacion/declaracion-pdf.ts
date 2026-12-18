import { sanitizeMetaText } from "@/lib/brand/sanitize";
import { dimensionsOk, imageDimensions } from "@/lib/brand/assets";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";

export type DjPdfInput = {
  /** Texto exacto firmado (djPlainText): bloques separados por línea en blanco. */
  texto: string;
  /** PNG de la firma como data URL. */
  firma: string;
  firmadaAt: string | null;
  version: string | null;
  hash: string | null;
  /** Nombre de la ONG dueña del lead (Branding.displayName): va como autor del PDF. */
  orgName?: string | null;
  /** Título de los metadatos del PDF (por defecto el de la declaración jurada). */
  pdfTitle?: string;
};

const PAGE = { w: 595.28, h: 841.89 };
const M = { x: 62, top: 64, bottom: 70 };
const BODY = 10.5;
const LEAD = 15;

/** Deja solo caracteres que la fuente estándar (WinAnsi) puede dibujar. */
export function winAnsiSafe(s: string): string {
  return s
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[^\u0020-\u007E\u00A0-\u00FF\u201C\u201D\u2013\u2014\u2022\u2026\n]/g, "?");
}

function wrap(text: string, font: PDFFont, size: number, maxW: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const test = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(test, size) <= maxW) line = test;
    else {
      if (line) lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** La firma guardada no es un PNG utilizable (cabecera rota o dimensiones fuera de tope). */
export class FirmaInvalidaError extends Error {
  constructor() {
    super("La firma guardada no es una imagen válida o es demasiado grande; no se puede armar el PDF.");
    this.name = "FirmaInvalidaError";
  }
}

/** Decodifica la firma (data URL PNG) y verifica la cabecera y las dimensiones ANTES de que pdf-lib la decodifique. */
function firmaBytes(firma: string): Uint8Array {
  const bytes = new Uint8Array(Buffer.from(firma.replace(/^data:image\/png;base64,/, ""), "base64"));
  const dims = imageDimensions(bytes, "image/png");
  if (!dims || !dimensionsOk(dims)) throw new FirmaInvalidaError();
  return bytes;
}

/**
 * Parte el texto plano guardado (declaración jurada o solicitud de membresía) en título, cuerpo y filas del bloque de firma.
 * El bloque de firma es todo lo que sigue al bloque «Firma…: [firmado]»; cada bloque posterior es una fila «Clave: valor».
 */
export function splitTexto(texto: string): { head: string; body: string[]; rows: [string, string][] } {
  const blocks = winAnsiSafe(texto).split("\n\n");
  let at = blocks.findIndex((b) => /^Firma[^\n]*:\s*\[firmado\]$/.test(b));
  if (at < 0) at = Math.max(blocks.length - 3, 1);
  const rows = blocks
    .slice(at + 1)
    .filter((b) => b.includes(":"))
    .map((b): [string, string] => {
      const i = b.indexOf(":");
      return [b.slice(0, i + 1), b.slice(i + 1).trim()];
    });
  return { head: blocks[0] ?? "", body: blocks.slice(1, at), rows };
}

/** Arma el PDF de un documento firmado (declaración jurada o solicitud de membresía), a partir de lo que quedó guardado como evidencia. */
export async function buildDeclaracionPdf(input: DjPdfInput): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(input.pdfTitle ?? "Declaración jurada del paciente");
  pdf.setProducer("MiONG");
  pdf.setAuthor(sanitizeMetaText(input.orgName, 80) || "MiONG");
  const font = await pdf.embedFont(StandardFonts.TimesRoman);
  const bold = await pdf.embedFont(StandardFonts.TimesRomanBold);
  const small = await pdf.embedFont(StandardFonts.Helvetica);

  const { head, body, rows } = splitTexto(input.texto);
  const maxW = PAGE.w - M.x * 2;

  let page: PDFPage = pdf.addPage([PAGE.w, PAGE.h]);
  let y = PAGE.h - M.top;
  const newPage = () => {
    page = pdf.addPage([PAGE.w, PAGE.h]);
    y = PAGE.h - M.top;
  };
  const ensure = (h: number) => {
    if (y - h < M.bottom) newPage();
  };

  // Título centrado, subrayado (como el documento original).
  const [t1, t2] = head.includes(".") ? [head.slice(0, head.indexOf(".") + 1), head.slice(head.indexOf(".") + 1).trim()] : [head, ""];
  for (const t of [t1, t2].filter(Boolean)) {
    const size = 13;
    const w = bold.widthOfTextAtSize(t, size);
    const x = (PAGE.w - w) / 2;
    page.drawText(t, { x, y, size, font: bold });
    page.drawLine({ start: { x, y: y - 2 }, end: { x: x + w, y: y - 2 }, thickness: 0.8 });
    y -= 20;
  }
  y -= 12;

  for (const p of body) {
    const lines = wrap(p, font, BODY, maxW);
    for (const l of lines) {
      ensure(LEAD);
      page.drawText(l, { x: M.x, y, size: BODY, font });
      y -= LEAD;
    }
    y -= 8;
  }

  // Bloque de firma: se mantiene junto en una sola página.
  ensure(170);
  y -= 6;
  page.drawText("Firma del paciente:", { x: M.x, y, size: BODY, font: bold });
  y -= 6;

  const img = await pdf.embedPng(firmaBytes(input.firma));
  const boxW = 230;
  const scale = Math.min(boxW / img.width, 80 / img.height);
  const w = img.width * scale;
  const h = img.height * scale;
  page.drawImage(img, { x: M.x + 8, y: y - h - 4, width: w, height: h });
  y -= h + 10;
  page.drawLine({ start: { x: M.x, y }, end: { x: M.x + boxW + 20, y }, thickness: 0.6 });
  y -= 18;
  const row = (k: string, v: string) => {
    page.drawText(k, { x: M.x, y, size: BODY, font: bold });
    page.drawText(v, { x: M.x + bold.widthOfTextAtSize(k, BODY) + 4, y, size: BODY, font });
    y -= LEAD;
  };
  for (const [k, v] of rows) row(k, v);

  // Pie con la evidencia en todas las páginas.
  const fecha = input.firmadaAt
    ? new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Argentina/Buenos_Aires" }).format(new Date(input.firmadaAt))
    : "s/d";
  const pages = pdf.getPages();
  pages.forEach((pg, i) => {
    const lines = [
      `Firmado electrónicamente (firma manuscrita en pantalla) el ${fecha} · Versión del texto: ${input.version ?? "s/d"}`,
      `SHA-256: ${input.hash ?? "s/d"}`,
    ];
    lines.forEach((t, n) =>
      pg.drawText(winAnsiSafe(t), { x: M.x, y: 38 - n * 10, size: 7, font: small, color: rgb(0.4, 0.4, 0.4) }),
    );
    pg.drawText(`${i + 1}/${pages.length}`, { x: PAGE.w - M.x - 20, y: 38, size: 7, font: small, color: rgb(0.4, 0.4, 0.4) });
  });

  return pdf.save();
}
