"use client";

import { useState } from "react";
import { AR_MOBILE_PREFIX, buildArPhone, digitsOnly } from "@/lib/phone/ar-phone";

const box =
  "rounded-md border border-pub-line bg-white px-3 py-2.5 text-base text-pub-ink placeholder:text-pub-muted/70 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-pub-green-700 aria-[invalid=true]:border-red-700";

/**
 * Teléfono celular argentino en tres partes: prefijo fijo (+54 9), código de área y número.
 * Solo acepta dígitos y emite el valor final ("+549…") para que el paciente no pueda mezclar 0, 15 o letras.
 */
export function PhoneField({
  id,
  onValue,
  invalid,
  describedBy,
}: {
  id: string;
  /** Valor combinado ("" mientras falte área o número). */
  onValue: (value: string) => void;
  invalid?: boolean;
  describedBy?: string;
}) {
  const [area, setArea] = useState("");
  const [num, setNum] = useState("");

  const update = (a: string, n: string) => {
    setArea(a);
    setNum(n);
    onValue(buildArPhone(a, n));
  };

  return (
    <div className="flex items-stretch gap-2" role="group" aria-label="Teléfono celular">
      <span
        className={`${box} flex shrink-0 select-none items-center text-pub-muted`}
        aria-label="Prefijo de Argentina, celular"
        title="Argentina, celular"
      >
        {AR_MOBILE_PREFIX.replace("+549", "+54 9")}
      </span>
      <input
        id={id}
        type="tel"
        inputMode="numeric"
        autoComplete="tel-area-code"
        maxLength={4}
        placeholder="Área"
        aria-label="Código de área, sin 0"
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        value={area}
        onChange={(e) => update(digitsOnly(e.target.value).replace(/^0+/, "").slice(0, 4), num)}
        className={`${box} w-20 text-center`}
      />
      <input
        type="tel"
        inputMode="numeric"
        autoComplete="tel-local"
        maxLength={8}
        placeholder="Número"
        aria-label="Número, sin 15"
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        value={num}
        onChange={(e) => update(area, digitsOnly(e.target.value).slice(0, 8))}
        className={`${box} min-w-0 flex-1`}
      />
    </div>
  );
}
