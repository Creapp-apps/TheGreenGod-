// Matriz de permisos de la ONG. Única fuente de verdad: páginas, acciones y menú preguntan por
// permiso ("¿puede este rol hacer X?"), no comparan roles.
export const ROLES = ["presidente", "administracion", "tesoreria", "medico", "paciente"] as const;
export type Role = (typeof ROLES)[number];

export type Permission =
  | "bandeja"
  | "socios.todos"
  | "socios.propios"
  | "socios.editar"
  | "turnos.todos"
  | "turnos.propios"
  | "horarios.todos"
  | "horarios.propios"
  | "expedientes.todos"
  | "expedientes.propios"
  | "clinica.leer"
  | "clinica.escribir"
  | "dispensario"
  | "pedidos"
  | "catalogo"
  | "finanzas"
  | "contabilidad"
  | "eliminar"
  | "medicos.ver"
  | "medicos.gestionar"
  | "ajustes"
  | "roles"
  | "dominios"
  | "marca"
  | "integraciones"
  | "soporte";

const P: Role = "presidente";
const A: Role = "administracion";
const T: Role = "tesoreria";
const M: Role = "medico";

export const PERMISSIONS: Record<Permission, readonly Role[]> = {
  bandeja: [P, A],
  "socios.todos": [P, A, T], // Tesorería: solo lectura (la edición pide socios.editar)
  "socios.propios": [M],
  "socios.editar": [P, A],
  "turnos.todos": [P, A],
  "turnos.propios": [M],
  "horarios.todos": [P, A],
  "horarios.propios": [M],
  "expedientes.todos": [P, A],
  "expedientes.propios": [M],
  // Datos de salud: el médico lee y escribe solo lo de sus pacientes; la presidencia solo lee.
  "clinica.leer": [P, M],
  "clinica.escribir": [M],
  dispensario: [P, A],
  pedidos: [P, A], // pedidos de dispensa que hacen los pacientes desde su portal
  catalogo: [P, A],
  finanzas: [P, T],
  contabilidad: [P, A, T], // módulo contable: libro, conciliación, donaciones, métricas (Administración lo usa para cobrar en sede)
  eliminar: [P],
  "medicos.ver": [P, A],
  "medicos.gestionar": [P],
  ajustes: [P],
  roles: [P],
  dominios: [P], // dominios propios de la ONG (Ajustes → Dominios)
  marca: [P], // nombre, colores y logos de la ONG (Ajustes → Marca)
  integraciones: [P], // credenciales de Meta de la ONG (Ajustes → Integraciones)
  soporte: [P], // habilitar o revocar el acceso temporal de soporte de MiONG (Ajustes → Soporte)
};

export const ROLE_LABEL: Record<Role, string> = {
  presidente: "Presidente",
  administracion: "Administración",
  tesoreria: "Tesorería",
  medico: "Médico",
  paciente: "Paciente",
};

/** Ruta a la que cae cada rol al entrar. */
export const ROLE_HOME: Record<Role, string> = {
  presidente: "/admin",
  administracion: "/admin",
  tesoreria: "/admin/finanzas",
  medico: "/admin/panel-medico",
  paciente: "/acceso-denegado",
};

/** Acepta los roles legados (`admin`, `agente`) para que el código funcione antes y después de la migración 0024. */
export function normalizeRole(raw: string | null | undefined): Role | null {
  if (raw === "admin") return "presidente";
  if (raw === "agente") return "administracion";
  return (ROLES as readonly string[]).includes(raw ?? "") ? (raw as Role) : null;
}

export function can(role: Role | null | undefined, p: Permission): boolean {
  return !!role && PERMISSIONS[p].includes(role);
}

export function canAny(role: Role | null | undefined, ps: Permission[]): boolean {
  return ps.some((p) => can(role, p));
}
