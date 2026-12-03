import { MobileScreen, PageHeader } from "@/components/mobile";

export default function AccesoDenegadoPage() {
  return (
    <MobileScreen className="bg-pub-mist md:bg-pub-mist">
      <PageHeader title="Acceso denegado" />
      <main className="flex flex-1 flex-col items-center justify-center px-4 pb-16 text-center">
        <p className="max-w-xs text-base leading-snug text-m-body">
          No tenés permiso para ver esta sección. Si creés que se trata de un error, contactá a un administrador.
        </p>
      </main>
    </MobileScreen>
  );
}
