"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Search, X } from "lucide-react";
import { channelLabel, channelOptions, profileName, statusLabel } from "@/lib/leads/labels";
import { Select } from "@/components/admin/ui/select";
import { activeFilterKeys, buildLeadsQuery } from "@/lib/leads/query";

type User = { id: string; full_name: string | null };

const CHANNELS = [...channelOptions(), "none"];
const STATUSES = ["nuevo", "calificando", "calificado", "handoff", "en_seguimiento", "fuera", "socio"];
const CLASSIFICATIONS: [string, string][] = [
  ["calificado", "Calificado"],
  ["falta_requisito", "Falta requisito"],
  ["fuera", "Fuera"],
  ["consulta", "Consulta"],
];

export function LeadsFilters({ users }: { users: User[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const current: Record<string, string | undefined> = Object.fromEntries(sp.entries());
  const [q, setQ] = useState(current.q ?? "");
  const currentRef = useRef(current);
  useEffect(() => {
    currentRef.current = current;
  });

  function push(patch: Record<string, string | undefined>) {
    const qs = buildLeadsQuery(currentRef.current, patch);
    router.push(qs ? `${pathname}?${qs}` : pathname);
  }

  // Debounce de búsqueda; solo empuja si cambió respecto de la URL.
  useEffect(() => {
    const t = setTimeout(() => {
      if ((q.trim() || undefined) !== (currentRef.current.q || undefined)) {
        const qs = buildLeadsQuery(currentRef.current, { q: q.trim() });
        router.push(qs ? `${pathname}?${qs}` : pathname);
      }
    }, 350);
    return () => clearTimeout(t);
  }, [q, pathname, router]);

  // Sincroniza el input si la URL cambia desde afuera (limpiar todo, back).
  const urlQ = sp.get("q") ?? "";
  const [prevUrlQ, setPrevUrlQ] = useState(urlQ);
  if (prevUrlQ !== urlQ) {
    setPrevUrlQ(urlQ);
    setQ(urlQ);
  }

  const active = activeFilterKeys(current);

  function valueLabel(key: string, v: string): string {
    switch (key) {
      case "channel":
        return v === "none" ? "Sin canal" : channelLabel(v);
      case "status":
        return statusLabel(v);
      case "classification":
        return CLASSIFICATIONS.find(([k]) => k === v)?.[1] ?? v;
      case "assigned":
        if (v === "none") return "Sin asignar";
        if (v === "me") return "Míos";
        return profileName(users.find((u) => u.id === v) ?? null);
      default:
        return `“${v}”`;
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex min-w-48 flex-1 flex-col gap-1 text-xs text-neutral-600">
          Buscar
          <span className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2 size-4 -translate-y-1/2 text-neutral-400" />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Nombre, email o teléfono"
              className="w-full rounded-md border border-neutral-300 py-1.5 pr-2 pl-8 text-sm text-neutral-900"
            />
          </span>
        </label>
        <div className="flex flex-col gap-1 text-xs text-neutral-600">
          Canal
          <Select
            aria-label="Canal"
            size="sm"
            className="min-w-36"
            value={current.channel ?? ""}
            onChange={(v) => push({ channel: v })}
            options={[
              { value: "", label: "Todos" },
              ...CHANNELS.map((c) => ({ value: c, label: c === "none" ? "Sin canal" : channelLabel(c) })),
            ]}
          />
        </div>
        <div className="flex flex-col gap-1 text-xs text-neutral-600">
          Estado
          <Select
            aria-label="Estado"
            size="sm"
            className="min-w-36"
            value={current.status ?? ""}
            onChange={(v) => push({ status: v })}
            options={[{ value: "", label: "Todos" }, ...STATUSES.map((st) => ({ value: st, label: statusLabel(st) }))]}
          />
        </div>
        <div className="flex flex-col gap-1 text-xs text-neutral-600">
          Clasificación
          <Select
            aria-label="Clasificación"
            size="sm"
            className="min-w-36"
            value={current.classification ?? ""}
            onChange={(v) => push({ classification: v })}
            options={[{ value: "", label: "Todas" }, ...CLASSIFICATIONS.map(([k, l]) => ({ value: k, label: l }))]}
          />
        </div>
        <div className="flex flex-col gap-1 text-xs text-neutral-600">
          Asignado
          <Select
            aria-label="Asignado"
            size="sm"
            className="min-w-36"
            value={current.assigned ?? ""}
            onChange={(v) => push({ assigned: v })}
            options={[
              { value: "", label: "Todos" },
              { value: "me", label: "Míos" },
              { value: "none", label: "Sin asignar" },
              ...users.map((u) => ({ value: u.id, label: profileName(u) })),
            ]}
          />
        </div>
      </div>

      {active.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {active.map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => push({ [k]: undefined })}
              aria-label={`Quitar filtro ${valueLabel(k, current[k]!)}`}
              className="inline-flex items-center gap-1 rounded-full bg-neutral-100 px-2 py-0.5 text-xs hover:bg-neutral-200"
            >
              {valueLabel(k, current[k]!)}
              <X className="size-3" />
            </button>
          ))}
          <button
            type="button"
            onClick={() => router.push(pathname)}
            className="text-xs text-neutral-600 underline hover:text-neutral-900"
          >
            Limpiar todo
          </button>
        </div>
      )}
    </div>
  );
}
