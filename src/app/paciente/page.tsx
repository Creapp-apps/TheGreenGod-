import { getPatientSession } from "@/lib/paciente/session";
import { PatientApp } from "@/components/paciente/patient-app";
import { codigoRequerido } from "./actions";
import { LoginForm } from "@/components/paciente/login-form";

export default async function PacientePage() {
  const me = await getPatientSession();
  if (!me) return <LoginForm sinCodigo={!(await codigoRequerido())} />;
  return (
    <PatientApp
      me={{ firstName: me.firstName, lastName: me.lastName, dni: me.dni, legajo: me.legajo, phone: me.phone, email: me.email, reprocannVence: me.reprocannVence }}
    />
  );
}
