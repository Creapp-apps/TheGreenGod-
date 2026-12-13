/** Reglas de la pantalla «MCP Conexión»: leer → aceptar → autorizar, en ese orden. */
export const canAccept = (s: { opened: boolean }): boolean => s.opened;
export const canAuthorize = (s: { opened: boolean; accepted: boolean; busy: boolean }): boolean => s.opened && s.accepted && !s.busy;
