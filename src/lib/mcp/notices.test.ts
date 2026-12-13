import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));
const h = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("@/lib/push/send", () => ({ notifyPush: (...a: unknown[]) => h.push(...a) }));

import { noticeAuthorized, noticeEnded } from "./notices";

beforeEach(() => h.push.mockReset());

describe("avisos a la persona", () => {
  test("al autorizar avisa solo a esa persona", async () => {
    await noticeAuthorized("t1", "u1", "Claude");
    expect(h.push).toHaveBeenCalledWith("t1", "mcp", expect.objectContaining({ title: "Conexión MCP autorizada" }), { userIds: ["u1"] });
  });
  test("al terminar por inactividad o por Presidencia avisa con el motivo; cerrar sesión o revocar uno mismo no avisa", async () => {
    await noticeEnded("t1", "u1", "Claude", "inactividad_web");
    await noticeEnded("t1", "u1", "Claude", "presidencia");
    await noticeEnded("t1", "u1", "Claude", "manual");
    await noticeEnded("t1", "u1", "Claude", "cierre_sesion");
    expect(h.push).toHaveBeenCalledTimes(2);
    expect((h.push.mock.calls[0][2] as { body: string }).body).toContain("sesión del panel estuvo inactiva");
    expect((h.push.mock.calls[1][2] as { body: string }).body).toContain("Presidencia la revocó");
  });
});
