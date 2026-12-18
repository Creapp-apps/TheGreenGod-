"use client";

// Lista de plantillas con pestañas por tema: un solo tema a la vez, así el modal no se vuelve un scroll largo.
// El alto es fijo para que al cambiar de pestaña no salte.

import { useMemo, useState } from "react";
import { MessageSquareText } from "lucide-react";
import { agruparPlantillas, renderPlantilla, type Plantilla } from "@/lib/whatsapp/plantillas";
import { cn } from "@/lib/utils";

export function PlantillasLista({
  items,
  nombre,
  disabled = false,
  onPick,
}: {
  items: readonly Plantilla[];
  nombre: string | null | undefined;
  disabled?: boolean;
  onPick: (texto: string) => void;
}) {
  const grupos = useMemo(() => agruparPlantillas(items), [items]);
  const [activa, setActiva] = useState<string | null>(null);
  const actual = grupos.find((g) => g.categoria === activa) ?? grupos[0];
  if (!actual) return null;

  return (
    <div className="flex h-[26rem] max-h-[60vh] flex-col">
      {grupos.length > 1 ? (
        <div role="tablist" aria-label="Temas" className="flex shrink-0 gap-1.5 overflow-x-auto border-b border-neutral-100 px-4 py-2.5">
          {grupos.map((g) => {
            const on = g.categoria === actual.categoria;
            return (
              <button
                key={g.categoria}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => setActiva(g.categoria)}
                className={cn(
                  "shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-medium transition",
                  on ? "bg-neutral-900 text-white" : "bg-neutral-100 text-neutral-700 hover:bg-neutral-200",
                )}
              >
                {g.categoria}
                <span className={cn("ml-1.5 text-xs", on ? "text-white/70" : "text-neutral-500")}>{g.items.length}</span>
              </button>
            );
          })}
        </div>
      ) : null}
      <div role="tabpanel" className="flex-1 space-y-2 overflow-y-auto p-4">
        {actual.items.map((p) => (
          <button
            key={p.id}
            type="button"
            disabled={disabled}
            onClick={() => onPick(renderPlantilla(p.texto, nombre))}
            className="block w-full rounded-xl border border-neutral-200 p-3 text-left transition hover:border-green-600/50 hover:bg-green-50/60 disabled:opacity-60"
          >
            <span className="flex items-center gap-2 text-sm font-semibold text-neutral-900">
              <MessageSquareText className="size-4 text-green-700" aria-hidden="true" />
              {p.titulo}
            </span>
            <span className="mt-1 line-clamp-2 block whitespace-pre-line text-xs text-neutral-600">{renderPlantilla(p.texto, nombre)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
