import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { winAnsiSafe } from "@/lib/asociacion/declaracion-pdf";
import { formatMoney } from "./rules";

// Recibo interno de una donación (sin validez fiscal). A4 vertical, sin dependencias de la marca para que no falle nunca.
export type DonationReceiptInput = {
  receiptNumber: number;
  /** yyyy-mm-dd */
  date: string;
  donorName: string;
  donorDniCuit: string | null;
  amount: number;
  campaign: string | null;
  org: { name: string; cuit: string | null; address: string | null };
};

export const formatReceiptNumber = (n: number) => `R-${String(n).padStart(6, "0")}`;
const fmtDate = (iso: string) => iso.split("-").reverse().join("/");

export async function buildDonationReceiptPdf(i: DonationReceiptInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595.28, 841.89]);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const ink = rgb(0.1, 0.1, 0.1);
  const grey = rgb(0.4, 0.4, 0.4);
  const text = (t: string, x: number, y: number, size = 11, f = font, color = ink) => page.drawText(winAnsiSafe(t), { x, y, size, font: f, color });

  text(i.org.name, 56, 780, 18, bold);
  if (i.org.cuit) text(`CUIT ${i.org.cuit}`, 56, 760, 10, font, grey);
  if (i.org.address) text(i.org.address, 56, 746, 10, font, grey);

  text("RECIBO DE DONACIÓN", 56, 690, 15, bold);
  text(`N° ${formatReceiptNumber(i.receiptNumber)}`, 56, 670, 11, font, grey);
  text(`Fecha: ${fmtDate(i.date)}`, 420, 670, 11);

  text("Recibimos de:", 56, 620, 10, font, grey);
  text(i.donorName, 56, 603, 13, bold);
  if (i.donorDniCuit) text(`DNI / CUIT: ${i.donorDniCuit}`, 56, 586, 10, font, grey);

  text("La suma de:", 56, 540, 10, font, grey);
  text(formatMoney(i.amount), 56, 518, 22, bold);
  if (i.campaign) text(`Destino: ${i.campaign}`, 56, 490, 11);

  text("Donación recibida sin contraprestación. Comprobante interno de la entidad: no es una factura.", 56, 120, 9, font, grey);
  return doc.save();
}
