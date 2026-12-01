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
