"use client";

import { useState } from "react";
import { AR_MOBILE_PREFIX, buildArPhone, digitsOnly } from "@/lib/phone/ar-phone";

const BOX = {
  // Formularios claros que viven dentro de `.pub-dark` (reserva de turnos).
  scope:
    "max-md:min-h-[50px] max-md:rounded-xl max-md:px-4 max-md:font-medium rounded-md border border-pub-line bg-white px-3 py-2.5 text-base text-pub-ink placeholder:text-pub-muted/70 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-pub-green-700 aria-[invalid=true]:border-red-700",
  // Formularios sobre fondo noche (contacto, asociación).
  night:
    "max-md:min-h-[50px] max-md:rounded-xl max-md:px-4 max-md:font-medium rounded-md border border-pub-line-dark bg-pub-night px-3 py-2.5 text-base text-pub-on-night placeholder:text-pub-on-night-dim/70 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-pub-lime aria-[invalid=true]:border-red-500",
} as const;

/**
 * Teléfono celular argentino en tres partes: prefijo fijo (+54 9), código de área y número.
 * Solo acepta dígitos y emite el valor final ("+549…") para que el paciente no pueda mezclar 0, 15 o letras.
 */
export function PhoneField({
  id,
  onValue,
  invalid,
  describedBy,
  tone = "scope",
}: {
  id: string;
  /** Valor combinado ("" mientras falte área o número). */
  onValue: (value: string) => void;
  invalid?: boolean;
  describedBy?: string;
  tone?: keyof typeof BOX;
}) {
  // Sin el relleno ancho de móvil (px-4): en una columna angosta dejaba el número aplastado e ilegible. El relleno va por campo.
  const box = BOX[tone].replace("max-md:px-4 ", "").replace("px-3 ", "");
  const [area, setArea] = useState("");
  const [num, setNum] = useState("");

  const update = (a: string, n: string) => {
    setArea(a);
    setNum(n);
    // Incompleto (solo área o solo número) se emite igual, para que la validación lo marque en vez de perderlo.
    onValue(buildArPhone(a, n) || (a || n ? `${AR_MOBILE_PREFIX}${digitsOnly(a)}${n}` : ""));
  };

  return (
    <div className="flex min-w-0 items-stretch gap-1.5" role="group" aria-label="Teléfono celular">
      <span
        className={`${box} flex shrink-0 select-none items-center whitespace-nowrap px-3 text-pub-muted max-md:text-[15px]`}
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
        className={`${box} w-[4.5rem] shrink-0 px-1 text-center`}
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
        className={`${box} min-w-[6.5rem] flex-1 px-3`}
      />
    </div>
  );
}
