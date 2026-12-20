import { PDFDocument, StandardFonts, degrees, rgb, type PDFFont } from "pdf-lib";
import { winAnsiSafe } from "@/lib/asociacion/declaracion-pdf";
import type { OrgSettings } from "@/lib/org/settings";
import type { Branding } from "@/lib/brand/branding";
import { sniffImageType } from "@/lib/brand/assets";
import { isHex } from "@/lib/brand/palette";
import { sanitizeMetaText } from "@/lib/brand/sanitize";
import { LEGAL } from "@/lib/legal/legal-copy";
import { formatQuantity, formatTicketNumber, formatTotals, type Dispensation, type Unit } from "./dispensation";

export type TicketInput = {
  dispensation: Dispensation;
  org: OrgSettings;
  tz: string;
  /** Total dispensado al socio en el mes (sin anuladas, hasta esta dispensa inclusive). */
  monthTotal: Partial<Record<Unit, number>>;
  /** Marca de la ONG dueña de la dispensa (de la sesión verificada, nunca del cliente). */
  brand: Branding;
  /** Bytes PNG o JPEG del logo (fetchLogoBytes) o null: sin logo el PDF sale solo con el nombre. WebP no se incrusta. */
  logo: Uint8Array | null;
  /** Nombre de la membresía vigente del socio, si se conoce. La genética nunca figura en el comprobante. */
  membershipName?: string | null;
};

