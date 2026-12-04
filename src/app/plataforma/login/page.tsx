import { PlatformCard } from "../platform-card";
import { PlatformLoginForm } from "./login-form";

// Sin enlaces a /recuperar ni a otras pantallas: el panel de plataforma no se enlaza con el sitio de las ONG.
export default function PlatformLoginPage() {
  return (
    <PlatformCard title="Plataforma" subtitle="Ingresá con tu cuenta de administración de la plataforma.">
      <PlatformLoginForm />
    </PlatformCard>
  );
}
