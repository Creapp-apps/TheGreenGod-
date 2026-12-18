import { beforeEach, describe, expect, test, vi } from "vitest";

const st = vi.hoisted(() => ({
  firma: null as Record<string, unknown> | null,
  lead: { dni: "30.111.222" } as Record<string, unknown> | null,
  perms: [] as string[],
  filters: [] as [string, string, unknown][],
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/roles", () => ({
  requirePermission: async (p: string) => {
    st.perms.push(p);
    return { tenantId: "11111111-1111-4111-8111-111111111111" };
  },
}));
vi.mock("@/lib/tenant/db", () => ({
  getTenantDb: () => ({
    from: (table: string) => {
      const b: Record<string, unknown> = {};
      b.select = () => b;
      b.eq = (k: string, v: unknown) => {
        st.filters.push([table, k, v]);
        return b;
      };
      b.maybeSingle = async () => ({ data: table === "lead_firmas" ? st.firma : st.lead, error: null });
      return b;
    },
  }),
}));
vi.mock("@/lib/brand/branding", () => ({ getBrandingForDocument: async () => ({ displayName: "ONG de Prueba" }) }));

import { GET } from "./route";
import { buildSolicitudAlta, saPlainText } from "@/lib/asociacion/solicitud-alta";
import { EMPTY_ORG } from "@/lib/org/settings";

const L1 = "33333333-3333-4333-8333-333333333331";
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==";
const call = (id = L1, qs = "") => GET(new Request(`http://x/admin/leads/${id}/solicitud${qs}`), { params: Promise.resolve({ id }) });
function texto() {
  const r = buildSolicitudAlta({ nombre: "Ana", apellido: "Prueba", dni: "30111222", domicilio: "x", localidad: "y", provincia: "Buenos Aires", medico_tratante: "", medico_matricula: "", diagnostico: "", codigo_vinculacion: "ABC123" }, { ...EMPTY_ORG, legal_name: "ONG de Prueba", cuit: "20-1-6" }, new Date("2026-12-18T15:00:00Z"));
  if (!r.ok) throw new Error("x");
  return saPlainText(r.doc);
}

beforeEach(() => {
  st.perms = [];
  st.filters = [];
  st.lead = { dni: "30.111.222" };
  st.firma = { texto: texto(), firma: PNG, firmada_at: "2026-12-18T15:00:00Z", version: "2026-12-18", hash: "ab".repeat(32) };
});

describe("GET /admin/leads/:id/solicitud", () => {
  test("PDF inline de la solicitud firmada, con el permiso de la bandeja y filtrando por lead y tipo", async () => {
    const res = await call();
    expect(res.status).toBe(200);
    expect(st.perms).toEqual(["bandeja"]);
    expect(res.headers.get("Content-Type")).toBe("application/pdf");
    expect(res.headers.get("Content-Disposition")).toBe('inline; filename="solicitud-membresia-30111222.pdf"');
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    expect(Buffer.from(await res.arrayBuffer()).subarray(0, 5).toString()).toBe("%PDF-");
    expect(st.filters).toContainEqual(["lead_firmas", "lead_id", L1]);
    expect(st.filters).toContainEqual(["lead_firmas", "kind", "solicitud_alta"]);
  });
  test("?descargar=1 baja el archivo", async () => {
    expect((await call(L1, "?descargar=1")).headers.get("Content-Disposition")).toMatch(/^attachment;/);
  });
  test("sin solicitud firmada: 404", async () => {
    st.firma = null;
    expect((await call()).status).toBe(404);
  });
  test("id que no es un UUID: 404 sin tocar la base", async () => {
    expect((await call("../etc")).status).toBe(404);
    expect(st.filters).toHaveLength(0);
  });
  test("firma guardada ilegible: 422 sin armar el PDF", async () => {
    st.firma = { ...st.firma, firma: "data:image/png;base64,AAAA" };
    expect((await call()).status).toBe(422);
  });
});
