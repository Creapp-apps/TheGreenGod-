import { describe, expect, test } from "vitest";
import { doctorProfileSchema, profileCompletion, type DoctorDoc } from "./doctor-profile";

const doc = (type: string, expires_on: string | null = null): DoctorDoc => ({ id: `${type}-1`, type, name: "a.pdf", path: "x", size: 1, mime: "application/pdf", expires_on, uploaded_at: "2030-01-01" });

describe("doctorProfileSchema", () => {
  test("los vacíos pasan a null y exige el nombre", () => {
    const r = doctorProfileSchema.parse({ full_name: " Dra. Ana ", dni: "", email: "", graduation_year: "" });
    expect(r.full_name).toBe("Dra. Ana");
    expect(r.dni).toBeNull();
    expect(r.email).toBeNull();
    expect(r.graduation_year).toBeNull();
    expect(doctorProfileSchema.safeParse({ full_name: "" }).success).toBe(false);
    expect(doctorProfileSchema.safeParse({ full_name: "A", email: "no-es-mail" }).success).toBe(false);
  });
});

describe("profileCompletion", () => {
  test("ficha vacía: 0 % salvo el nombre; faltan todos los documentos obligatorios", () => {
    const c = profileCompletion({ full_name: "Ana" }, [], "2030-06-01");
    expect(c.percent).toBeLessThan(10);
    expect(c.missingFields).not.toContain("full_name");
    expect(c.missingDocs.length).toBe(7);
  });
  test("completa: 100 %", () => {
    const p = { full_name: "A", dni: "1", cuit: "1", birth_date: "1980-01-01", email: "a@b.c", phone: "1", especialidad: "x", degree_title: "x", university: "x", matricula: "1", matricula_jurisdiction: "x", refeps: "1", reprocann_prescriber: "1" };
    const docs = ["titulo", "matricula", "refeps", "reprocann", "dni", "seguro", "capacitacion"].map((t) => doc(t));
    expect(profileCompletion(p, docs, "2030-06-01").percent).toBe(100);
  });
  test("avisa vencidos y por vencer (30 días)", () => {
    const c = profileCompletion({}, [doc("seguro", "2030-05-01"), doc("matricula", "2030-06-20"), doc("dni", "2031-01-01")], "2030-06-01");
    expect(c.expiringDocs.map((d) => [d.id, d.vencido])).toEqual([["seguro-1", true], ["matricula-1", false]]);
  });
});
