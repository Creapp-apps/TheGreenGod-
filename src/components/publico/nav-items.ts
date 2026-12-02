export type NavItem = { href: string; label: string };

// Navegación del sitio público. El wizard /tramitar-reprocann fue retirado
// a favor del funnel /asociarme (ver spec 5.6b).
export const NAV: NavItem[] = [
  { href: "/", label: "Inicio" },
  { href: "/guias", label: "Guías" },
  { href: "/catalogo", label: "Catálogo" },
  { href: "/turnos", label: "Turnos" },
  { href: "/#contacto", label: "Contacto" },
];

export const HEADER_CTA: NavItem = { href: "/asociarme", label: "Asociarme" };

/** Menú con las etiquetas que la ONG definió en Ajustes → Textos del sitio. */
export function navFromCopy(c: Record<string, string>): { nav: NavItem[]; cta: NavItem } {
  const labels = ["nav.home", "nav.guides", "nav.catalog", "nav.appointments", "nav.contact"];
  return {
    nav: NAV.map((i, k) => ({ ...i, label: c[labels[k]] || i.label })),
    cta: { ...HEADER_CTA, label: c["nav.cta"] || HEADER_CTA.label },
  };
}
