import type { ToolDef } from "../registry";
import { socioDetalle, sociosBuscar } from "./socios";
import { turnosDetalle, turnosListar } from "./turnos";

/** Todas las herramientas del servidor MCP. Cada lote de dominio se suma acá. */
export const ALL_TOOLS: ToolDef[] = [turnosListar, turnosDetalle, sociosBuscar, socioDetalle] as ToolDef[];
