/**
 * ¿La falla de un envío a Graph es de CREDENCIAL (token vencido/revocado, sin permiso)?
 * Solo esas fallas marcan la integración en error. Destinatario inválido (131026), ventana de 24 h cerrada (131047),
 * 5xx y fallas de red no son de credencial: no deben marcar la integración de la ONG.
 */
export function isCredentialFailure(r: { status?: number; graphCode?: number }): boolean {
  if (r.status === 401 || r.status === 403) return true;
  return r.graphCode === 190 || r.graphCode === 10 || r.graphCode === 200;
}
