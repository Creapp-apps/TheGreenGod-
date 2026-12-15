/**
 * Archivos de src/ con el nombre de una ONG ("The Green God", greengod, green_god, the-green-god) escrito en el código.
 * Pendientes: cada uno lo resuelve una tarea de la Fase 4; al limpiarlo hay que SACARLO de esta lista
 * (no-literals.test.ts falla si un archivo de la lista ya está limpio). Formato: "ruta", // Tn: razón.
 */
export const NO_LITERAL_PENDING: readonly string[] = [];

/**
 * Excepciones permanentes (no son UI ni se resuelven en una tarea): archivo -> razón.
 */
export const NO_LITERAL_ALLOWED: Readonly<Record<string, string>> = {
  "src/lib/tenant/constants.ts":
    "ONG n.º 1 del sistema: DEFAULT_TENANT_SLUG 'the-green-god' es el slug real de esa fila (migraciones 0026+), solo para desarrollo; y el comentario que lo explica. No llega a la UI.",
  "src/components/paciente/brand-head.tsx":
    "Recorte de la cabeza del isotipo de The Green God (el PNG trae texto en arco arriba): la máscara está medida para esa imagen y solo se aplica si el nombre de la marca coincide; el resto de las ONG muestran su logo completo.",
};
