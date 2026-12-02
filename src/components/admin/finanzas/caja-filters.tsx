"use client";

import { startTransition, useOptimistic } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Select } from "@/components/admin/ui/select";
import { DatePicker } from "@/components/admin/ui/date-picker";

/** Filtros de la Caja (categoría y fechas) con los componentes del panel; se aplican al elegir. */
export function CajaFilterBar({ categories }: { categories: { id: string; name: string }[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [vals, setVals] = useOptimistic({ category: sp.get("category") ?? "", from: sp.get("from") ?? "", to: sp.get("to") ?? "" });

  function set(key: "category" | "from" | "to", v: string) {
    const p = new URLSearchParams(sp.toString());
    if (v) p.set(key, v);
    else p.delete(key);
    const qs = p.toString();
    startTransition(() => {
      setVals({ ...vals, [key]: v });
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select
        value={vals.category}
        onChange={(v) => set("category", v)}
        aria-label="Categoría"
        placeholder="Todas las categorías"
        size="sm"
        className="h-9 w-52"
        options={[{ value: "", label: "Todas las categorías" }, ...categories.map((c) => ({ value: c.id, label: c.name }))]}
      />
      <DatePicker value={vals.from} onChange={(v) => set("from", v)} placeholder="Desde" aria-label="Desde" className="w-40" />
      <DatePicker value={vals.to} onChange={(v) => set("to", v)} placeholder="Hasta" aria-label="Hasta" className="w-40" />
    </div>
  );
}
