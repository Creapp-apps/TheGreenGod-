import { afterEach, describe, expect, test, vi } from "vitest";
import { fetchIgProfile } from "./ig-profile";

const creds = { appSecret: "s", verifyToken: "v", graphToken: "t", igUserId: "999" };
const json = (body: unknown, ok = true) => ({ ok, json: async () => body }) as Response;

afterEach(() => vi.unstubAllGlobals());

describe("fetchIgProfile", () => {
  test("perfil directo si Meta lo da", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json({ name: "Ana", username: "ana.g" })));
    expect(await fetchIgProfile(creds, "111")).toEqual({ name: "Ana", username: "ana.g" });
  });

  test("si el perfil directo falla, saca el @usuario de los participantes de las conversaciones", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json({ error: { code: 100 } }, false))
      .mockResolvedValueOnce(
        json({ data: [{ participants: { data: [{ id: "999", username: "thegreen.god" }, { id: "111", username: "cardoso.propiedades" }] } }] }),
      );
    vi.stubGlobal("fetch", fetchMock);
    expect(await fetchIgProfile(creds, "111")).toEqual({ name: null, username: "cardoso.propiedades" });
    expect(String(fetchMock.mock.calls[1][0])).toContain("/999/conversations");
  });

  test("sin coincidencia o sin igUserId: null (la bandeja sigue mostrando el ID)", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json({ error: {} }, false)));
    expect(await fetchIgProfile(creds, "111")).toBeNull();
    expect(await fetchIgProfile({ ...creds, igUserId: undefined }, "111")).toBeNull();
    expect(await fetchIgProfile({ ...creds, graphToken: "" }, "111")).toBeNull();
  });
});
