import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import { winAnsiSafe } from "@/lib/asociacion/declaracion-pdf";
import type { Branding } from "@/lib/brand/branding";
import { sniffImageType } from "@/lib/brand/assets";
import { isHex } from "@/lib/brand/palette";
import { sanitizeMetaText } from "@/lib/brand/sanitize";
import type { OrgSettings } from "@/lib/org/settings";
import { LEGAL } from "@/lib/legal/legal-copy";
import type { LegalLogos } from "@/lib/legal/logos";
import { formatGrams, formatMoney, formatOrderNumber } from "./orders";

export type OrderPdfInput = {
  number: number;
  createdAt: string;
  tz: string;
  patient: { name: string; dni: string };
  /** Solo se usa para deducir la cobertura si el pedido no trae el plan (pedidos viejos). Nunca se imprime la genética ni un precio por gramo. */
  lines: { name: string; quantity: number; unitPrice: number; subtotal: number }[];
  total: number;
  /** Membresía contratada: el documento es un aporte de membresía, nunca la venta de un producto. */
  plan?: { nombre: string; gramos: number } | null;
  org: OrgSettings;
  brand: Branding;
  logo: Uint8Array | null;
  /** Logos oficiales REPROCANN y Ministerio de Salud (en tinta oscura, van sobre franja clara). */
  legalLogos?: LegalLogos;
};

