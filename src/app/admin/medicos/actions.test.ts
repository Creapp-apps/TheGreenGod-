import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { assertAllScoped, type RecordedRequest } from "@/lib/tenant/testing/instrumented";
import { fakeRestTenantDb } from "@/lib/tenant/testing/fake-rest";
import type { TenantDb } from "@/lib/tenant/db";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const D1 = "44444444-4444-4444-8444-444444444441";
const D2 = "44444444-4444-4444-8444-444444444442";
const T1 = "55555555-5555-4555-8555-555555555551";

const h = vi.hoisted(() => ({
  deny: false,
  perms: [] as string[],
  dbIds: [] as string[],
  storageIds: [] as string[],
  calls: [] as { op: string; bucket: string; path?: string; type?: string; upsert?: boolean }[],
  db: null as unknown as TenantDb,
  exists: true,
  profile: { role: "presidente", doctor_id: null as string | null, active: true },
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth/roles", () => {
  const prof = () => ({ ...h.profile, id: "pa", full_name: null, tenantId: "11111111-1111-4111-8111-111111111111" });
  return {
    requirePermission: vi.fn(async (p: string) => {
      h.perms.push(p);
      if (h.deny) throw new Error("NEXT_REDIRECT");
      return prof();
    }),
    requireAnyPermission: vi.fn(async (...ps: string[]) => {
      h.perms.push(ps.join("|"));
      if (h.deny) throw new Error("NEXT_REDIRECT");
      return prof();
    }),
    canProfile: (p: { role: string }, perm: string) => p.role === "presidente" && perm === "medicos.ver",
  };
});
vi.mock("@/lib/tenant/db", async (orig) => ({
  ...(await orig<object>()),
  getTenantDb: (id: string) => {
    h.dbIds.push(id);
    return h.db;
  },
}));
vi.mock("@/lib/tenant/storage", () => ({
  getTenantStorage: (id: string) => {
    h.storageIds.push(id);
    return {
      upload: async (bucket: string, rel: string, _b: unknown, o?: { contentType?: string; upsert?: boolean }) => {
        h.calls.push({ op: "upload", bucket, path: rel, type: o?.contentType, upsert: o?.upsert });
        return `${id}/${rel}`;
      },
      remove: async (bucket: string, paths: string[]) => void h.calls.push({ op: "remove", bucket, path: paths[0] }),
      publicUrl: (bucket: string, full: string) => `https://sb.test/storage/v1/object/public/${bucket}/${full}`,
    };
  },
}));

import {
  addTimeOff,
  deleteDoctor,
  getDoctor,
  getDoctorDeleteImpact,
  listDoctors,
  removeDoctorPhoto,
  removeTimeOff,
  setDoctorActive,
  setDoctorAvailability,
  updateDoctor,
  uploadDoctorPhoto,
} from "./actions";

let requests: RecordedRequest[];
const NF = { ok: false, error: "no_encontrado" };
beforeEach(() => {
  h.deny = false;
  h.perms = [];
  h.dbIds = [];
  h.storageIds = [];
  h.calls = [];
  h.exists = true;
  h.profile = { role: "presidente", doctor_id: null, active: true };
  const f = fakeRestTenantDb(
    A,
    (table, method) => {
      if (!h.exists) return [];
      if (table === "doctors") return [{ id: D1, full_name: "Dra. Paz", active: true }];
      if (table === "doctor_time_off" && method === "GET") return [{ id: T1, doctor_id: D1 }];
      return method === "DELETE" || method === "PATCH" ? [{ id: T1 }] : [];
    },
    2,
  );
  h.db = f.db;
  requests = f.requests;
});

const webp = (size = 10, type = "image/webp") => new File([new Uint8Array(size)], "x.webp", { type });
const photoForm = (f: Blob | null) => {
  const fd = new FormData();
  if (f) fd.set("photo", f, "x.webp");
  return fd;
};
const block = { weekday: 1, start_time: "09:00", end_time: "12:00", slot_minutes: 20 };

describe("médicos: cada action queda acotada a la ONG de la sesión", () => {
  test("assertAllScoped(requests, A) y solo getTenantDb(A)/getTenantStorage(A)", async () => {
    await updateDoctor(D1, { full_name: "Dra. X", tenant_id: B, id: D2 } as never);
    await setDoctorActive(D1, false);
    await listDoctors({ active: true, q: "paz" });
    await getDoctor(D1);
    await setDoctorAvailability(D1, [block]);
    await addTimeOff(D1, { date: "2030-01-01" });
    await removeTimeOff(T1);
    await uploadDoctorPhoto(D1, photoForm(webp()));
    await removeDoctorPhoto(D1);
    await getDoctorDeleteImpact(D1);
    await deleteDoctor(D1, "Dra. Paz");
    assertAllScoped(requests, A);
    expect(new Set(h.dbIds)).toEqual(new Set([A]));
    expect(new Set(h.storageIds)).toEqual(new Set([A]));
    for (const r of requests.filter((x) => x.method === "PATCH" || x.method === "POST")) expect(JSON.stringify(r.body)).not.toContain(B);
  });

  test("updateDoctor descarta columnas que no son de DoctorInput (tenant_id, id)", async () => {
    await updateDoctor(D1, { full_name: "Dra. X", tenant_id: B, id: D2, active: false } as never);
    const patch = requests.find((r) => r.method === "PATCH")!;
    expect(patch.body).toEqual({ full_name: "Dra. X", active: false });
  });

  test("licencia/foto/disponibilidad de un médico de B → no_encontrado y sin escrituras", async () => {
    h.exists = false;
    expect(await updateDoctor(D1, { full_name: "X" })).toEqual(NF);
    expect(await setDoctorAvailability(D1, [block])).toEqual(NF);
    expect(await addTimeOff(D1, { date: "2030-01-01" })).toEqual(NF);
    expect(await removeTimeOff(T1)).toEqual(NF);
    expect(await uploadDoctorPhoto(D1, photoForm(webp()))).toEqual(NF);
    expect(await removeDoctorPhoto(D1)).toEqual(NF);
    expect(await deleteDoctor(D1, "Dra. Paz")).toEqual(NF);
    expect(await getDoctor(D1)).toBeNull();
    expect(await getDoctorDeleteImpact(D1)).toBeNull();
    expect(h.calls).toEqual([]);
    expect(requests.filter((r) => r.method === "POST")).toEqual([]);
    // el único DELETE es el de la licencia por id, acotado a A (no afecta filas de B); nunca el de médicos ni disponibilidad
    expect(requests.filter((r) => r.method === "DELETE").map((r) => new URL(r.url).pathname.split("/").pop())).toEqual(["doctor_time_off"]);
    assertAllScoped(requests, A);
  });

  test("ids que no son uuid → no_encontrado sin consultar ni tocar storage", async () => {
    expect(await uploadDoctorPhoto("../x", photoForm(webp()))).toEqual(NF);
    expect(await removeDoctorPhoto(`${B}/x`)).toEqual(NF);
    expect(await setDoctorAvailability("x", [])).toEqual(NF);
    expect(await removeTimeOff("x")).toEqual(NF);
    expect(requests).toEqual([]);
    expect(h.calls).toEqual([]);
  });
});

describe("setDoctorAvailability", () => {
  test("verifica el médico, borra bloques previos del médico y reinserta con tenant_id A", async () => {
    const r = await setDoctorAvailability(D1, [block]);
    expect(r.ok).toBe(true);
    const avail = requests.filter((c) => c.url.includes("/doctor_availability"));
    expect(avail.map((c) => c.method)).toEqual(["DELETE", "POST"]);
    expect(avail[0].url).toContain(`doctor_id=eq.${D1}`);
    expect(avail[1].body).toEqual([{ ...block, doctor_id: D1, tenant_id: A }]);
  });
  const ok = block;
  test.each([
    ["start >= end", { ...ok, start_time: "12:00" }],
    ["weekday fuera de rango", { ...ok, weekday: 7 }],
    ["slot_minutes 0", { ...ok, slot_minutes: 0 }],
    ["slot_minutes no entero", { ...ok, slot_minutes: 7.5 }],
  ])("%s -> disponibilidad_invalida sin tocar la DB", async (_n, bad) => {
    expect(await setDoctorAvailability(D1, [ok, bad])).toEqual({ ok: false, error: "disponibilidad_invalida" });
    expect(requests).toEqual([]);
  });
});

describe("setDoctorActive", () => {
  test("hace PATCH de active en A, sin DELETE", async () => {
    await setDoctorActive(D1, false);
    expect(requests.map((r) => r.method)).toEqual(["PATCH"]);
    expect(requests[0].body).toEqual({ active: false });
  });
});

describe("deleteDoctor", () => {
  test("nombre distinto → no elimina", async () => {
    expect(await deleteDoctor(D1, "dra. paz")).toEqual({ ok: false, error: "confirmacion_invalida" });
    expect(requests.some((c) => c.method === "DELETE")).toBe(false);
    expect(h.calls).toEqual([]);
  });
  test("nombre exacto → borra la fila y la foto de A", async () => {
    expect(await deleteDoctor(D1, "Dra. Paz")).toEqual({ ok: true });
    expect(requests.some((c) => c.method === "DELETE" && c.url.includes("/doctors"))).toBe(true);
    expect(h.calls).toEqual([{ op: "remove", bucket: "doctor-photos", path: `${A}/${D1}.webp` }]);
  });
});

describe("médicos: storage", () => {
  test("la foto va a <A>/<id>.webp, contentType webp, y la URL es la de A", async () => {
    const r = await uploadDoctorPhoto(D1, photoForm(webp()));
    expect(r.ok).toBe(true);
    expect(h.calls).toEqual([{ op: "upload", bucket: "doctor-photos", path: `${D1}.webp`, type: "image/webp", upsert: true }]);
    expect(r.url).toContain(`/doctor-photos/${A}/${D1}.webp`);
  });
  test("el rol se valida ANTES de tocar Storage o la base", async () => {
    h.deny = true;
    await expect(uploadDoctorPhoto(D1, photoForm(webp()))).rejects.toThrow("NEXT_REDIRECT");
    await expect(removeDoctorPhoto(D1)).rejects.toThrow("NEXT_REDIRECT");
    await expect(deleteDoctor(D1, "x")).rejects.toThrow("NEXT_REDIRECT");
    expect(h.storageIds).toEqual([]);
    expect(h.dbIds).toEqual([]);
    expect(h.perms).toEqual(["medicos.gestionar", "medicos.gestionar", "medicos.gestionar"]);
  });
  test.each([
    ["svg", new File(["<svg onload=alert(1)/>"], "x.svg", { type: "image/svg+xml" })],
    ["html", new File(["<script>"], "x.html", { type: "text/html" })],
    ["png", new File([new Uint8Array(5)], "x.png", { type: "image/png" })],
  ])("rechaza %s en el bucket público", async (_n, file) => {
    expect(await uploadDoctorPhoto(D1, photoForm(file))).toEqual({ ok: false, error: "foto_invalida" });
    expect(h.storageIds).toEqual([]);
  });
  test("rechaza vacío, ausente y mayor a 1 MB", async () => {
    expect(await uploadDoctorPhoto(D1, photoForm(null))).toEqual({ ok: false, error: "foto_invalida" });
    expect(await uploadDoctorPhoto(D1, photoForm(webp(0)))).toEqual({ ok: false, error: "foto_invalida" });
    expect(await uploadDoctorPhoto(D1, photoForm(webp(1_000_001)))).toEqual({ ok: false, error: "foto_muy_grande" });
    expect(h.storageIds).toEqual([]);
  });
});

describe("Médico: solo sus horarios", () => {
  const medico = (doctor_id: string | null) => {
    h.profile = { role: "medico", doctor_id, active: true };
  };
  afterEach(() => {
    h.profile = { role: "presidente", doctor_id: null, active: true };
  });

  test("edita la disponibilidad de su propia ficha", async () => {
    medico(D1);
    expect((await setDoctorAvailability(D1, [block])).ok).toBe(true);
  });
  test("no toca la disponibilidad de otro médico", async () => {
    medico(D1);
    expect(await setDoctorAvailability(D2, [])).toEqual({ ok: false, error: "no_autorizado" });
    expect(requests).toEqual([]);
  });
  test("sin ficha vinculada no edita nada", async () => {
    medico(null);
    expect(await addTimeOff(D1, { date: "2026-12-10" })).toEqual({ ok: false, error: "no_autorizado" });
  });
  test("no abre la ficha de otro médico", async () => {
    medico(D1);
    expect(await getDoctor(D2)).toBeNull();
    expect(requests).toEqual([]);
  });
  test("no borra una licencia de otro médico de la misma ONG", async () => {
    medico(D2); // la licencia T1 es de D1
    expect(await removeTimeOff(T1)).toEqual({ ok: false, error: "no_autorizado" });
    expect(requests.some((r) => r.method === "DELETE")).toBe(false);
  });
});
