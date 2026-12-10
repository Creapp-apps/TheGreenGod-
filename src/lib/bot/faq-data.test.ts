import { describe, expect, it } from "vitest";
import type { TenantDb } from "@/lib/tenant/db";
import { loadBotFaq } from "./faq-data";

function fakeDb(settings: Record<string, unknown>, fail = false): TenantDb {
  return {
    from: (table: string) => ({
      select: () => {
        let key = "";
        const b: Record<string, unknown> = {
          eq: (_c: string, v: string) => ((key = v), b),
          order: () => b,
          limit: () => b,
          maybeSingle: async () => ({ data: key in settings ? { value: settings[key] } : null }),
          then: (res: (v: unknown) => unknown) => (fail ? Promise.reject(new Error("x")) : Promise.resolve({ data: table === "doctors" ? [] : null })).then(res),
        };
        return b;
      },
    }),
  } as unknown as TenantDb;
}

describe("loadBotFaq", () => {
  it("toma la cuota y el alta del plan de incorporación cuando la ONG no cargó la cuota a mano", async () => {
    const faq = await loadBotFaq(
      fakeDb({ incorporacion_plan: { alta_monto: 40000, expensa_monto: 60000, expensa_periodo: "mensual", alta_descontable: true } }),
    );
    const txt = (faq.costo ?? []).join("\n");
    expect(txt).toContain("Cuota de socio: $60.000 por mes");
    expect(txt).toContain("Alta de asociación: $40.000");
  });

  it("sin plan ni datos cargados no hay respuesta de costos propia", async () => {
    expect((await loadBotFaq(fakeDb({}))).costo).toBeUndefined();
  });

  it("devuelve las respuestas propias cargadas en bot_faq_extra", async () => {
    const faq = await loadBotFaq(fakeDb({ bot_faq_extra: { items: [{ titulo: "Envíos", respuesta: "Sí, enviamos." }, { titulo: "", respuesta: "x" }] } }));
    expect(faq.extras).toEqual([{ titulo: "Envíos", respuesta: "Sí, enviamos." }]);
  });

  it("sin la key o con falla al leerla no hay extras (y el resto se resuelve igual)", async () => {
    expect((await loadBotFaq(fakeDb({}))).extras).toBeUndefined();
    const db = {
      from: (table: string) => ({
        select: () => {
          let key = "";
          const b: Record<string, unknown> = {
            eq: (_c: string, v: string) => ((key = v), b),
            order: () => b,
            limit: () => b,
            maybeSingle: async () => {
              if (key === "bot_faq_extra") throw new Error("boom");
              return { data: null };
            },
            then: (res: (v: unknown) => unknown) => Promise.resolve({ data: table === "doctors" ? [] : null }).then(res),
          };
          return b;
        },
      }),
    } as unknown as TenantDb;
    const faq = await loadBotFaq(db);
    expect(faq.extras).toBeUndefined();
    expect(faq.confianza).toBeDefined();
  });
});
