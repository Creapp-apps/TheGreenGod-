import { PDFDocument, StandardFonts, degrees, rgb, type PDFFont } from "pdf-lib";
import { winAnsiSafe } from "@/lib/asociacion/declaracion-pdf";
import type { OrgSettings } from "@/lib/org/settings";
import { LOGO_PNG_BASE64 } from "./logo-data";
import { formatQuantity, formatTicketNumber, formatTotals, type Dispensation, type Unit } from "./dispensation";

export type TicketInput = {
  dispensation: Dispensation;
  org: OrgSettings;
  tz: string;
  /** Total dispensado al socio en el mes (sin anuladas, hasta esta dispensa inclusive). */
  monthTotal: Partial<Record<Unit, number>>;
};

// A5 vertical. Paleta de The Green God.
const W = 419.53;
const H = 595.28;
const NIGHT = rgb(0.059, 0.165, 0.118); // #0f2a1e
const NIGHT2 = rgb(0.086, 0.22, 0.165); // #16382a
const LIME = rgb(0.722, 0.949, 0.29); // #b8f24a
const GREEN = rgb(0.122, 0.353, 0.263); // #1f5a43
const INK = rgb(0.078, 0.149, 0.118);
const MUTED = rgb(0.275, 0.349, 0.31);
const MIST = rgb(0.945, 0.965, 0.953);
const LINE = rgb(0.827, 0.882, 0.847);
const RED = rgb(0.75, 0.1, 0.1);
const MX = 30;

