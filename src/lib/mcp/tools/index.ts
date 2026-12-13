import type { ToolDef } from "../registry";
import { clinicaAdmision, clinicaEvoluciones } from "./clinica";
import { expedienteDetalle, expedientesListar } from "./expedientes";
import { socioDetalle, sociosBuscar } from "./socios";
import { turnosDetalle, turnosListar } from "./turnos";

/** Todas las herramientas del servidor MCP. Cada lote de dominio se suma acá. */
export const ALL_TOOLS: ToolDef[] = [turnosListar, turnosDetalle, sociosBuscar, socioDetalle, clinicaAdmision, clinicaEvoluciones, expedientesListar, expedienteDetalle] as ToolDef[];
