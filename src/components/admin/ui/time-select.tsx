"use client";

import { useMemo } from "react";
import { Select } from "./select";

type Props = {
  value: string;
  onChange: (value: string) => void;
  /** Paso en minutos de las opciones (default 15). */
  step?: number;
  disabled?: boolean;
  id?: string;
  "aria-label"?: string;
  className?: string;
};

// Selector de hora con la estética del panel (reemplaza <input type="time">).
// Si el valor actual no cae en la grilla (ej. 09:10), se agrega como opción para no perderlo.
export function TimeSelect({ value, onChange, step = 15, ...rest }: Props) {
  const options = useMemo(() => {
    const list: { value: string; label: string }[] = [];
    for (let m = 0; m < 24 * 60; m += step) {
      const t = `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
      list.push({ value: t, label: t });
    }
    const v = value?.slice(0, 5) ?? "";
    if (v && !list.some((o) => o.value === v)) {
      list.push({ value: v, label: v });
      list.sort((a, b) => a.value.localeCompare(b.value));
    }
    return list;
  }, [step, value]);

  return (
    <Select
      value={value?.slice(0, 5) ?? ""}
      onChange={onChange}
      options={options}
      placeholder="--:--"
      {...rest}
    />
  );
}
