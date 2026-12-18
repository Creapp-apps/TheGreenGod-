/**
 * ¿El pedido viene de un celular o tablet? En el celular el panel NO cierra la sesión por inactividad: ese cierre desactiva las
 * notificaciones. Sin datos del dispositivo no se asume celular (se conserva el cierre por inactividad).
 */
export function isMobileRequest(headers: Pick<Headers, "get">): boolean {
  if (headers.get("sec-ch-ua-mobile") === "?1") return true;
  return /iPhone|iPad|iPod|Android|Mobile/i.test(headers.get("user-agent") ?? "");
}