function wrap(text: string, font: PDFFont, size: number, maxW: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const t = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(t, size) <= maxW) line = t;
    else {
      if (line) lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** Comprobante de dispensa con la identidad visual de The Green God. */
export async function buildTicketPdf({ dispensation: d, org, tz, monthTotal }: TicketInput): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const number = formatTicketNumber(d.ticket_number);
  pdf.setTitle(`Comprobante de dispensa N° ${number}`);
  pdf.setProducer("The Green God");
  const page = pdf.addPage([W, H]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const serif = await pdf.embedFont(StandardFonts.TimesRomanBold);
  const logo = await pdf.embedPng(Buffer.from(LOGO_PNG_BASE64, "base64"));
  const t = (s: string) => winAnsiSafe(s);

  const orgName = org.display_name || org.legal_name || "The Green God";

  // --- Encabezado ---
  const headH = 104;
  page.drawRectangle({ x: 0, y: H - headH, width: W, height: headH, color: NIGHT });
  page.drawRectangle({ x: 0, y: H - headH - 3, width: W, height: 3, color: LIME });
  page.drawCircle({ x: MX + 33, y: H - headH / 2, size: 36, color: NIGHT2, borderColor: rgb(0.17, 0.353, 0.26), borderWidth: 1 });
  page.drawImage(logo, { x: MX + 7, y: H - headH / 2 - 26, width: 52, height: 53 });
  page.drawText(t(orgName), { x: MX + 82, y: H - 44, size: 14, font: serif, color: rgb(0.92, 0.957, 0.925), maxWidth: 150 });
  page.drawText("CLUB SOCIAL DE CULTIVO · ONG", { x: MX + 82, y: H - 60, size: 6.5, font: bold, color: LIME });
  const tag = "COMPROBANTE DE DISPENSA";
  page.drawText(tag, { x: W - MX - bold.widthOfTextAtSize(tag, 6.5), y: H - 40, size: 6.5, font: bold, color: LIME });
  const nTxt = `N° ${number}`;
  page.drawText(nTxt, { x: W - MX - serif.widthOfTextAtSize(nTxt, 20), y: H - 64, size: 20, font: serif, color: rgb(1, 1, 1) });

  // --- Datos ---
  let y = H - headH - 30;
  const label = (s: string, yy: number) => page.drawText(t(s.toUpperCase()), { x: MX, y: yy, size: 6, font: bold, color: GREEN });
  const when = new Intl.DateTimeFormat("es-AR", { timeZone: tz, dateStyle: "full", timeStyle: "short" }).format(new Date(d.dispensed_at));

  label("Fecha y hora", y);
  page.drawText(t(when), { x: MX, y: y - 13, size: 10.5, font: bold, color: INK });
  y -= 40;

  label("Socio", y);
  page.drawText(t(d.member_name), { x: MX, y: y - 13, size: 12, font: bold, color: INK, maxWidth: W - MX * 2 });
  page.drawText(t(`DNI ${d.member_dni}`), { x: MX, y: y - 27, size: 9, font: font, color: MUTED });
  y -= 52;

  // --- Detalle ---
  const boxH = 86;
  page.drawRectangle({ x: MX, y: y - boxH + 14, width: W - MX * 2, height: boxH, color: MIST, borderColor: LINE, borderWidth: 0.8 });
  page.drawRectangle({ x: MX, y: y - boxH + 14, width: 4, height: boxH, color: LIME });
  page.drawText("DETALLE DE LA ENTREGA", { x: MX + 16, y: y - 6, size: 6, font: bold, color: GREEN });
  page.drawText(t(d.strain_name), { x: MX + 16, y: y - 26, size: 13, font: bold, color: INK, maxWidth: W - MX * 2 - 150 });
  page.drawText(t(d.product), { x: MX + 16, y: y - 40, size: 9, font, color: MUTED });
  const q = formatQuantity(Number(d.quantity), d.unit);
  page.drawText(t(q), { x: W - MX - 14 - serif.widthOfTextAtSize(q, 24), y: y - 36, size: 24, font: serif, color: GREEN });
  page.drawLine({ start: { x: MX + 16, y: y - 52 }, end: { x: W - MX - 14, y: y - 52 }, thickness: 0.6, color: LINE });
  page.drawText(t(`Acumulado del socio en el mes: ${formatTotals(monthTotal)}`), { x: MX + 16, y: y - 66, size: 8, font, color: MUTED });
  y -= boxH + 18;

  // --- ONG y observaciones ---
  const orgLines = [
    org.legal_name,
    org.cuit ? `CUIT ${org.cuit}` : null,
    org.reprocann_registration ? `Inscripción REPROCANN ${org.reprocann_registration}` : null,
    [org.legal_address, org.city, org.province].filter(Boolean).join(", ") || null,
  ].filter(Boolean) as string[];
  label("Entrega la organización", y);
  orgLines.forEach((l, i) => page.drawText(t(l), { x: MX, y: y - 13 - i * 11, size: 8.5, font, color: INK, maxWidth: W - MX * 2 }));
  y -= 13 + orgLines.length * 11 + 10;

  if (d.notes) {
    label("Observaciones", y);
    wrap(t(d.notes), font, 8.5, W - MX * 2)
      .slice(0, 4)
      .forEach((l, i) => page.drawText(l, { x: MX, y: y - 13 - i * 11, size: 8.5, font, color: INK }));
  }

  // --- Firmas ---
  const sigY = 96;
  const half = (W - MX * 2 - 24) / 2;
  for (const [i, who] of ["Firma del socio", "Firma y aclaración — ONG"].entries()) {
    const x = MX + i * (half + 24);
    page.drawLine({ start: { x, y: sigY }, end: { x: x + half, y: sigY }, thickness: 0.7, color: INK });
    page.drawText(t(who), { x: x + (half - font.widthOfTextAtSize(who, 7.5)) / 2, y: sigY - 11, size: 7.5, font, color: MUTED });
  }

  // --- Pie ---
  page.drawRectangle({ x: 0, y: 0, width: W, height: 44, color: NIGHT });
  page.drawText("Comprobante interno de entrega · Conservar junto al registro de la organización.", { x: MX, y: 26, size: 6.8, font, color: rgb(0.62, 0.753, 0.67) });
  page.drawText(t(`${orgName} · Comprobante ${number}`), { x: MX, y: 14, size: 6.8, font: bold, color: LIME });

  // --- Anulado ---
  if (d.voided_at) {
    page.drawText("ANULADO", { x: 70, y: 250, size: 72, font: bold, color: RED, opacity: 0.22, rotate: degrees(28) });
    const why = d.void_reason ? `Anulado: ${d.void_reason}` : "Comprobante anulado";
    page.drawText(t(why), { x: MX, y: 64, size: 8, font: bold, color: RED, maxWidth: W - MX * 2 });
  }

  return pdf.save();
}
