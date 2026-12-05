import type { BusinessHours } from "@/lib/bot/hours";
import { EMPTY_ORG, type OrgSettings } from "@/lib/org/settings";
import type { CopyOverrides } from "@/lib/site-copy/copy";

// Valores iniciales de business_settings para una ONG nueva (alta desde la plataforma). Puros y SIN ningún dato de otra
// ONG: ni nombre, ni correo, ni teléfono, ni fotos de public/landing. Cada valor respeta el esquema de su módulo
// (neutral-defaults.test.ts los pasa por parseOrg, parseOverrides, parseLandingMedia y el validador de horarios).

export const NEUTRAL_KEYS = ["organization", "site_copy", "landing_media", "business_hours"] as const;
export type NeutralKey = (typeof NEUTRAL_KEYS)[number];

export type NeutralOrgInput = { legalName?: string | null; cuit?: string | null };

/** Siempre abierto: los 7 días, de 00:00 a 23:59 (el bot no admite "24:00" ni ventanas que cruzan medianoche). */
const ALWAYS_OPEN: BusinessHours = {
  tz: "America/Argentina/Buenos_Aires",
  days: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, { open: "00:00", close: "23:59" }])),
};

/**
 * Valores neutros por clave. `name` es el nombre visible de la ONG (lo que cargó la plataforma). Los textos usan
 * {{ong.name}} y no el nombre escrito, así el cambio de nombre se refleja solo.
 * `landing_media` queda vacío a propósito: no se copia ninguna foto; cada ONG sube las suyas desde el panel.
 */
export function NEUTRAL_BUSINESS_SETTINGS(name: string, org: NeutralOrgInput = {}): Record<NeutralKey, unknown> {
  const organization: OrgSettings = {
    ...EMPTY_ORG,
    legal_name: org.legalName?.trim() || null,
    display_name: name.trim() || null,
    cuit: org.cuit?.trim() || null,
  };
  const siteCopy: CopyOverrides = {
    fields: {
      "hero.headline": "Bienvenidos a {{ong.name}}.",
      "hero.subheadline": "Información, acompañamiento y turnos en un solo lugar.",
      "club.title": "Sobre {{ong.name}}",
      "club.body": "Somos una asociación civil. Te acompañamos en cada paso, con atención cercana y respaldo profesional.",
    },
    faq: null,
  };
  return {
    organization,
    site_copy: siteCopy,
    landing_media: {},
    business_hours: ALWAYS_OPEN,
  };
}
