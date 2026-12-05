/** Estado de una integración: solo conectada o desconectada. Nunca recibe ni muestra credenciales ni identificadores. */
export function IntegrationStatus({ name, connected }: { name: string; connected: boolean }) {
  return (
    <li className="flex items-center justify-between gap-2 text-sm">
      <span className="text-pub-ink">{name}</span>
      <span className={connected ? "font-semibold text-emerald-800" : "text-pub-muted"}>{connected ? "Conectada" : "Desconectada"}</span>
    </li>
  );
}
