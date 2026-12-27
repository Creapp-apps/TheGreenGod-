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

import { datosParaDocumento } from "./lead-draft";

describe("datosParaDocumento", () => {
  const base: RequestLeadRow = { dni: "30111222", edad: null, fecha_nacimiento: "1990-05-10", domicilio: "Calle 1 23", localidad: "Lomas", provincia: "Buenos Aires", codigo_vinculacion: null, medico_tratante: null, medico_matricula: null, diagnostico: null, dj_firmada_at: null, consentimiento_doc: null, contacts: { display_name: "Ana Pérez", phone: null, email: null } };
  it("alcanza sin teléfono, email ni código, y con la edad sacada de la fecha de nacimiento", () => {
    expect(datosParaDocumento(base)).toMatchObject({ ok: true, datos: { nombre: "Ana", apellido: "Pérez" } });
  });
  it("lista lo que falta", () => {
    const r = datosParaDocumento({ ...base, dni: null, localidad: null, contacts: { display_name: "Sin nombre", phone: null, email: null } });
    expect(r).toEqual({ ok: false, faltan: ["nombre y apellido", "DNI", "localidad"] });
  });
});
