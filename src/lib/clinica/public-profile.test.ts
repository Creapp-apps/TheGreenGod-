import { describe, expect, it } from "vitest";
import { toPublicProfile } from "./public-profile";

describe("toPublicProfile", () => {
  it("deja solo los campos públicos y descarta datos sensibles", () => {
    const p = toPublicProfile({
      id: "d1",
      full_name: "Dra. Ana",
      dni: "123",
      cuit: "20111111112",
      email: "a@b.com",
      phone: "11",
      address: "Calle 1",
      documents: [{ path: "x" }],
      signature_path: "s",
      matricula: " 123 ",
      credentials: [{ title: "Diplomatura", institution: "UBA", year: 2020, file: { path: "secret" } }, { title: " " }],
    });
    expect(Object.keys(p).sort()).toEqual(
      ["avatar_url", "bio", "credentials", "degree_title", "especialidad", "full_name", "graduation_year", "id", "matricula", "matricula_jurisdiction", "refeps", "reprocann_prescriber", "university"].sort(),
    );
    expect(p.matricula).toBe("123");
    expect(p.credentials).toEqual([{ title: "Diplomatura", institution: "UBA", year: 2020 }]);
  });
});
