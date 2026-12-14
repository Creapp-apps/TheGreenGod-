/** `en_legajo`: persona con legajo en armado que todavía no abonó el canon; no cuenta como socio (migración 0088). */
export type MemberStatus = "activo" | "inactivo" | "en_alta" | "en_legajo";
/** Estados que entran a listados, conteos y herramientas de socios. */
export const MEMBER_STATUSES_VISIBLE = ["activo", "inactivo", "en_alta"] as const;
export const isRealMember = (status: MemberStatus): boolean => status !== "en_legajo";
export type FeePeriod = "mensual" | "anual";
export type MemberOrigin = "lead" | "directa";
