import { describe, expect, test, vi } from "vitest";
import { sendMessageForTenant } from "@/lib/meta/send-for-tenant";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/meta/send-for-tenant", () => ({ sendMessageForTenant: vi.fn() }));
vi.mock("@/lib/brand/ong-text", async (orig) => ({
  ...(await orig<object>()),
  getOngTextVars: async () => ({ name: "ONG B", legalName: null, email: null, phone: null, address: null }),
}));
vi.mock("@/lib/meta/inbox", () => ({ recordOutbound: vi.fn() }));

import { enviarConfirmacionFirma, type ConfirmacionDeps } from "./confirmacion";
import { COPY } from "@/lib/bot/copy";
import { fillOng } from "@/lib/brand/ong-fill";

const NOW = new Date("2026-12-01T12:00:00Z");
const hAgo = (h: number) => new Date(NOW.getTime() - h * 3600_000).toISOString();
const dbWith = (conv: unknown) =>
  ({
    tenantId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: conv, error: null }) }) }) }),
  }) as unknown as Parameters<typeof enviarConfirmacionFirma>[0];
const mk = (send?: ConfirmacionDeps["send"]) => {
  const d = {
    send: vi.fn(send ?? (async () => ({ ok: true, messageId: "wamid.1" }))),
    record: vi.fn(async () => {}),
    now: () => NOW,
  };
  return d;
};
const wa = (h: number) => ({ channel: "whatsapp", external_id: "5491155550000", last_inbound_at: hAgo(h) });

describe("enviarConfirmacionFirma", () => {
  test("WhatsApp con inbound reciente: un envío y un registro", async () => {
    const d = mk();
    expect(await enviarConfirmacionFirma(dbWith(wa(2)), "c1", d)).toBe("sent");
    expect(d.send).toHaveBeenCalledTimes(1);
    expect(d.send.mock.calls[0][0]).toBe("whatsapp");
    expect(d.send.mock.calls[0][2].body).toBe(
      fillOng(COPY.asoc.firmaConfirmada, { name: "ONG B", legalName: null, email: null, phone: null, address: null }),
    );
    expect(d.send.mock.calls[0][2].body).toContain("ONG B");
    expect(d.send.mock.calls[0][2].body).not.toMatch(/The Green God|\{\{/);
    expect(d.record).toHaveBeenCalledTimes(1);
  });
  test("inbound de hace 25 h: no envía", async () => {
    const d = mk();
    expect(await enviarConfirmacionFirma(dbWith(wa(25)), "c1", d)).toBe("skipped");
    expect(d.send).not.toHaveBeenCalled();
  });
  test("canal no WhatsApp o sin conversación: no envía", async () => {
    const d = mk();
    expect(await enviarConfirmacionFirma(dbWith({ ...wa(1), channel: "instagram" }), "c1", d)).toBe("skipped");
    expect(await enviarConfirmacionFirma(dbWith(null), "c1", d)).toBe("skipped");
    expect(d.send).not.toHaveBeenCalled();
  });
  test("falla el envío o lanza: no propaga y loguea solo texto genérico", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const d1 = mk(async () => ({ ok: false }));
    expect(await enviarConfirmacionFirma(dbWith(wa(1)), "c1", d1)).toBe("failed");
    expect(d1.record).not.toHaveBeenCalled();
    const d2 = mk(async () => { throw new Error("5491155550000 boom"); });
    expect(await enviarConfirmacionFirma(dbWith(wa(1)), "c1", d2)).toBe("failed");
    const logged = JSON.stringify(spy.mock.calls);
    expect(logged).not.toMatch(/5491155550000|c1|boom/);
    spy.mockRestore();
  });
  test("last_inbound_at nulo o ausente: no envía", async () => {
    const d = mk();
    expect(await enviarConfirmacionFirma(dbWith({ ...wa(1), last_inbound_at: null }), "c1", d)).toBe("skipped");
    expect(await enviarConfirmacionFirma(dbWith({ channel: "whatsapp", external_id: "x" }), "c1", d)).toBe("skipped");
    expect(d.send).not.toHaveBeenCalled();
  });
  test("recordOutbound lanza: se traga el error con log genérico", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const d = mk();
    d.record.mockRejectedValue(new Error("5491155550000 db boom"));
    expect(await enviarConfirmacionFirma(dbWith(wa(1)), "c1", d)).toBe("failed");
    expect(spy.mock.calls).toEqual([["[asociacion] no se pudo enviar la confirmación de firma"]]);
    spy.mockRestore();
  });
});

describe("realDeps", () => {
  test("sin deps inyectadas, send pasa el tenantId de la ONG del cliente", async () => {
    vi.mocked(sendMessageForTenant).mockResolvedValue({ ok: true, messageId: "w" });
    const db = dbWith({ ...wa(1), last_inbound_at: new Date().toISOString() }) as unknown as { tenantId: string };
    expect(await enviarConfirmacionFirma(db as never, "c1")).toBe("sent");
    expect(vi.mocked(sendMessageForTenant).mock.calls[0][0]).toBe(db.tenantId);
  });
});
