// Casos de IDOR de la app (spec §12.5) y lista de pendientes. Lo consume app-idor.db.test.ts junto con el
// inventario generado (app-inventory.ts): TODO entrypoint (Server Action o route handler) tiene que estar acá,
// o en IDOR_CASES (con su caso) o en IDOR_PENDING (con la tarea del plan de la Fase 3 que lo cubre).
// Cada tarea que migra un módulo (Tasks 11–18, 22, 23) saca sus filas de IDOR_PENDING, agrega sus casos a
// IDOR_CASES y sube IDOR_CURRENT_TASK. La Task 24 deja IDOR_PENDING vacío.
import type { Harness, Outcome } from "./app-harness";
import { expectNoEncontrado, spoofBody } from "./app-harness";
import { ROLE_KEYS, type Seeded } from "./fixtures";

/**
 * Caso de ataque de un entrypoint:
 * - `by-id`: recibe un id. Se corre con la sesión de A y cada id de `foreignIds` (de B, C y `_platform`):
 *   `expectDenied` recibe el Outcome (ver app-harness) y lanza si no es una denegación; B, C y `_platform` no cambian.
 *   Además se repite con headers/cookies de B inyectados y en los modos hostiles del arnés.
 * - `no-id`: no recibe ids (listados, altas). Después de correrlo, `assertScopedToA` verifica que solo tocó/vio A.
 * - `public`: sin datos de ONG ni sesión (justificación obligatoria).
 * - `platform`: solo del host de plataforma (justificación obligatoria).
 * - `fixed-tenant`: webhook o cron que opera sobre una ONG fija documentada (hoy LEGACY_INTEGRATION_TENANT_ID);
 *   `assert` prueba que no toca otras ONG (justificación obligatoria).
 */
export type IdorCase =
  | {
      kind: "by-id";
      run: (h: Harness, foreignId: string) => Promise<unknown>;
      foreignIds: (s: Seeded, h: Harness) => string[];
      expectDenied: (r: Outcome) => void;
    }
  | { kind: "no-id"; run: (h: Harness) => Promise<unknown>; assertScopedToA: (h: Harness) => Promise<void> }
  | { kind: "public"; reason: string }
  | { kind: "platform"; reason: string }
  | { kind: "fixed-tenant"; reason: string; assert: (h: Harness) => Promise<void> };

/** Última tarea del plan cerrada. Un pendiente de una tarea ≤ esta hace fallar el test (se olvidó migrarlo). */
export const IDOR_CURRENT_TASK = 10;

/** Tareas del plan de la Fase 3 que cubren IDOR (las únicas válidas en IDOR_PENDING). */
export const IDOR_ALLOWED_TASKS: readonly number[] = [11, 12, 13, 14, 15, 16, 17, 18, 22, 23, 24];

/** Usuarios de B y C (todos los roles) y el usuario de `_platform`: víctimas de las actions que reciben un userId. */
const foreignUserIds = (s: Seeded, h: Harness) => [
  ...(["B", "C"] as const).flatMap((k) => ROLE_KEYS.map((r) => s.users[`${k}:${r}`].id)),
  h.platformUserId,
];

const roles = () => import("@/app/admin/ajustes/roles/actions");
/** tenant_id/slug de B en el cuerpo: la action debe ignorarlos. */
const spoofB = (h: Harness) => spoofBody(h.tenantIdOf("B"), "ong-b");
const PW = "Iso-Idor-Pass-2030!";

const ROLES = "src/app/admin/ajustes/roles/actions.ts";

export const IDOR_CASES: Record<string, IdorCase> = {
  // Casos migrados de F2 (roles-idor.db.test.ts sigue igual). Acá corren con requirePermission REAL:
  // sesión de GoTrue del Presidente de A + headers firmados del proxy.
  [`${ROLES}#updateUserDetails`]: {
    kind: "by-id",
    run: async (h, id) => (await roles()).updateUserDetails(id, { full_name: "Pisado", email: "pisado@ong.test", ...spoofB(h) } as never),
    foreignIds: foreignUserIds,
    expectDenied: expectNoEncontrado,
  },
  [`${ROLES}#setUserPassword`]: {
    kind: "by-id",
    run: async (_h, id) => (await roles()).setUserPassword(id, PW),
    foreignIds: foreignUserIds,
    expectDenied: expectNoEncontrado,
  },
  [`${ROLES}#deleteUser`]: {
    kind: "by-id",
    run: async (_h, id) => (await roles()).deleteUser(id),
    foreignIds: foreignUserIds,
    expectDenied: expectNoEncontrado,
  },
  [`${ROLES}#setUserRole`]: {
    kind: "by-id",
    run: async (_h, id) => (await roles()).setUserRole(id, "medico"),
    foreignIds: foreignUserIds,
    expectDenied: expectNoEncontrado,
  },
  [`${ROLES}#setUserActive`]: {
    kind: "by-id",
    run: async (_h, id) => (await roles()).setUserActive(id, false),
    foreignIds: foreignUserIds,
    expectDenied: expectNoEncontrado,
  },
};

