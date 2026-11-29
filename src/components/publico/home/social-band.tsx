const ITEMS = [
  { t: "Médicos del REFEPS", d: "Profesionales con matrícula verificable." },
  { t: "Ley 27.350", d: "Todo dentro del marco legal vigente." },
  { t: "Confidencialidad", d: "Tus datos de salud, con reserva (Ley 25.326)." },
];

// Respaldos no numéricos: usamos cifras reales recién cuando las tengamos (spec 5.2).
export function SocialBand() {
  return (
    <section className="border-y border-pub-line-dark bg-pub-night-2">
      <dl className="mx-auto grid max-w-6xl gap-6 px-4 py-8 sm:grid-cols-3 sm:px-6">
        {ITEMS.map((i) => (
          <div key={i.t}>
            <dt className="font-semibold text-pub-lime">{i.t}</dt>
            <dd className="mt-1 text-sm text-pub-on-night-dim">{i.d}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
