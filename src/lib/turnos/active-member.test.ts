import { describe, expect, test } from "vitest";
import { findActiveMember } from "./active-member";

type C = { id: string; email: string | null; phone: string | null; display_name: string | null };
type M = { first_name: string | null; status: string; dni: string; contact_id: string };

function fakeDb(members: M[], contacts: C[]) {
  const from = (table: string) => {
    const f: Record<string, unknown> = {};
    let ids: string[] | null = null;
    let email: string | null = null;
    const q: Record<string, unknown> = {};
    q.select = () => q;
    q.eq = (k: string, v: unknown) => ((f[k] = v), q);
    q.in = (_k: string, v: string[]) => ((ids = v), q);
    q.ilike = (_k: string, v: string) => ((email = v.toLowerCase()), q);
    q.limit = () => q;
    q.then = (res: (v: unknown) => unknown) =>
      Promise.resolve({
        data:
          table === "contacts"
            ? contacts.filter((c) => (email ? c.email?.toLowerCase() === email : true)).map((c) => ({ id: c.id, phone: c.phone }))
            : members
                .filter((m) => (f.dni ? m.dni === f.dni : true) && (f.status ? m.status === f.status : true) && (ids ? ids.includes(m.contact_id) : true))
                .map((m) => ({ first_name: m.first_name, contact: contacts.find((c) => c.id === m.contact_id) ?? null })),
      }).then(res);
    return q;
  };
  return { from } as never;
}

const contact: C = { id: "c1", email: "a@b.com", phone: "+5491136434314", display_name: "Juan Sebastian Maza" };
const socio: M = { first_name: "Juan", status: "activo", dni: "40135782", contact_id: "c1" };
const db = (over: Partial<M> = {}) => fakeDb([{ ...socio, ...over }], [contact]);

describe("findActiveMember: hacen falta dos datos que coincidan", () => {
  test("DNI + email: reconoce y devuelve el nombre de pila de la base", async () => {
    expect(await findActiveMember(db(), { dni: "40.135.782", email: "A@b.com" })).toEqual({ nombre: "Juan" });
  });
  test("DNI + teléfono (con otro formato): reconoce", async () => {
    expect(await findActiveMember(db(), { dni: "40135782", telefono: "5491136434314" })).toEqual({ nombre: "Juan" });
  });
  test("email + teléfono sin DNI: reconoce", async () => {
    expect(await findActiveMember(db(), { email: "a@b.com", telefono: "+54 9 11 3643 4314" })).toEqual({ nombre: "Juan" });
  });
  test("un solo dato NO alcanza (no sirve para averiguar quién es socio)", async () => {
    expect(await findActiveMember(db(), { dni: "40135782" })).toBeNull();
    expect(await findActiveMember(db(), { email: "a@b.com" })).toBeNull();
    expect(await findActiveMember(db(), { telefono: "+5491136434314" })).toBeNull();
  });
  test("DNI de un socio con email y teléfono de otra persona: no se confirma", async () => {
    expect(await findActiveMember(db(), { dni: "40135782", email: "otra@x.com", telefono: "5491100000000" })).toBeNull();
  });
  test("un socio inactivo no cuenta", async () => {
    expect(await findActiveMember(db({ status: "inactivo" }), { dni: "40135782", email: "a@b.com" })).toBeNull();
  });
  test("sin nombre de pila usa el primer nombre del contacto", async () => {
    expect(await findActiveMember(db({ first_name: null }), { dni: "40135782", email: "a@b.com" })).toEqual({ nombre: "Juan" });
  });
});
