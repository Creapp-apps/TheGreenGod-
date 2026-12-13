import type { ToolCtx, ToolDef } from "../registry";
import { memoryDb, type MemoryDb } from "./memory-db";

export const T = "11111111-1111-4111-8111-111111111111";
export const UID = "22222222-2222-4222-8222-222222222222";
export const DOC = "33333333-3333-4333-8333-333333333333";

/** Contexto de herramienta para tests: la persona con ese rol (y ficha de médico, si la tiene) sobre una base en memoria. */
export function ctxFor(role: string, seed: Record<string, Record<string, unknown>[]> = {}, doctorId: string | null = null): { ctx: ToolCtx; mem: MemoryDb } {
  const mem = memoryDb(T, seed);
  const ctx: ToolCtx = { principal: { tenantId: T, connectionId: "c1", profile: { id: UID, role: role as never, full_name: "Ana", doctor_id: doctorId, active: true, tenantId: T } }, db: mem.db };
  return { ctx, mem };
}

export const call = <I>(tool: ToolDef<I>, ctx: ToolCtx, input: unknown) => tool.handler(ctx, tool.input.parse(input));
