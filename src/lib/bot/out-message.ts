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
