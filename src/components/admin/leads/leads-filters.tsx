"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Search, X } from "lucide-react";
import { channelLabel, profileName, statusLabel } from "@/lib/leads/labels";
import { activeFilterKeys, buildLeadsQuery } from "@/lib/leads/query";

type User = { id: string; full_name: string | null };

const CHANNELS = ["web", "instagram", "messenger", "whatsapp", "none"];
const STATUSES = ["nuevo", "calificando", "calificado", "handoff", "en_seguimiento", "fuera", "socio"];
const CLASSIFICATIONS: [string, string][] = [
  ["calificado", "Calificado"],
  ["falta_requisito", "Falta requisito"],
  ["fuera", "Fuera"],
  ["consulta", "Consulta"],
];

const selectCls =
  "rounded-md border border-neutral-300 bg-white px-2 py-1.5 text-sm";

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
        <label className="flex flex-col gap-1 text-xs text-neutral-600">
          Canal
          <select className={selectCls} value={current.channel ?? ""} onChange={(e) => push({ channel: e.target.value })}>
            <option value="">Todos</option>
            {CHANNELS.map((c) => (
              <option key={c} value={c}>{c === "none" ? "Sin canal" : channelLabel(c)}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-neutral-600">
          Estado
          <select className={selectCls} value={current.status ?? ""} onChange={(e) => push({ status: e.target.value })}>
            <option value="">Todos</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>{statusLabel(s)}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-neutral-600">
          Clasificación
          <select className={selectCls} value={current.classification ?? ""} onChange={(e) => push({ classification: e.target.value })}>
            <option value="">Todas</option>
            {CLASSIFICATIONS.map(([k, l]) => (
              <option key={k} value={k}>{l}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-neutral-600">
          Asignado
          <select className={selectCls} value={current.assigned ?? ""} onChange={(e) => push({ assigned: e.target.value })}>
            <option value="">Todos</option>
            <option value="me">Míos</option>
            <option value="none">Sin asignar</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>{profileName(u)}</option>
            ))}
          </select>
        </label>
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
