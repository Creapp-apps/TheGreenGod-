import { describe, expect, it } from "vitest";
import nextConfig from "../../../next.config";

describe("redirects del sitio", () => {
  it("retira /tramitar-reprocann redirigiendo a /asociarme (permanente)", async () => {
    const list = (await nextConfig.redirects?.()) ?? [];
    expect(
      list.some(
        (r) =>
          r.source === "/tramitar-reprocann" &&
          r.destination === "/asociarme" &&
          r.permanent === true,
      ),
    ).toBe(true);
  });
});
