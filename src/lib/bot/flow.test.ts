import { describe, expect, test } from "vitest";
import { GUIAS } from "@/lib/publico/guias";
import type { OutMessage } from "./out-message";
import { GUIDE_ROWS, guideMessage, nodeMessage, STATIC_STATES } from "./flow";
import { advance, freshSession, welcomeOutcome, type BotSession } from "./state-machine";
import { BOT_STATE_IDS, type BotStateId } from "./flow.types";

const SITE_URL = "https://ong-b.example";

const CHANNELS = ["whatsapp", "instagram", "messenger"] as const;

/** Todos los mensajes que puede emitir la parte estática del bot en el canal. */
function allMessages(channel: (typeof CHANNELS)[number]): OutMessage[] {
  const ctx = { channel, siteBase: SITE_URL };
  const msgs: OutMessage[] = [...welcomeOutcome(channel).out];
  for (const st of BOT_STATE_IDS) msgs.push(nodeMessage(st, channel)); // incluye a_corregir (lista por canal)
  for (const g of GUIAS) msgs.push(guideMessage(g.slug, SITE_URL));
  const base: BotSession = { ...freshSession() };
  const events = [
    { kind: "intent", intent: "humano" },
    { kind: "intent", intent: "no_entendido" },
    { kind: "intent", intent: "menu" },
    { kind: "text", text: "x" },
  ] as const;
  const ids = ["asociarme", "otra_consulta", "consultas", ...["asociarme", "reprocann", "costo", "tiempo", "turno", "medico", "datos"].map((t) => `tema:${t}`), "mas_temas", "inicio", "guias", "activo", "inactivo", "acepto", "no_acepto", "corregir", "volver_resumen", "grupo:telefono", ...GUIDE_ROWS.map((r) => `guia:${r.slug}`)];
  for (const st of [...STATIC_STATES, "a_resumen", "a_corregir"] as BotStateId[]) {
    for (const flujo of ["asociacion", "turno"]) {
      const sess: BotSession = { ...base, state: st, answers: { flujo } };
      for (const ev of events) msgs.push(...advance(sess, ev, ctx).out);
      for (const id of ids) msgs.push(...advance(sess, { kind: "option", optionId: id }, ctx).out);
    }
  }
  return msgs;
}

describe("flow", () => {
  test.each(CHANNELS)("barrido de límites de WhatsApp sobre todos los mensajes (%s)", (channel) => {
    const msgs = allMessages(channel);
    expect(msgs.length).toBeGreaterThan(10);
    for (const m of msgs) {
      expect(m.body.length).toBeGreaterThan(0);
      expect(m.body.length).toBeLessThanOrEqual(1024);
      if (m.buttons) {
        expect(m.buttons.length).toBeLessThanOrEqual(3);
        for (const b of m.buttons) expect(b.title.length).toBeLessThanOrEqual(20);
      }
      if (m.list) {
        expect(m.list.cta.length).toBeLessThanOrEqual(20);
        expect(m.list.rows.length).toBeLessThanOrEqual(10);
        for (const r of m.list.rows) {
          expect(r.title.length).toBeLessThanOrEqual(24);
          expect((r.description ?? "").length).toBeLessThanOrEqual(72);
        }
      }
      if (m.link) expect(m.link.label.length).toBeLessThanOrEqual(20);
    }
  });

  test("a_corregir: la lista del canal (con teléfono fuera de WhatsApp) respeta los límites", () => {
    const rows = (c: string) => nodeMessage("a_corregir", c).list!.rows.map((r) => r.id);
    expect(rows("whatsapp")).not.toContain("grupo:telefono");
    for (const c of ["instagram", "messenger"]) expect(rows(c)).toContain("grupo:telefono");
  });

  test("GUIDE_ROWS: títulos, slugs y descripción recortada con elipsis", () => {
    expect(GUIDE_ROWS.map((r) => [r.slug, r.title])).toEqual([
      ["mi-argentina", "Cuenta en Mi Argentina"],
      ["reprocann", "Alta en REPROCANN"],
      ["ley-27350", "Ley 27.350 explicada"],
      ["codigo-vinculacion", "Código de vinculación"],
      ["domicilio-cultivo", "Domicilio de cultivo"],
    ]);
    for (const r of GUIDE_ROWS) {
      const short = GUIAS.find((g) => g.slug === r.slug)!.short;
      expect(r.description.length).toBeLessThanOrEqual(72);
      if (short.length > 72) {
        expect(r.description.endsWith("…")).toBe(true);
        expect(short.startsWith(r.description.slice(0, -1))).toBe(true);
      } else {
        expect(r.description).toBe(short);
      }
    }
  });

  test("guideMessage: título + short + link a la guía", () => {
    for (const g of GUIAS) {
      const m = guideMessage(g.slug, SITE_URL);
      expect(m.body).toContain(g.title);
      expect(m.body).toContain(g.short);
      expect(m.link).toEqual({ label: "Leer guía", url: `${SITE_URL}/guias/${g.slug}` });
    }
  });

  test("estados t_* sin nodo propio caen al mensaje del menú", () => {
    expect(nodeMessage("t_medico", "whatsapp")).toEqual(nodeMessage("menu", "whatsapp"));
  });
});
