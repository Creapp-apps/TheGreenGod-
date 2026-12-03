import type { MockId } from "@/lib/publico/guias";

// Pantallas ilustrativas (no son capturas reales): muestran dónde mirar y qué tocar en cada paso.
// Los números rojos marcan los elementos que menciona el texto del paso.

function Frame({ url, children }: { url: string; children: React.ReactNode }) {
  return (
    <figure className="overflow-hidden rounded-xl border border-pub-line-dark bg-pub-night shadow-lg shadow-black/30">
      <div className="flex items-center gap-2 border-b border-pub-line-dark bg-pub-night-2 px-3 py-2">
        <span className="flex gap-1.5" aria-hidden="true">
          <i className="size-2.5 rounded-full bg-red-400/80" />
          <i className="size-2.5 rounded-full bg-amber-300/80" />
          <i className="size-2.5 rounded-full bg-emerald-400/80" />
        </span>
        <span className="min-w-0 flex-1 truncate rounded-md bg-pub-night px-3 py-1 text-xs text-pub-on-night-dim">{url}</span>
      </div>
      <div className="bg-[#f4f7f5] p-4 text-[#14261e] sm:p-5">{children}</div>
      <figcaption className="border-t border-pub-line-dark bg-pub-night-2 px-3 py-2 text-center text-xs text-pub-on-night-dim">
        Representación ilustrativa. El diseño real del sitio puede variar.
      </figcaption>
    </figure>
  );
}

const Num = ({ n }: { n: number }) => (
  <span aria-hidden="true" className="ml-2 inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-red-600 text-[11px] font-bold text-[#ffffff]">
    {n}
  </span>
);
const Field = ({ label, value, n }: { label: string; value?: string; n?: number }) => (
  <div>
    <p className="mb-1 text-[11px] text-[#46594f]">{label}</p>
    <div className="flex items-center">
      <div className="h-8 flex-1 rounded border border-[#c9d6ce] bg-[#ffffff] px-2 text-xs leading-8 text-[#46594f]">{value}</div>
      {n ? <Num n={n} /> : null}
    </div>
  </div>
);
const Btn = ({ children, n, tone = "blue" }: { children: React.ReactNode; n?: number; tone?: "blue" | "green" | "ghost" }) => (
  <div className="flex items-center">
    <div
      className={
        "flex h-8 flex-1 items-center justify-center rounded text-xs font-medium " +
        (tone === "blue" ? "bg-[#1f6fb5] text-[#ffffff]" : tone === "green" ? "bg-[#2c7554] text-[#ffffff]" : "border border-[#c9d6ce] bg-[#ffffff] text-[#14261e]")
      }
    >
      {children}
    </div>
    {n ? <Num n={n} /> : null}
  </div>
);

