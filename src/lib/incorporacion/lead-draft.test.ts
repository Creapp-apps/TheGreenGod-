import { describe, expect, it } from "vitest";
import { draftFromLead } from "./lead-draft";
import type { RequestLeadRow } from "./request-data";

const lead: RequestLeadRow = { dni: "40241910", edad: 29, fecha_nacimiento: "1997-03-16", domicilio: "Felipe Lavallol 105", localidad: "Isidro Casanova", provincia: "Buenos Aires", codigo_vinculacion: "F4kE2sO796763", medico_tratante: "GIUSTO LAUREANO, Brenda Erica", medico_matricula: "23797", diagnostico: "lumbalgia crónica", dj_firmada_at: null, consentimiento_doc: null, contacts: { display_name: "Nicolás Albarracín", phone: "5491166132187", email: "a@b.com" } };

describe("draftFromLead", () => {
  it("completa un borrador vacío con la ficha", () => {
    const d = draftFromLead({}, lead);
    expect(d).toMatchObject({ nombre: "Nicolás", apellido: "Albarracín", dni: "40241910", edad: "29", telefono: "5491166132187", email: "a@b.com", provincia: "Buenos Aires" });
  });
  it("no pisa lo que ya tiene el borrador", () => {
    const d = draftFromLead({ dni: "1", nombre: "Ana", apellido: "Paz" }, lead);
    expect(d.dni).toBeUndefined();
    expect(d.nombre).toBeUndefined();
  });
});