/**
 * Entrypoints sin caso todavía, con la tarea del plan que los cubre (tabla "Inventario de service_role" y
 * Task 24 del plan). Se generó del inventario el 2026-12-04; cada tarea borra sus filas al agregar los casos.
 */
export const IDOR_PENDING: Record<string, number> = {
  // src/app/(public)/actions.ts
  "src/app/(public)/actions.ts#getPublicAvailability": 12,
  "src/app/(public)/actions.ts#getPublicBookingSetup": 12,
  "src/app/(public)/actions.ts#getPublicDoctors": 12,
  "src/app/(public)/actions.ts#previewDeclaracion": 12,
  "src/app/(public)/actions.ts#publicBookAppointment": 12,
  "src/app/(public)/actions.ts#submitAsociacion": 12,
  "src/app/(public)/actions.ts#submitLead": 12,
  // src/app/(public)/asociarme/firmar/[token]/actions.ts
  "src/app/(public)/asociarme/firmar/[token]/actions.ts#previewByToken": 12,
  "src/app/(public)/asociarme/firmar/[token]/actions.ts#submitByToken": 12,
  // src/app/admin/actions.ts
  "src/app/admin/actions.ts#assignConversation": 16,
  "src/app/admin/actions.ts#getConversationMessages": 16,
  "src/app/admin/actions.ts#markConversationRead": 16,
  "src/app/admin/actions.ts#sendReply": 16,
  // src/app/admin/ajustes/actions.ts
  "src/app/admin/ajustes/actions.ts#getOrgSettings": 13,
  "src/app/admin/ajustes/actions.ts#saveOrgSettings": 13,
  // src/app/admin/ajustes/documentos/actions.ts
  "src/app/admin/ajustes/documentos/actions.ts#deleteOrgDocument": 13,
  "src/app/admin/ajustes/documentos/actions.ts#getOrgDocumentUrl": 13,
  "src/app/admin/ajustes/documentos/actions.ts#listOrgDocuments": 13,
  "src/app/admin/ajustes/documentos/actions.ts#uploadOrgDocument": 13,
  // src/app/admin/ajustes/imagenes/actions.ts
  "src/app/admin/ajustes/imagenes/actions.ts#getLandingMediaAdmin": 13,
  "src/app/admin/ajustes/imagenes/actions.ts#listLandingImages": 13,
  "src/app/admin/ajustes/imagenes/actions.ts#resetLandingSlot": 13,
  "src/app/admin/ajustes/imagenes/actions.ts#saveLandingSlot": 13,
  "src/app/admin/ajustes/imagenes/actions.ts#uploadLandingImage": 13,
  // src/app/admin/ajustes/roles/actions.ts
  "src/app/admin/ajustes/roles/actions.ts#createUser": 13,
  "src/app/admin/ajustes/roles/actions.ts#listOrgUsers": 13,
  // src/app/admin/ajustes/textos/actions.ts
  "src/app/admin/ajustes/textos/actions.ts#getCopyOverrides": 13,
  "src/app/admin/ajustes/textos/actions.ts#saveSiteCopy": 13,
  // src/app/admin/catalogo/actions.ts
  "src/app/admin/catalogo/actions.ts#deleteStrain": 14,
  "src/app/admin/catalogo/actions.ts#getStrain": 14,
  "src/app/admin/catalogo/actions.ts#listStrains": 14,
  "src/app/admin/catalogo/actions.ts#removeStrainImage": 14,
  "src/app/admin/catalogo/actions.ts#saveStrain": 14,
  "src/app/admin/catalogo/actions.ts#setStrainPublished": 14,
  "src/app/admin/catalogo/actions.ts#uploadStrainImage": 14,
  // src/app/admin/conversation-actions.ts
  "src/app/admin/conversation-actions.ts#closeConversation": 16,
  "src/app/admin/conversation-actions.ts#deleteConversation": 16,
  "src/app/admin/conversation-actions.ts#getDeleteChatInfo": 16,
  // src/app/admin/dispensario/[id]/ticket/route.ts
  "src/app/admin/dispensario/[id]/ticket/route.ts#GET": 15,
  // src/app/admin/dispensario/actions.ts
  "src/app/admin/dispensario/actions.ts#createDispensation": 24,
  "src/app/admin/dispensario/actions.ts#getMemberSummary": 24,
  "src/app/admin/dispensario/actions.ts#listDispensations": 24,
  "src/app/admin/dispensario/actions.ts#listStrainOptions": 24,
  "src/app/admin/dispensario/actions.ts#monthStartUtc": 24,
  "src/app/admin/dispensario/actions.ts#searchMembers": 24,
  "src/app/admin/dispensario/actions.ts#voidDispensation": 24,
  // src/app/admin/expedientes/actions.ts
  "src/app/admin/expedientes/actions.ts#advanceCaseStatus": 24,
  "src/app/admin/expedientes/actions.ts#createCase": 24,
  "src/app/admin/expedientes/actions.ts#getCase": 24,
  "src/app/admin/expedientes/actions.ts#listCases": 24,
  "src/app/admin/expedientes/actions.ts#listPendingEvents": 24,
  "src/app/admin/expedientes/actions.ts#updateCaseDetails": 24,
  // src/app/admin/expedientes/nuevo/page.tsx
  "src/app/admin/expedientes/nuevo/page.tsx#NuevoExpedientePage.onSubmit": 24,
  // src/app/admin/finanzas/actions.ts
  "src/app/admin/finanzas/actions.ts#createMovement": 24,
  "src/app/admin/finanzas/actions.ts#createTransfer": 24,
  "src/app/admin/finanzas/actions.ts#getCaja": 24,
  "src/app/admin/finanzas/actions.ts#listAccounts": 24,
  "src/app/admin/finanzas/actions.ts#listCuotas": 24,
  "src/app/admin/finanzas/actions.ts#registerPayment": 24,
  // src/app/admin/finanzas/insumos/actions.ts
  "src/app/admin/finanzas/insumos/actions.ts#adjustStock": 15,
  "src/app/admin/finanzas/insumos/actions.ts#createPurchase": 15,
  "src/app/admin/finanzas/insumos/actions.ts#createSupplier": 15,
  "src/app/admin/finanzas/insumos/actions.ts#createSupply": 15,
  "src/app/admin/finanzas/insumos/actions.ts#getReceiptUrl": 15,
  "src/app/admin/finanzas/insumos/actions.ts#listPurchases": 15,
  "src/app/admin/finanzas/insumos/actions.ts#listSuppliers": 15,
  "src/app/admin/finanzas/insumos/actions.ts#listSupplies": 15,
  "src/app/admin/finanzas/insumos/actions.ts#setSupplyActive": 15,
  "src/app/admin/finanzas/insumos/actions.ts#updateSupplyMin": 15,
  // src/app/admin/inbox-data.ts
  "src/app/admin/inbox-data.ts#getInbox": 24,
  // src/app/admin/leads-lista/actions.ts
  "src/app/admin/leads-lista/actions.ts#addLeadNote": 15,
  "src/app/admin/leads-lista/actions.ts#assignLead": 15,
  "src/app/admin/leads-lista/actions.ts#deleteLead": 15,
  "src/app/admin/leads-lista/actions.ts#getAssignableUsers": 15,
  "src/app/admin/leads-lista/actions.ts#getLeadDetail": 15,
  "src/app/admin/leads-lista/actions.ts#getLeadDrawerData": 15,
  "src/app/admin/leads-lista/actions.ts#getLeads": 15,
  "src/app/admin/leads-lista/actions.ts#setLeadStatus": 15,
  "src/app/admin/leads-lista/actions.ts#updateLead": 15,
  // src/app/admin/leads/[id]/declaracion/route.ts
  "src/app/admin/leads/[id]/declaracion/route.ts#GET": 24,
  // src/app/admin/leads/assign-actions.ts
  "src/app/admin/leads/assign-actions.ts#assignTo": 24,
  "src/app/admin/leads/assign-actions.ts#claimConversation": 24,
  // src/app/admin/medicos/[id]/page.tsx
  "src/app/admin/medicos/[id]/page.tsx#MedicoDetallePage.onAddTimeOff": 14,
  "src/app/admin/medicos/[id]/page.tsx#MedicoDetallePage.onRemoveTimeOff": 14,
  "src/app/admin/medicos/[id]/page.tsx#MedicoDetallePage.onSubmit": 14,
  "src/app/admin/medicos/[id]/page.tsx#MedicoDetallePage.saveAvailability": 14,
  "src/app/admin/medicos/[id]/page.tsx#MedicoDetallePage.toggleActive": 14,
  // src/app/admin/medicos/actions.ts
  "src/app/admin/medicos/actions.ts#addTimeOff": 14,
  "src/app/admin/medicos/actions.ts#deleteDoctor": 14,
  "src/app/admin/medicos/actions.ts#getDoctor": 14,
  "src/app/admin/medicos/actions.ts#getDoctorDeleteImpact": 14,
  "src/app/admin/medicos/actions.ts#listDoctors": 14,
  "src/app/admin/medicos/actions.ts#removeDoctorPhoto": 14,
  "src/app/admin/medicos/actions.ts#removeTimeOff": 14,
  "src/app/admin/medicos/actions.ts#setDoctorActive": 14,
  "src/app/admin/medicos/actions.ts#setDoctorAvailability": 14,
  "src/app/admin/medicos/actions.ts#updateDoctor": 14,
  "src/app/admin/medicos/actions.ts#uploadDoctorPhoto": 14,
  // src/app/admin/mis-horarios/page.tsx
  "src/app/admin/mis-horarios/page.tsx#MisHorariosPage.onAddTimeOff": 14,
  "src/app/admin/mis-horarios/page.tsx#MisHorariosPage.onRemoveTimeOff": 14,
  "src/app/admin/mis-horarios/page.tsx#MisHorariosPage.saveAvailability": 14,
  // src/app/admin/socios/[id]/page.tsx
  "src/app/admin/socios/[id]/page.tsx#SocioDetallePage.onSubmit": 15,
  "src/app/admin/socios/[id]/page.tsx#SocioDetallePage.toggleStatus": 15,
  // src/app/admin/socios/actions.ts
  "src/app/admin/socios/actions.ts#createMember": 15,
  "src/app/admin/socios/actions.ts#deleteMember": 15,
  "src/app/admin/socios/actions.ts#getMember": 15,
  "src/app/admin/socios/actions.ts#listMembers": 15,
  "src/app/admin/socios/actions.ts#setMemberStatus": 15,
  "src/app/admin/socios/actions.ts#updateMember": 15,
  // src/app/admin/socios/convert-actions.ts
  "src/app/admin/socios/convert-actions.ts#convertLeadToMember": 24,
  "src/app/admin/socios/convert-actions.ts#getConvertPrefill": 24,
  // src/app/admin/socios/nuevo/page.tsx
  "src/app/admin/socios/nuevo/page.tsx#NuevoSocioPage.onSubmit": 15,
  // src/app/admin/turnos/actions.ts
  "src/app/admin/turnos/actions.ts#bookAppointment": 15,
  "src/app/admin/turnos/actions.ts#deleteAppointment": 15,
  "src/app/admin/turnos/actions.ts#getAppointment": 15,
  "src/app/admin/turnos/actions.ts#getContactNames": 15,
  "src/app/admin/turnos/actions.ts#getDoctorAgenda": 15,
  "src/app/admin/turnos/actions.ts#getFreeSlots": 15,
  "src/app/admin/turnos/actions.ts#getLinkCodes": 15,
  "src/app/admin/turnos/actions.ts#getRescheduleSlots": 15,
  "src/app/admin/turnos/actions.ts#listAppointments": 15,
  "src/app/admin/turnos/actions.ts#rescheduleAppointment": 15,
  "src/app/admin/turnos/actions.ts#searchContacts": 15,
  "src/app/admin/turnos/actions.ts#setAppointmentStatus": 15,
  "src/app/admin/turnos/actions.ts#updateAppointmentDetails": 15,
  // src/app/api/admin/badges/route.ts
  "src/app/api/admin/badges/route.ts#GET": 24,
  // src/app/api/cron/inactividad/route.ts
  "src/app/api/cron/inactividad/route.ts#GET": 17,
  // src/app/api/cron/instagram-sync/route.ts
  "src/app/api/cron/instagram-sync/route.ts#GET": 17,
  // src/app/api/cron/limpiar-borradores/route.ts
  "src/app/api/cron/limpiar-borradores/route.ts#GET": 17,
  // src/app/api/webhooks/meta/route.ts
  "src/app/api/webhooks/meta/route.ts#GET": 16,
  "src/app/api/webhooks/meta/route.ts#POST": 16,
  // src/app/invitacion/[token]/actions.ts
  "src/app/invitacion/[token]/actions.ts#setPassword": 24,
  // src/app/login/actions.ts
  "src/app/login/actions.ts#signIn": 24,
  "src/app/login/actions.ts#signOut": 24,
  // src/app/plataforma/login/actions.ts
  "src/app/plataforma/login/actions.ts#platformSignIn": 24,
  "src/app/plataforma/login/actions.ts#platformSignOut": 24,
  // src/app/plataforma/mfa/actions.ts
  "src/app/plataforma/mfa/actions.ts#startEnroll": 24,
  "src/app/plataforma/mfa/actions.ts#verifyMfa": 24,
  // src/app/recuperar/actions.ts
  "src/app/recuperar/actions.ts#requestPasswordReset": 24,
};
