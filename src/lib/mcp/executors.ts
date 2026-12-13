import "server-only";
import { z } from "zod";
import { moveCard, updateNotes } from "@/app/admin/incorporacion/actions";
import { setMemberStatus } from "@/app/admin/socios/actions";
import { setAppointmentStatus } from "@/app/admin/turnos/actions";
import type { Permission } from "@/lib/auth/permissions";
import { STEPS } from "@/lib/incorporacion/steps";

// Lo que una propuesta aprobada puede ejecutar. Cada `run` llama a la acción del panel que ya existe (con sus permisos y
// sus reglas) y corre dentro de la sesión de quien aprueba. Lista cerrada: nada de borrar ni de exportar.
export type ActionId = "incorporacion.mover" | "incorporacion.nota" | "turno.confirmar" | "turno.cancelar" | "socio.estado";
type Result = { ok: boolean; error?: string };
export type Executor = { schema: z.ZodType<unknown>; permissions: Permission[]; run: (args: never) => Promise<Result> };

const id = z.string().uuid();
const MOVER = z.object({ id, a: z.enum(STEPS.filter((s) => s !== "activa") as unknown as [string, ...string[]]), nota: z.string().max(500).optional() });
const NOTA = z.object({ id, nota: z.string().max(500) });
const TURNO = z.object({ id });
const ESTADO = z.object({ id, estado: z.enum(["activo", "inactivo"]) });

export const EXECUTORS: Record<ActionId, Executor> = {
  "incorporacion.mover": {
    schema: MOVER,
    permissions: ["socios.editar"],
    run: async (a: z.infer<typeof MOVER>) => {
      const r = await moveCard(a.id, a.a as never, a.nota);
      return r.ok ? { ok: true } : { ok: false, error: r.error ?? "error" };
    },
  },
  "incorporacion.nota": {
    schema: NOTA,
    permissions: ["socios.editar"],
    run: async (a: z.infer<typeof NOTA>) => ((await updateNotes(a.id, a.nota)).ok ? { ok: true } : { ok: false, error: "error" }),
  },
  "turno.confirmar": {
    schema: TURNO,
    permissions: ["turnos.todos", "turnos.propios"],
    run: async (a: z.infer<typeof TURNO>) => setAppointmentStatus(a.id, "confirmar"),
  },
  "turno.cancelar": {
    schema: TURNO,
    permissions: ["turnos.todos", "turnos.propios"],
    run: async (a: z.infer<typeof TURNO>) => setAppointmentStatus(a.id, "cancelar"),
  },
  "socio.estado": {
    schema: ESTADO,
    permissions: ["socios.editar"],
    run: async (a: z.infer<typeof ESTADO>) => {
      const r = await setMemberStatus(a.id, a.estado);
      return r === null ? { ok: true } : { ok: false, error: r };
    },
  },
};