export function GuideMock({ id }: { id: MockId }) {
  switch (id) {
    case "ma-inicio":
      return (
        <Frame url="https://mi.argentina.gob.ar">
          <div className="mx-auto max-w-xs space-y-3">
            <p className="text-center text-sm font-semibold text-[#1f6fb5]">Mi Argentina</p>
            <Field label="CUIL" value="20-XXXXXXXX-X" />
            <Field label="Contraseña" value="••••••••" />
            <Btn>Ingresar</Btn>
            <p className="text-center text-[11px] text-[#46594f]">¿No tenés cuenta?</p>
            <Btn n={1} tone="ghost">Creá tu cuenta</Btn>
          </div>
        </Frame>
      );
    case "ma-login":
      return (
        <Frame url="https://mi.argentina.gob.ar">
          <div className="mx-auto max-w-xs space-y-3">
            <p className="text-center text-sm font-semibold text-[#1f6fb5]">Mi Argentina</p>
            <Field label="CUIL" value="20-XXXXXXXX-X" />
            <Field label="Contraseña" value="••••••••" />
            <Btn n={1}>Ingresar</Btn>
            <p className="text-center text-[11px] text-[#46594f]">Esperá a ver tu perfil activo</p>
          </div>
        </Frame>
      );
    case "ma-datos":
      return (
        <Frame url="https://mi.argentina.gob.ar/registro">
          <div className="mx-auto max-w-sm space-y-3">
            <p className="text-sm font-semibold">Creá tu cuenta</p>
            <Field label="CUIL" value="20-XXXXXXXX-X" n={1} />
            <div className="grid grid-cols-2 gap-2">
              <Field label="Nombre" value="Como figura en el DNI" n={2} />
              <Field label="Apellido" value="Como figura en el DNI" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Sexo" value="Seleccioná" />
              <Field label="Fecha de nacimiento" value="DD/MM/AAAA" />
            </div>
            <Field label="Correo electrónico" value="tu@correo.com" n={3} />
          </div>
        </Frame>
      );
    case "rp-perfiles":
      return (
        <Frame url="https://reprocann.msal.gob.ar/home">
          <p className="mb-3 text-center text-xs text-[#46594f]">Seleccioná un perfil para operar en el registro</p>
          <div className="grid grid-cols-2 gap-2 text-[11px] sm:grid-cols-3">
            <div className="rounded-lg border-2 border-[#2c7554] bg-[#ffffff] p-2.5">
              <p className="font-semibold">Paciente y/o Autocultivador</p>
              <p className="mt-1 text-[#46594f]">Persona en tratamiento con fórmulas con cannabis medicinal.</p>
              <p className="mt-2 inline-flex items-center font-semibold text-[#2c7554]">Elegí este perfil<Num n={1} /></p>
            </div>
            {["Responsable", "Profesional"].map((t) => (
              <div key={t} className="rounded-lg border border-[#c9d6ce] bg-[#ffffff] p-2.5 opacity-60">
                <p className="font-semibold">{t}</p>
              </div>
            ))}
            {["Tercero Cultivador", "ONG"].map((t) => (
              <div key={t} className="rounded-lg border-2 border-red-500 bg-[#ffffff] p-2.5">
                <p className="flex items-center justify-between font-semibold">{t}<span className="text-red-600">✕</span></p>
                <p className="mt-1 text-red-700">No elijas este perfil</p>
              </div>
            ))}
          </div>
        </Frame>
      );
    case "rp-registro":
      return (
        <Frame url="https://reprocann.msal.gob.ar/paciente/registro">
          <div className="mx-auto max-w-sm space-y-3">
            <p className="text-sm font-semibold">Registro de paciente</p>
            <div className="rounded border border-[#c9d6ce] bg-[#ffffff] p-2 text-xs">
              <p className="flex items-center font-semibold">Identificación<Num n={1} /></p>
              <p className="mt-1 text-[11px] text-[#46594f]">Verificá que tus datos personales sean correctos.</p>
            </div>
            <div className="rounded border border-[#c9d6ce] bg-[#ffffff] p-2 text-xs">
              <p className="flex items-center font-semibold">Domicilio<Num n={2} /></p>
              <p className="mt-1 text-[11px] text-[#46594f]">Provincia, localidad, calle y número.</p>
            </div>
            <div className="rounded border border-[#c9d6ce] bg-[#ffffff] p-2 text-xs">
              <p className="flex items-center font-semibold">Datos de contacto<Num n={3} /></p>
              <p className="mt-1 text-[11px] text-[#46594f]">Correo y celular: obligatorios (*).</p>
            </div>
          </div>
        </Frame>
      );
    case "rp-cultivo":
      return (
        <Frame url="https://reprocann.msal.gob.ar/paciente/registro">
          <div className="mx-auto max-w-sm space-y-3">
            <p className="text-sm font-semibold">Tipo de cultivo</p>
            <div>
              <p className="mb-1 text-[11px] text-[#46594f]">Tipo de cultivo *</p>
              <div className="flex items-center">
                <div className="h-8 flex-1 rounded border-2 border-[#2c7554] bg-[#ffffff] px-2 text-xs leading-8">Autocultivo</div>
                <Num n={1} />
              </div>
              <p className="mt-1 text-[11px] text-red-700">✕ No elijas “Otro”: delega el cultivo y el trámite queda trabado.</p>
            </div>
            <Field label="Capacidad de cultivo *" value="9 (plantas en floración)" n={2} />
            <Btn n={3} tone="green">Registrar</Btn>
          </div>
        </Frame>
      );
    case "rp-confirmar":
      return (
        <Frame url="https://reprocann.msal.gob.ar/paciente/registro">
          <div className="mx-auto max-w-sm space-y-3">
            <Field label="Tipo de cultivo *" value="Autocultivo" />
            <Field label="Capacidad de cultivo *" value="9 (plantas en floración)" />
            <Btn n={1} tone="green">Registrar</Btn>
          </div>
        </Frame>
      );
    case "rp-codigo":
      return (
        <Frame url="https://reprocann.msal.gob.ar/paciente/profile">
          <div className="mx-auto max-w-sm space-y-3">
            <p className="text-sm font-semibold">Identificación</p>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Apellidos" value="XXXXXXXX" />
              <Field label="Nombres" value="XXXXXXXX" />
            </div>
            <div className="rounded border-2 border-dashed border-red-500 p-1">
              <Field label="Código de vinculación" value="tu código" n={1} />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Btn n={2} tone="ghost">Captura del código</Btn>
              <Btn n={3} tone="ghost">Comprobante de pago</Btn>
            </div>
          </div>
        </Frame>
      );
  }
}
