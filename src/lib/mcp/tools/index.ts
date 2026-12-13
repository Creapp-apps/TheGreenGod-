import type { ToolDef } from "../registry";
import { bandejaListar, bandejaMensajes } from "./bandeja";
import { catalogoListar, dispensarioMovimientos } from "./catalogo";
import { clinicaAdmision, clinicaEvoluciones } from "./clinica";
import { expedienteDetalle, expedientesListar } from "./expedientes";
import { cuotasPendientes, finanzasResumen } from "./finanzas";
import { incorporacionTablero, incorporacionTarjeta } from "./incorporacion";
import { panoramaResumen } from "./panorama";
import { socioDetalle, sociosBuscar } from "./socios";
import { turnosDetalle, turnosListar } from "./turnos";

/** Todas las herramientas del servidor MCP. Cada lote de dominio se suma acá. */
export const ALL_TOOLS: ToolDef[] = [
  turnosListar, turnosDetalle, sociosBuscar, socioDetalle, clinicaAdmision, clinicaEvoluciones, expedientesListar, expedienteDetalle,
  incorporacionTablero, incorporacionTarjeta, bandejaListar, bandejaMensajes, cuotasPendientes, finanzasResumen, catalogoListar, dispensarioMovimientos, panoramaResumen,
] as ToolDef[];
