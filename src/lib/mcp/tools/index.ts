import type { ToolDef } from "../registry";
import { incorporacionMover, incorporacionNota, socioEstado, turnoCancelar, turnoConfirmar } from "./escritura";
import { bandejaListar, bandejaMensajes } from "./bandeja";
import { catalogoListar, dispensarioMovimientos } from "./catalogo";
import { clinicaAdmision, clinicaEvoluciones } from "./clinica";
import { expedienteDetalle, expedientesListar } from "./expedientes";
import { cuotasPendientes, finanzasResumen } from "./finanzas";
import { incorporacionTablero, incorporacionTarjeta } from "./incorporacion";
import { informeCuotas, informeIncorporacion, informeSemana } from "./informes";
import { panoramaResumen } from "./panorama";
import { socioDetalle, sociosBuscar } from "./socios";
import { turnosDetalle, turnosListar } from "./turnos";

/** Todas las herramientas del servidor MCP. Cada lote de dominio se suma acá. */
export const ALL_TOOLS: ToolDef[] = [
  turnosListar, turnosDetalle, sociosBuscar, socioDetalle, clinicaAdmision, clinicaEvoluciones, expedientesListar, expedienteDetalle,
  incorporacionTablero, incorporacionTarjeta, bandejaListar, bandejaMensajes, cuotasPendientes, finanzasResumen, catalogoListar, dispensarioMovimientos, panoramaResumen,
  informeSemana, informeCuotas, informeIncorporacion,
  incorporacionMover, incorporacionNota, turnoConfirmar, turnoCancelar, socioEstado,
] as ToolDef[];