// A4 vertical con la identidad de la ONG (nombre, logo y paleta ya validados).
const W = 595.28;
const H = 841.89;
const MX = 44;
const hexRgb = (hex: string) => {
  if (!isHex(hex)) return rgb(0.2, 0.2, 0.2);
  const n = parseInt(hex.slice(1), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
};

function fit(text: string, font: PDFFont, size: number, maxW: number): string {
  let t = text;
  while (t.length > 1 && font.widthOfTextAtSize(t, size) > maxW) t = `${t.slice(0, -2)}…`;
  return t;
}

/** Comprobante de aporte de membresía: el socio aporta la cuota de su membresía y recibe la cobertura que le corresponde. No detalla genéticas ni precio por gramo. Se presenta al retirar. */
export async function buildOrderPdf(i: OrderPdfInput): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const number = formatOrderNumber(i.number);
  const name = sanitizeMetaText(i.brand.displayName, 80) || "MiONG";
  pdf.setTitle(`Comprobante de aporte de membresía ${number} - ${name}`);
  pdf.setAuthor(name);
  pdf.setProducer("MiONG");
  const p = i.brand.palette;
  const NIGHT = hexRgb(p.night), LIME = hexRgb(p.accent), GREEN = hexRgb(p.primary), INK = hexRgb(p.ink), MUTED = hexRgb(p.muted), MIST = hexRgb(p.mist), LINE = hexRgb(p.line), ON = hexRgb(p.onNight);
  const page = pdf.addPage([W, H]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const serif = await pdf.embedFont(StandardFonts.TimesRomanBold);
  const t = (s: string) => winAnsiSafe(s);
  let logo: Awaited<ReturnType<typeof pdf.embedPng>> | null = null;
  try {
    const type = i.logo ? sniffImageType(i.logo) : null;
    if (i.logo && type === "image/png") logo = await pdf.embedPng(i.logo);
    else if (i.logo && type === "image/jpeg") logo = await pdf.embedJpg(i.logo);
  } catch {
    logo = null;
  }

  const headH = 110;
  page.drawRectangle({ x: 0, y: H - headH, width: W, height: headH, color: NIGHT });
  page.drawRectangle({ x: 0, y: H - headH - 3, width: W, height: 3, color: LIME });
  let tx = MX;
  if (logo) {
    const k = Math.min(60 / logo.width, 60 / logo.height);
    page.drawImage(logo, { x: MX, y: H - headH / 2 - (logo.height * k) / 2, width: logo.width * k, height: logo.height * k });
    tx = MX + 76;
  }
  page.drawText(fit(t(name), serif, 18, 270), { x: tx, y: H - 52, size: 18, font: serif, color: ON });
  page.drawText("APORTE DE MEMBRESÍA", { x: tx, y: H - 70, size: 8, font: bold, color: LIME });
  const nTxt = `N° ${number}`;
  page.drawText(nTxt, { x: W - MX - serif.widthOfTextAtSize(nTxt, 24), y: H - 62, size: 24, font: serif, color: ON });

  // Franja del marco legal: logos oficiales en tinta oscura + leyenda del sello.
  const bandH = 46;
  const bandY = H - headH - 3 - bandH;
  page.drawRectangle({ x: 0, y: bandY, width: W, height: bandH, color: MIST });
  page.drawLine({ start: { x: 0, y: bandY }, end: { x: W, y: bandY }, thickness: 0.6, color: LINE });
  let lx = MX;
  for (const [bytes, maxH] of [[i.legalLogos?.reprocann, 22], [i.legalLogos?.salud, 26]] as const) {
    if (!bytes) continue;
    try {
      const img = await pdf.embedPng(bytes);
      const k = maxH / img.height;
      page.drawImage(img, { x: lx, y: bandY + (bandH - img.height * k) / 2, width: img.width * k, height: img.height * k });
      lx += img.width * k + 16;
    } catch {
      /* logo ilegible: el PDF sale igual */
    }
  }
  const selloTxt = t(LEGAL.sello);
  const selloW = W - MX - lx;
  if (selloW > 120) page.drawText(selloTxt, { x: lx, y: bandY + bandH / 2 - 3, size: 7.5, font: bold, color: INK, maxWidth: selloW, lineHeight: 9 });

  let y = bandY - 34;
  const label = (s: string, yy: number) => page.drawText(t(s.toUpperCase()), { x: MX, y: yy, size: 7, font: bold, color: GREEN });
  const when = new Intl.DateTimeFormat("es-AR", { timeZone: i.tz, dateStyle: "full", timeStyle: "short" }).format(new Date(i.createdAt));
  label("Fecha", y);
  page.drawText(t(when), { x: MX, y: y - 14, size: 11, font: bold, color: INK });
  y -= 44;
  label("Socio", y);
  page.drawText(t(i.patient.name), { x: MX, y: y - 15, size: 14, font: bold, color: INK, maxWidth: W - MX * 2 });
  page.drawText(t(`DNI ${i.patient.dni}`), { x: MX, y: y - 30, size: 10, font, color: MUTED });
  y -= 62;

  // Un solo concepto: la membresía y su cobertura mensual. La genética no figura (no se compra un producto).
  const gramos = i.plan?.gramos && i.plan.gramos > 0 ? i.plan.gramos : Math.round(i.lines.reduce((a, l) => a + l.quantity, 0) * 100) / 100;
  const concepto = i.plan?.nombre ? `Membresía ${i.plan.nombre}` : "Membresía";
  const cols = { q: W - MX - 250, s: W - MX };
  page.drawRectangle({ x: MX, y: y - 6, width: W - MX * 2, height: 22, color: MIST, borderColor: LINE, borderWidth: 0.6 });
  page.drawText("CONCEPTO", { x: MX + 8, y: y + 1, size: 7, font: bold, color: GREEN });
  page.drawText("COBERTURA MENSUAL", { x: cols.q, y: y + 1, size: 7, font: bold, color: GREEN });
  page.drawText("APORTE", { x: cols.s - bold.widthOfTextAtSize("APORTE", 7) - 8, y: y + 1, size: 7, font: bold, color: GREEN });
  y -= 26;
  page.drawText(fit(t(concepto), bold, 11, cols.q - MX - 20), { x: MX + 8, y, size: 11, font: bold, color: INK });
  page.drawText(t(`${formatGrams(gramos)} por mes`), { x: cols.q, y, size: 11, font, color: INK });
  const cuota = t(formatMoney(i.total));
  page.drawText(cuota, { x: cols.s - font.widthOfTextAtSize(cuota, 11) - 8, y, size: 11, font: bold, color: INK });
  page.drawLine({ start: { x: MX, y: y - 8 }, end: { x: W - MX, y: y - 8 }, thickness: 0.4, color: LINE });
  y -= 26;
  page.drawText(t("Aporte de socio a la asociación civil por su membresía. No corresponde a la compra de un producto."), { x: MX + 8, y, size: 8, font, color: MUTED, maxWidth: W - MX * 2 - 16 });
  y -= 48;
  const total = t(formatMoney(i.total));
  page.drawRectangle({ x: W - MX - 230, y: y - 18, width: 230, height: 42, color: MIST, borderColor: LINE, borderWidth: 0.6 });
  page.drawRectangle({ x: W - MX - 230, y: y - 18, width: 4, height: 42, color: LIME });
  page.drawText(t(i.plan?.nombre ? `APORTE DE MEMBRESÍA ${i.plan.nombre}`.toUpperCase() : "APORTE DE MEMBRESÍA"), { x: W - MX - 214, y: y + 8, size: 7, font: bold, color: GREEN });
  page.drawText(total, { x: W - MX - 12 - serif.widthOfTextAtSize(total, 20), y: y - 10, size: 20, font: serif, color: GREEN });
  y -= 56;

  const pay = [i.org.pago_alias && `Alias: ${i.org.pago_alias}`, i.org.pago_cbu && `CBU/CVU: ${i.org.pago_cbu}`, i.org.pago_titular && `Titular: ${i.org.pago_titular}`].filter(Boolean) as string[];
  if (pay.length) {
    label("Datos para el aporte", y);
    pay.forEach((l, n) => page.drawText(t(l), { x: MX, y: y - 15 - n * 13, size: 10, font, color: INK }));
    y -= 20 + pay.length * 13;
  }
  const org = [i.org.legal_name, i.org.cuit && `CUIT ${i.org.cuit}`, i.org.reprocann_registration && `Inscripción REPROCANN ${i.org.reprocann_registration}`].filter(Boolean) as string[];
  label("Organización", y);
  org.forEach((l, n) => page.drawText(t(l), { x: MX, y: y - 15 - n * 12, size: 9, font, color: INK, maxWidth: W - MX * 2 }));

  // Aviso nominal (nivel 5): uso exclusivamente medicinal, destinado solo a la persona registrada.
  const wrap = (s: string, f: PDFFont, size: number, maxW: number): string[] => {
    const out: string[] = [];
    let cur = "";
    for (const w of s.split(" ")) {
      const next = cur ? `${cur} ${w}` : w;
      if (f.widthOfTextAtSize(next, size) > maxW && cur) { out.push(cur); cur = w; } else cur = next;
    }
    return cur ? [...out, cur] : out;
  };
  const legal = LEGAL.comprobante({ nombre: i.patient.name, dni: i.patient.dni });
  const inner = W - MX * 2 - 24;
  const legalLines = [
    ...wrap(t(legal[0]), bold, 8.5, inner).map((x) => ({ x, f: bold, c: GREEN })),
    ...wrap(t(legal[1]), bold, 8.5, inner).map((x) => ({ x, f: bold, c: INK })),
    ...legal.slice(2).flatMap((s) => wrap(t(s), font, 8.5, inner)).map((x) => ({ x, f: font, c: INK })),
  ];
  const boxH = legalLines.length * 11 + 18;
  const boxY = 48 + 14;
  page.drawRectangle({ x: MX, y: boxY, width: W - MX * 2, height: boxH, color: MIST, borderColor: GREEN, borderWidth: 0.8 });
  legalLines.forEach((l, n) => page.drawText(l.x, { x: MX + 12, y: boxY + boxH - 16 - n * 11, size: 8.5, font: l.f, color: l.c }));

  page.drawRectangle({ x: 0, y: 0, width: W, height: 48, color: NIGHT });
  page.drawText(t("Generado desde el portal del socio. La dispensa de tu membresía se entrega una vez acreditado el aporte."), { x: MX, y: 28, size: 8, font, color: hexRgb(p.onNightDim) });
  page.drawText(t(`${name} · Aporte ${number}`), { x: MX, y: 15, size: 8, font: bold, color: LIME });
  return pdf.save();
}
