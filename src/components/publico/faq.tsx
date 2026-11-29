const ITEMS = [
  {
    q: "¿Cuánto tarda el trámite?",
    a: "El plazo de aprobación depende del Ministerio de Salud de la Nación y no podemos fijarlo ni garantizarlo. Nosotros nos ocupamos de que tu solicitud se cargue completa y correcta para evitar demoras evitables.",
  },
  {
    q: "¿Cuánto cuesta?",
    a: "El trámite ante el Estado es gratuito. El club cobra la consulta médica y la gestión del trámite; te informamos el valor antes de que confirmes tu turno.",
  },
  {
    q: "¿Qué cubre el REPROCANN?",
    a: "Es el registro previsto en el marco de la Ley 27.350 para personas que usan cannabis con fines medicinales bajo indicación médica. Según lo autorizado, permite el cultivo de hasta 9 plantas, la elaboración de aceites y el traslado. La autorización tiene una vigencia de 3 años.",
  },
  {
    q: "¿Quién me atiende?",
    a: "Profesionales médicos inscriptos en el REFEPS (Registro Federal de Profesionales de la Salud).",
  },
  {
    q: "¿Mis datos están protegidos?",
    a: "Tratamos tus datos con confidencialidad y solo con tu consentimiento, conforme a la Ley 25.326. Podés leer los detalles en la política de privacidad.",
  },
];

export function Faq() {
  return (
    <div className="divide-y divide-pub-line border-y border-pub-line">
      {ITEMS.map((item) => (
        <details key={item.q} className="group py-4">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 rounded-sm font-medium text-pub-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-green-700 [&::-webkit-details-marker]:hidden">
            {item.q}
            <span
              aria-hidden="true"
              className="text-xl leading-none text-pub-green-700 transition-transform group-open:rotate-45"
            >
              +
            </span>
          </summary>
          <p className="mt-2 max-w-prose leading-relaxed text-pub-muted">{item.a}</p>
        </details>
      ))}
    </div>
  );
}
