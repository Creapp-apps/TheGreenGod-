import { describe, expect, test } from "vitest";
import { originBadge } from "./helpers";

describe("originBadge", () => {
  test("web", () => expect(originBadge("web")?.label).toBe("Web"));
  test("whatsapp", () => expect(originBadge("whatsapp")?.label).toBe("WhatsApp"));
  test("otros orígenes no tienen distintivo", () => expect(originBadge("admin")).toBeNull());
});