// A5 vertical. Los colores salen de la paleta de la ONG (Branding.palette, ya validada con isHex).
const W = 419.53;
const H = 595.28;
const RED = rgb(0.75, 0.1, 0.1);
/** "#rrggbb" -> rgb() de pdf-lib. Un valor inválido cae al gris oscuro (nunca lanza). */
function hexRgb(hex: string) {
  if (!isHex(hex)) return rgb(0.2, 0.2, 0.2);
  const n = parseInt(hex.slice(1), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}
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

/** Comprobante de dispensa con la identidad visual (nombre, logo y paleta) de la ONG dueña. */
export async function buildTicketPdf({ dispensation: d, org, tz, monthTotal, brand, logo: logoBytes, membershipName }: TicketInput): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const number = formatTicketNumber(d.ticket_number);
  const brandName = sanitizeMetaText(brand.displayName, 80) || "MiONG";
  pdf.setTitle(`Comprobante de dispensa N° ${number} - ${brandName}`);
  pdf.setAuthor(brandName);
  pdf.setProducer("MiONG");
  const p = brand.palette;
  const NIGHT = hexRgb(p.night);
  const NIGHT2 = hexRgb(p.primaryDark);
  const LIME = hexRgb(p.accent);
  const GREEN = hexRgb(p.primary);
  const INK = hexRgb(p.ink);
  const MUTED = hexRgb(p.muted);
  const MIST = hexRgb(p.mist);
  const LINE = hexRgb(p.line);
  const ON_NIGHT = hexRgb(p.onNight);
  const ON_NIGHT_DIM = hexRgb(p.onNightDim);
  const page = pdf.addPage([W, H]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const serif = await pdf.embedFont(StandardFonts.TimesRomanBold);
  // pdf-lib solo incrusta PNG y JPEG; cualquier otra cosa (o un logo corrupto) => PDF sin logo, nunca error.
  let logo: Awaited<ReturnType<typeof pdf.embedPng>> | null = null;
  try {
    const type = logoBytes ? sniffImageType(logoBytes) : null;
    if (logoBytes && type === "image/png") logo = await pdf.embedPng(logoBytes);
    else if (logoBytes && type === "image/jpeg") logo = await pdf.embedJpg(logoBytes);
  } catch {
    logo = null;
  }
  const t = (s: string) => winAnsiSafe(s);

  const orgName = brandName;

  // --- Encabezado ---
  const headH = 104;
  page.drawRectangle({ x: 0, y: H - headH, width: W, height: headH, color: NIGHT });
  page.drawRectangle({ x: 0, y: H - headH - 3, width: W, height: 3, color: LIME });
  const textX = logo ? MX + 82 : MX;
  if (logo) {
    page.drawCircle({ x: MX + 33, y: H - headH / 2, size: 36, color: NIGHT2, borderColor: LINE, borderWidth: 1 });
    const k = Math.min(52 / logo.width, 52 / logo.height);
    const lw = logo.width * k;
    const lh = logo.height * k;
    page.drawImage(logo, { x: MX + 33 - lw / 2, y: H - headH / 2 - lh / 2, width: lw, height: lh });
  }
  // Nombre largo: baja la fuente hasta que entre en una línea (mín. 7) y, si aun así no entra, se trunca con "…".
  const nameMaxW = logo ? 150 : 190;
  let nameText = t(orgName);
  let nameSize = 14;
  while (nameSize > 7 && serif.widthOfTextAtSize(nameText, nameSize) > nameMaxW) nameSize -= 0.5;
  while (nameText.length > 1 && serif.widthOfTextAtSize(nameText, nameSize) > nameMaxW) nameText = nameText.slice(0, -2) + "…";
  page.drawText(nameText, { x: textX, y: H - 44, size: nameSize, font: serif, color: ON_NIGHT });
  page.drawText("CLUB SOCIAL DE CULTIVO · ONG", { x: textX, y: H - 60, size: 6.5, font: bold, color: LIME });
  const tag = "COMPROBANTE DE DISPENSA";
  page.drawText(tag, { x: W - MX - bold.widthOfTextAtSize(tag, 6.5), y: H - 40, size: 6.5, font: bold, color: LIME });
  const nTxt = `N° ${number}`;
  page.drawText(nTxt, { x: W - MX - serif.widthOfTextAtSize(nTxt, 20), y: H - 64, size: 20, font: serif, color: ON_NIGHT });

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
  page.drawText("DISPENSA DE TU MEMBRESÍA", { x: MX + 16, y: y - 6, size: 6, font: bold, color: GREEN });
  page.drawText(t(membershipName?.trim() ? `Membresía ${membershipName.trim()}` : "Membresía"), { x: MX + 16, y: y - 26, size: 13, font: bold, color: INK, maxWidth: W - MX * 2 - 150 });
  page.drawText("Cantidad que corresponde a tu membresía", { x: MX + 16, y: y - 40, size: 9, font, color: MUTED });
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
  const sigY = 128;
  const half = (W - MX * 2 - 24) / 2;
  for (const [i, who] of ["Firma del socio", "Firma y aclaración — ONG"].entries()) {
    const x = MX + i * (half + 24);
    page.drawLine({ start: { x, y: sigY }, end: { x: x + half, y: sigY }, thickness: 0.7, color: INK });
    page.drawText(t(who), { x: x + (half - font.widthOfTextAtSize(who, 7.5)) / 2, y: sigY - 11, size: 7.5, font, color: MUTED });
  }

  // --- Aviso legal de la dispensa (misma fuente que el portal y la orden) ---
  wrap(t(LEGAL.dispensa), font, 6.5, W - MX * 2)
    .slice(0, 5)
    .forEach((l, i) => page.drawText(l, { x: MX, y: sigY - 28 - i * 8, size: 6.5, font, color: MUTED }));

  // --- Pie ---
  page.drawRectangle({ x: 0, y: 0, width: W, height: 44, color: NIGHT });
  page.drawText("Comprobante interno de dispensa de membresía · Conservar junto al registro de la organización.", { x: MX, y: 26, size: 6.8, font, color: ON_NIGHT_DIM });
  page.drawText(t(`${orgName} · Comprobante ${number}`), { x: MX, y: 14, size: 6.8, font: bold, color: LIME });

  // --- Anulado ---
  if (d.voided_at) {
    page.drawText("ANULADO", { x: 70, y: 250, size: 72, font: bold, color: RED, opacity: 0.22, rotate: degrees(28) });
    const why = d.void_reason ? `Anulado: ${d.void_reason}` : "Comprobante anulado";
    page.drawText(t(why), { x: MX, y: 64, size: 8, font: bold, color: RED, maxWidth: W - MX * 2 });
  }

  return pdf.save();
}
