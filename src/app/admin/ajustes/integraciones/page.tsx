import { redirect } from "next/navigation";

// Sección oculta a la ONG: la gestiona el equipo de MiONG (soporte IT / alta de cliente).
export default function Page() {
  redirect("/admin/ajustes");
}
