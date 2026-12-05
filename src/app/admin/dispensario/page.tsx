import { redirect } from "next/navigation";

// Sección retirada del panel. Los datos (tabla dispensations) y el comprobante siguen intactos.
export default function Page() {
  redirect("/admin");
}
