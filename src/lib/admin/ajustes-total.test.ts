import { describe, expect, test } from "vitest";
import { sumAjustesPending } from "./ajustes-total";
import { countMissingBotFaq, EMPTY_BOT_FAQ } from "@/lib/bot/faq-config";
import { countMissingOrg, EMPTY_ORG } from "@/lib/org/settings";
import { countMissingPlan, DEFAULT_PLAN } from "@/lib/incorporacion/plan";

describe("sumAjustesPending", () => {
  test("el total suma documentos, marca y respuestas automáticas", () => {
    expect(sumAjustesPending(13, 4)).toEqual({ docs: 13, brand: 4, bot: 0, incorporacion: 0, legal: 0, contacto: 0, planes: 0, total: 17 });
    expect(sumAjustesPending(1, 2, { bot: 4, incorporacion: 2, legal: 3, contacto: 5 }).total).toBe(17);
    expect(sumAjustesPending(0, 0, { planes: 4 }).total).toBe(4);
  });
  test("sin pendientes", () => {
    expect(sumAjustesPending(0, 0).total).toBe(0);
  });
});

describe("pendientes de respuestas automáticas", () => {
  test("bot: faltan los 3 obligatorios (consulta, gestión y cuota); «otros valores» no cuenta", () => {
    expect(countMissingBotFaq(EMPTY_BOT_FAQ)).toBe(3);
    expect(countMissingBotFaq({ ...EMPTY_BOT_FAQ, valores: "promo" })).toBe(3);
    expect(countMissingBotFaq({ gestion_cobra: true, consulta: "$1", gestion: "$2", cuota: "$3", valores: "", confianza: "" })).toBe(0);
    expect(countMissingBotFaq({ ...EMPTY_BOT_FAQ, consulta: "  " })).toBe(3);
  });
  test("datos legales y contacto: obligatorios por sección", () => {
    expect(countMissingOrg(EMPTY_ORG, "legal")).toBe(4);
    expect(countMissingOrg(EMPTY_ORG, "contacto")).toBe(5);
    expect(countMissingOrg({ ...EMPTY_ORG, legal_name: "X", cuit: "20-12345678-5" }, "legal")).toBe(3);
    const full = { ...EMPTY_ORG, legal_name: "X", cuit: "20-12345678-6", reprocann_registration: "R", cultivo_address: "c", legal_address: "a", city: "c", province: "p", contact_email: "a@b.com", contact_phone: "1" };
    expect(countMissingOrg(full, "legal") + countMissingOrg(full, "contacto")).toBe(0);
  });
  test("incorporación: alta y expensa", () => {
    expect(countMissingPlan(DEFAULT_PLAN)).toBe(2);
    expect(countMissingPlan({ ...DEFAULT_PLAN, alta_monto: 40000 })).toBe(1);
    expect(countMissingPlan({ ...DEFAULT_PLAN, alta_monto: 40000, expensa_monto: 60000 })).toBe(0);
  });
});
