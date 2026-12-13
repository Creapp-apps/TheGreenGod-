import type { z } from "zod";
import { canAny, type Permission, type Role } from "@/lib/auth/permissions";
import type { TenantDb } from "@/lib/tenant/db";
import type { Principal } from "./types";

export type ToolCtx = { principal: Principal; db: TenantDb };
export type ToolResult = { data: unknown; rowCount: number; /** Propuesta creada (herramientas de escritura): queda enlazada en la auditoría. */ proposalId?: string };

/** Lanzar esto desde un handler = «no tenés alcance» (se audita como denegado). */
export class ToolDenied extends Error {
  constructor(message = "denegado") {
    super(message);
    this.name = "ToolDenied";
  }
}

/**
 * Una herramienta MCP: declara el permiso que exige, si es de lectura o escritura y si toca datos de salud.
 * Método (no propiedad) para poder guardar herramientas de distinto tipo de entrada en una misma lista.
 */
export type ToolDef<I = unknown> = {
  name: string;
  description: string;
  input: z.ZodType<I>;
  /** Alcanza con tener UNO de estos permisos (p. ej. turnos.todos o turnos.propios). */
  permissions: Permission[];
  kind: "lectura" | "escritura";
  health: boolean;
  handler(ctx: ToolCtx, input: I): Promise<ToolResult>;
};

export function defineTool<I>(t: ToolDef<I>): ToolDef<I> {
  return t;
}

export const toolAllowedFor = (role: Role | null | undefined, t: Pick<ToolDef, "permissions">): boolean => canAny(role, t.permissions);
