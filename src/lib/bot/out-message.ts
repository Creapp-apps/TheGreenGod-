import { fillOng, type OngTextVars } from "@/lib/brand/ong-fill";

export type OutButton = { id: string; title: string };
export type OutRow = { id: string; title: string; description?: string };
export type OutMessage = {
  body: string;
  buttons?: OutButton[];
  list?: { cta: string; rows: OutRow[] };
  link?: { label: string; url: string };
};

export function renderPlainText(m: OutMessage): string {
  const parts = [m.body];
  const opts = m.buttons ?? m.list?.rows;
  if (opts?.length) {
    parts.push(opts.map((o, i) => `${i + 1}. ${o.title}`).join("\n"));
  }
  if (m.link) parts.push(`${m.link.label}: ${m.link.url}`);
  return parts.join("\n\n");
}

export function optionIds(m: OutMessage): string[] {
  return (m.buttons ?? m.list?.rows ?? []).map((o) => o.id);
}

/** Completa los {{ong.*}} de TODOS los textos de un mensaje (cuerpo, botones, filas, enlace) con los datos de la ONG. */
export function fillOutMessage(m: OutMessage, ong: OngTextVars): OutMessage {
  const f = (t: string) => fillOng(t, ong);
  return {
    ...m,
    body: f(m.body),
    ...(m.buttons ? { buttons: m.buttons.map((b) => ({ ...b, title: f(b.title) })) } : {}),
    ...(m.list
      ? { list: { cta: f(m.list.cta), rows: m.list.rows.map((r) => ({ ...r, title: f(r.title), ...(r.description !== undefined ? { description: f(r.description) } : {}) })) } }
      : {}),
    ...(m.link ? { link: { ...m.link, label: f(m.link.label) } } : {}),
  };
}
