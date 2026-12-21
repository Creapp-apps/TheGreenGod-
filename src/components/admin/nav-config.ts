import { can, canAny, ROLE_HOME, type Permission, type Role } from "@/lib/auth/permissions";
import type { NavGroup, NavItem } from "@/components/admin/sidebar-nav";

type Rule = Permission | Permission[] | ((role: Role) => boolean);

function allowed(role: Role, rule: Rule): boolean {
  if (typeof rule === "function") return rule(role);
  return Array.isArray(rule) ? canAny(role, rule) : can(role, rule);
}

type Entry = { rule: Rule; item: NavItem };
type Section = { label: string; entries: Entry[] };

const SECTIONS: Section[] = [
  {
    label: "General",
    // El Panorama completo es de Presidente y Administración; el resto aterriza en su pantalla (ROLE_HOME).
    entries: [{ rule: (r) => ROLE_HOME[r] === "/admin", item: { href: "/admin", label: "Panorama", icon: "panorama" } }],
  },
  {
    label: "Atención",
    entries: [
      { rule: "clinica.escribir", item: { href: "/admin/panel-medico", label: "Mi panel", icon: "panorama" } },
      { rule: "bandeja", item: { href: "/admin/leads", label: "Bandeja", icon: "bandeja", badge: "bandeja" } },
      { rule: ["turnos.todos", "turnos.propios"], item: { href: "/admin/turnos", label: "Turnos", icon: "turnos", badge: "turnos" } },
      { rule: "horarios.propios", item: { href: "/admin/mis-horarios", label: "Mis horarios", icon: "medicos" } },
      { rule: "clinica.escribir", item: { href: "/admin/plantillas", label: "Plantillas", icon: "plantillas" } },
      { rule: "clinica.escribir", item: { href: "/admin/configuracion", label: "Configuración", icon: "configuracion", badge: "configuracion" } },
      // Médicos ya no tiene ítem propio: se crean desde Ajustes → Roles de la ONG (rol Médico).
    ],
  },
  {
    label: "Club",
    entries: [
      // Tesorería no usa fichas de socios: su espacio es Finanzas y Contable (no sumar opciones al menú).
      { rule: (r) => r !== "tesoreria" && canAny(r, ["socios.todos", "socios.propios"]), item: { href: "/admin/socios", label: "Socios", icon: "socios" } },
      { rule: (r) => r !== "tesoreria" && canAny(r, ["socios.todos", "socios.propios"]), item: { href: "/admin/pacientes", label: "Pacientes", icon: "pacientes" } },
      { rule: "socios.editar", item: { href: "/admin/incorporacion", label: "Incorporación", icon: "incorporacion", badge: "incorporacion" } },
      { rule: "pedidos", item: { href: "/admin/pedidos", label: "Pedidos", icon: "pedidos", badge: "pedidos" } },
      { rule: "catalogo", item: { href: "/admin/catalogo", label: "Catálogo", icon: "catalogo" } },
    ],
  },
  {
    label: "Finanzas",
    entries: [
      { rule: "finanzas", item: { href: "/admin/finanzas", label: "Caja", icon: "caja" } },
      { rule: "finanzas", item: { href: "/admin/finanzas/cuotas", label: "Cuotas", icon: "cuotas" } },
    ],
  },
  {
    label: "Contable",
    entries: [
      { rule: "contabilidad", item: { href: "/admin/contable", label: "Resumen", icon: "panorama" } },
      { rule: "contabilidad", item: { href: "/admin/contable/donaciones", label: "Donaciones", icon: "pedidos" } },
      { rule: "contabilidad", item: { href: "/admin/contable/subdiario", label: "Subdiario de ventas", icon: "compras" } },
      { rule: "contabilidad", item: { href: "/admin/contable/mapa", label: "Mapa de pedidos", icon: "pedidos" } },
      { rule: "finanzas", item: { href: "/admin/contable/conciliacion", label: "Conciliación", icon: "cuotas" } },
      { rule: "contabilidad", item: { href: "/admin/contable/cuentas", label: "Cuentas", icon: "caja" } },
    ],
  },
  {
    label: "Sistema",
    entries: [
      { rule: "ajustes", item: { href: "/admin/ajustes", label: "Ajustes", icon: "ajustes", badge: "ajustes" } },
      // Los avisos son por persona y por dispositivo: lo ve todo el staff (también en Ajustes → Notificaciones, para Presidencia).
      { rule: (r) => r !== "paciente", item: { href: "/admin/notificaciones", label: "Notificaciones", icon: "notificaciones" } },
      // Conexión de asistentes (MCP): cada persona conecta y revoca la suya; Presidencia además lo activa y ve todas.
      { rule: (r) => r !== "paciente", item: { href: "/admin/mcp", label: "MCP", icon: "mcp" } },
    ],
  },
];

/** Menú lateral del rol: solo las secciones e ítems que puede usar. */
export function navFor(role: Role): NavGroup[] {
  return SECTIONS.map((s) => ({
    label: s.label,
    items: s.entries.filter((e) => allowed(role, e.rule)).map((e) => e.item),
  })).filter((g) => g.items.length > 0);
}

export const navHrefs = (role: Role): string[] => navFor(role).flatMap((g) => g.items.map((i) => i.href));

type Counts = { bandeja: number; turnos: number; expedientes: number; ajustes: number; configuracion?: number; incorporacion?: number; pedidos?: number };

/** Contadores del menú que el rol puede ver (los demás van en 0). */
export function visibleCounts(role: Role, c: Counts): Counts {
  return {
    bandeja: can(role, "bandeja") ? c.bandeja : 0,
    turnos: can(role, "turnos.todos") || can(role, "turnos.propios") ? c.turnos : 0,
    expedientes: can(role, "expedientes.todos") ? c.expedientes : 0,
    ajustes: can(role, "ajustes") ? c.ajustes : 0,
    configuracion: can(role, "clinica.escribir") ? (c.configuracion ?? 0) : 0,
    incorporacion: can(role, "socios.editar") ? (c.incorporacion ?? 0) : 0,
    pedidos: can(role, "pedidos") ? (c.pedidos ?? 0) : 0,
  };
}
