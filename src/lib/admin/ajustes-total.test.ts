import { describe, expect, test } from "vitest";
import { sumAjustesPending } from "./ajustes-total";
import { countMissingBotFaq, EMPTY_BOT_FAQ } from "@/lib/bot/faq-config";
import { countMissingPlan, DEFAULT_PLAN } from "@/lib/incorporacion/plan";

describe("sumAjustesPending", () => {
  test("el total suma documentos, marca y respuestas automáticas", () => {
    expect(sumAjustesPending(13, 4)).toEqual({ docs: 13, brand: 4, bot: 0, incorporacion: 0, total: 17 });
    expect(sumAjustesPending(1, 2, 4, 2).total).toBe(9);
  });
  test("sin pendientes", () => {
    expect(sumAjustesPending(0, 0).total).toBe(0);
  });
});

describe("pendientes de respuestas automáticas", () => {
  test("bot: faltan los 4 obligatorios; «otros valores» no cuenta", () => {
    expect(countMissingBotFaq(EMPTY_BOT_FAQ)).toBe(4);
    expect(countMissingBotFaq({ ...EMPTY_BOT_FAQ, valores: "promo" })).toBe(4);
    expect(countMissingBotFaq({ consulta: "$1", gestion: "$2", cuota: "$3", valores: "", confianza: "Somos…" })).toBe(0);
    expect(countMissingBotFaq({ ...EMPTY_BOT_FAQ, consulta: "  " })).toBe(4);
  });
  test("incorporación: alta y expensa", () => {
    expect(countMissingPlan(DEFAULT_PLAN)).toBe(2);
    expect(countMissingPlan({ ...DEFAULT_PLAN, alta_monto: 40000 })).toBe(1);
    expect(countMissingPlan({ ...DEFAULT_PLAN, alta_monto: 40000, expensa_monto: 60000 })).toBe(0);
  });
});
