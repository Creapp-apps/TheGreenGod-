"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { parseTags } from "@/lib/catalogo/strain";

// Etiquetas con chips: se agregan con Enter o coma, se quitan con la X o Backspace.
// Sin valores prefijados: el campo acepta cualquier texto. `suggestions` es opcional (atajos de un clic).
export function TagInput({
  value,
  onChange,
  suggestions = [],
  placeholder,
  id,
}: {
  value: string[];
  onChange: (v: string[]) => void;
  suggestions?: string[];
  placeholder?: string;
  id?: string;
}) {
  const [draft, setDraft] = useState("");
  const add = (raw: string) => {
    const next = parseTags([...value, raw].join(","));
    onChange(next);
    setDraft("");
  };
  const remaining = suggestions.filter((s) => !value.some((v) => v.toLowerCase() === s.toLowerCase()));

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5 rounded-md border border-neutral-300 bg-white px-2 py-1.5 focus-within:border-neutral-900 focus-within:ring-3 focus-within:ring-neutral-900/10">
        {value.map((t) => (
          <span key={t} className="inline-flex items-center gap-1 rounded-full bg-neutral-900 px-2.5 py-0.5 text-xs text-white">
            {t}
            <button type="button" aria-label={`Quitar ${t}`} onClick={() => onChange(value.filter((v) => v !== t))}>
              <X className="size-3" />
            </button>
          </span>
        ))}
        <input
          id={id}
          value={draft}
          onChange={(e) => (e.target.value.endsWith(",") ? add(e.target.value) : setDraft(e.target.value))}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (draft.trim()) add(draft);
            } else if (e.key === "Backspace" && !draft && value.length) onChange(value.slice(0, -1));
          }}
          onBlur={() => draft.trim() && add(draft)}
          placeholder={value.length ? "" : placeholder}
          className="min-w-24 flex-1 bg-transparent px-1 py-0.5 text-sm outline-none"
        />
      </div>
      {remaining.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {remaining.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => add(s)}
              className="rounded-full border border-dashed border-neutral-300 px-2 py-0.5 text-xs text-neutral-600 hover:border-neutral-900 hover:text-neutral-900"
            >
              + {s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
