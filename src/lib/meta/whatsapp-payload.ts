import type { OutMessage } from "../bot/out-message";

function max(label: string, value: string, limit: number) {
  if (value.length > limit) {
    throw new Error(`${label} excede ${limit} caracteres (${value.length})`);
  }
}

export function buildWhatsAppPayload(
  to: string,
  m: OutMessage,
): Record<string, unknown> {
  const kinds = [m.buttons?.length, m.list, m.link].filter(Boolean).length;
  if (kinds > 1) {
    throw new Error("buttons, list y link no se pueden combinar");
  }
  const interactive = Boolean(m.buttons?.length || m.list || m.link);
  max("body", m.body, interactive ? 1024 : 4096);
  const base = { messaging_product: "whatsapp", to };

  if (m.buttons?.length) {
    if (m.buttons.length > 3) throw new Error("máximo 3 botones");
    m.buttons.forEach((b) => max("título de botón", b.title, 20));
    return {
      ...base,
      type: "interactive",
      interactive: {
        type: "button",
        body: { text: m.body },
        action: {
          buttons: m.buttons.map((b) => ({
            type: "reply",
            reply: { id: b.id, title: b.title },
          })),
        },
      },
    };
  }

  if (m.list) {
    if (m.list.rows.length > 10) throw new Error("máximo 10 filas");
    max("cta de lista", m.list.cta, 20);
    m.list.rows.forEach((r) => {
      max("título de fila", r.title, 24);
      if (r.description) max("descripción de fila", r.description, 72);
    });
    return {
      ...base,
      type: "interactive",
      interactive: {
        type: "list",
        body: { text: m.body },
        action: {
          button: m.list.cta,
          sections: [
            {
              rows: m.list.rows.map((r) => ({
                id: r.id,
                title: r.title,
                ...(r.description ? { description: r.description } : {}),
              })),
            },
          ],
        },
      },
    };
  }

  if (m.link) {
    max("label de enlace", m.link.label, 20);
    return {
      ...base,
      type: "interactive",
      interactive: {
        type: "cta_url",
        body: { text: m.body },
        action: {
          name: "cta_url",
          parameters: { display_text: m.link.label, url: m.link.url },
        },
      },
    };
  }

  return { ...base, type: "text", text: { body: m.body } };
}
