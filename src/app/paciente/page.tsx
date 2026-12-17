import { getPatientSession } from "@/lib/paciente/session";
import { PatientApp } from "@/components/paciente/patient-app";
import { getTenantDb } from "@/lib/tenant/db";
import { loadPlans } from "@/lib/paciente/plans-store";
import { leerMembresia } from "@/lib/paciente/membresia";
import { membresiaVigente, offeredPlans } from "@/lib/paciente/plans";
import { codigoRequerido } from "./actions";
import { LoginPortal } from "@/components/paciente/login-portal";

export default async function PacientePage() {
  const me = await getPatientSession();
  if (!me) return <LoginPortal sinCodigo={!(await codigoRequerido())} />;
  const db = getTenantDb(me.tenantId);
  const [plans, membresia] = await Promise.all([loadPlans(db), leerMembresia(db, me.memberId)]);
  const vigente = membresiaVigente(membresia.slug, plans);
  return (
    <PatientApp
      me={{ firstName: me.firstName, lastName: me.lastName, dni: me.dni, legajo: me.legajo, phone: me.phone, email: me.email, reprocannVence: me.reprocannVence, membershipSlug: vigente?.slug ?? null, needsMembership: membresia.habilitada && !vigente && offeredPlans(plans).length > 0 }}
    />
  );
}
