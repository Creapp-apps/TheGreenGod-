import { describe, expect, test } from "vitest";
import { allowsDoctor, scopeDoctorId } from "./scope";
import { patientContactIds } from "./patients";

const p = (role: string, doctor_id: string | null = null, active = true) => ({ role: role as never, doctor_id, active });

describe("scopeDoctorId", () => {
  test("presidente y administración ven todo", () => {
    expect(scopeDoctorId(p("presidente"), "turnos")).toBe("all");
    expect(scopeDoctorId(p("administracion"), "expedientes")).toBe("all");
  });
  test("médico vinculado ve solo lo suyo", () => {
    expect(scopeDoctorId(p("medico", "d1"), "turnos")).toBe("d1");
    expect(scopeDoctorId(p("medico", "d1"), "socios")).toBe("d1");
  });
  test("médico sin ficha no ve nada", () => {
    expect(scopeDoctorId(p("medico", null), "turnos")).toBeNull();
  });
  test("tesorería: socios todos (solo lectura), turnos nada", () => {
    expect(scopeDoctorId(p("tesoreria"), "socios")).toBe("all");
    expect(scopeDoctorId(p("tesoreria"), "turnos")).toBeNull();
  });
  test("inactivo o paciente: nada", () => {
    expect(scopeDoctorId(p("presidente", null, false), "turnos")).toBeNull();
    expect(scopeDoctorId(p("paciente"), "turnos")).toBeNull();
  });
});

describe("allowsDoctor", () => {
  test("all deja pasar; id exige coincidencia; null niega", () => {
    expect(allowsDoctor("all", "d9")).toBe(true);
    expect(allowsDoctor("d1", "d1")).toBe(true);
    expect(allowsDoctor("d1", "d2")).toBe(false);
    expect(allowsDoctor(null, "d1")).toBe(false);
  });
});

describe("patientContactIds", () => {
  test("une contactos de turnos y de expedientes del médico, sin repetir", async () => {
    const tables: Record<string, { contact_id: string }[]> = {
      appointments: [{ contact_id: "c1" }, { contact_id: "c2" }],
      reprocann_cases: [{ contact_id: "c2" }, { contact_id: "c3" }],
    };
    const db = {
      from: (t: string) => ({ select: () => ({ eq: async () => ({ data: tables[t], error: null }) }) }),
    };
    expect([...(await patientContactIds(db as never, "d1"))].sort()).toEqual(["c1", "c2", "c3"]);
  });
});

describe("patientContactIds: pacientes trasladados", () => {
  test("el médico que delegó al paciente ya no lo ve, aunque tenga turnos con él", async () => {
    const tables: Record<string, unknown[]> = {
      appointments: [{ contact_id: "c1" }, { contact_id: "c2" }],
      reprocann_cases: [],
      members: [{ contact_id: "c1", delegated_doctor_ids: ["d1"] }, { contact_id: "c2", delegated_doctor_ids: ["d9"] }],
    };
    const q = (t: string) => {
      const p = Promise.resolve({ data: tables[t], error: null });
      return Object.assign(p, { eq: () => p });
    };
    const db = { from: (t: string) => ({ select: () => q(t) }) };
    expect([...(await patientContactIds(db as never, "d1"))]).toEqual(["c2"]);
  });
});
