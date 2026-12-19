// «Última dispensa» de cada socio/paciente: la fecha de su último pedido que siguió su curso (no cuenta el borrador ni el rechazado).

const EXCLUIDOS = new Set(["borrador", "rechazado"]);

export function lastOrderByMember(rows: readonly { member_id: string | null; submitted_at: string | null; status: string }[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const r of rows) {
    if (!r.member_id || !r.submitted_at || EXCLUIDOS.has(r.status)) continue;
    const prev = out.get(r.member_id);
    if (!prev || r.submitted_at > prev) out.set(r.member_id, r.submitted_at);
  }
  return out;
}

export function formatDispensa(iso: string): string {
  return new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Buenos_Aires", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(iso));
}
