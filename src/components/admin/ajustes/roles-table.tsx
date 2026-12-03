"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, UserPlus, X } from "lucide-react";
import { inviteUser, setUserActive, setUserRole, type OrgUser } from "@/app/admin/ajustes/roles/actions";
import { Select } from "@/components/admin/ui/select";
import { ROLES, ROLE_LABEL, type Role } from "@/lib/auth/permissions";
import { roleErrorMessage } from "./role-messages";

export type DoctorOption = { id: string; full_name: string };

const roleOptions = (withPaciente: boolean) =>
  ROLES.filter((r) => withPaciente || r !== "paciente").map((r) => ({ value: r, label: ROLE_LABEL[r] }));

const fmtDate = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeStyle: "short" }).format(new Date(iso)) : "Nunca";

function Row({
  user,
  isMe,
  doctors,
  takenDoctorIds,
  onError,
}: {
  user: OrgUser;
  isMe: boolean;
  doctors: DoctorOption[];
  takenDoctorIds: Set<string>;
  onError: (msg: string | null) => void;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [role, setRole] = useState<Role>(user.role);
  const [doctorId, setDoctorId] = useState<string>(user.doctor_id ?? "");
  const dirty = role !== user.role || (role === "medico" && doctorId !== (user.doctor_id ?? ""));
  const freeDoctors = doctors.filter((d) => !takenDoctorIds.has(d.id) || d.id === user.doctor_id);

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>) =>
    start(async () => {
      onError(null);
      const res = await fn();
      if (!res.ok) onError(roleErrorMessage(res.error));
      else router.refresh();
    });

  return (
    <tr className={user.active ? "" : "bg-neutral-50 text-neutral-500"}>
      <td className="px-3 py-2">
        <p className="font-medium">
          {user.full_name || "Sin nombre"} {isMe && <span className="text-xs font-normal text-neutral-500">(vos)</span>}
        </p>
        <p className="text-xs text-neutral-500">{user.email ?? "—"}</p>
      </td>
      <td className="px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <Select
            aria-label={`Rol de ${user.full_name ?? user.email ?? "usuario"}`}
            size="sm"
            className="w-40"
            value={role}
            disabled={isMe || pending}
            onChange={(v) => setRole(v as Role)}
            options={roleOptions(true)}
          />
          {role === "medico" && (
            <Select
              aria-label="Ficha de médico"
              size="sm"
              className="w-48"
              value={doctorId}
              placeholder="Elegí la ficha"
              disabled={pending}
              onChange={setDoctorId}
              options={freeDoctors.map((d) => ({ value: d.id, label: d.full_name }))}
            />
          )}
          {dirty && (
            <button
              type="button"
              disabled={pending || (role === "medico" && !doctorId)}
              onClick={() => run(() => setUserRole(user.id, role, role === "medico" ? doctorId : null))}
              className="rounded-md bg-neutral-900 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-neutral-800 disabled:opacity-40"
            >
              {pending ? <Loader2 className="size-3.5 animate-spin" /> : "Guardar"}
            </button>
          )}
        </div>
      </td>
      <td className="px-3 py-2 text-xs">{fmtDate(user.last_sign_in_at)}</td>
      <td className="px-3 py-2">
        <button
          type="button"
          disabled={isMe || pending}
          onClick={() => run(() => setUserActive(user.id, !user.active))}
          className="rounded-md border border-neutral-300 px-2.5 py-1.5 text-xs hover:bg-neutral-100 disabled:opacity-40"
        >
          {user.active ? "Desactivar" : "Reactivar"}
        </button>
      </td>
    </tr>
  );
}

export function RolesTable({
  users,
  doctors,
  currentUserId,
}: {
  users: OrgUser[];
  doctors: DoctorOption[];
  currentUserId: string;
}) {
  const [error, setError] = useState<string | null>(null);
  const [inviting, setInviting] = useState(false);
  const taken = new Set(users.map((u) => u.doctor_id).filter((x): x is string => !!x));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-sm text-neutral-600">
          Asigná el rol de cada persona del equipo. Los cambios rigen desde su próximo movimiento en el sistema.
        </p>
        <button
          type="button"
          onClick={() => setInviting(true)}
          className="inline-flex items-center gap-2 rounded-md bg-neutral-900 px-3 py-2 text-sm font-medium text-white hover:bg-neutral-800"
        >
          <UserPlus className="size-4" /> Invitar usuario
        </button>
      </div>
      {error && (
        <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-700">
          {error}
        </p>
      )}
      <div className="overflow-x-auto rounded-md border border-neutral-200">
        <table className="w-full text-left text-sm">
          <thead className="bg-neutral-50 text-xs text-neutral-500">
            <tr>
              <th className="px-3 py-2 font-medium">Persona</th>
              <th className="px-3 py-2 font-medium">Rol</th>
              <th className="px-3 py-2 font-medium">Último ingreso</th>
              <th className="px-3 py-2 font-medium">Estado</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100">
            {users.map((u) => (
              <Row
                key={u.id}
                user={u}
                isMe={u.id === currentUserId}
                doctors={doctors}
                takenDoctorIds={taken}
                onError={setError}
              />
            ))}
          </tbody>
        </table>
      </div>
      {inviting && <InviteDialog doctors={doctors.filter((d) => !taken.has(d.id))} onClose={() => setInviting(false)} />}
    </div>
  );
}

function InviteDialog({ doctors, onClose }: { doctors: DoctorOption[]; onClose: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState<Role>("administracion");
  const [doctorId, setDoctorId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const input = "w-full rounded-md border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-neutral-900";

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    start(async () => {
      const res = await inviteUser({ email, full_name: name, role, doctor_id: role === "medico" ? doctorId : undefined });
      if (!res.ok) return setError(roleErrorMessage(res.error));
      setSent(true);
      router.refresh();
    });
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4"
      onClick={(e) => e.target === e.currentTarget && !pending && onClose()}
    >
      <form
        onSubmit={submit}
        role="dialog"
        aria-modal="true"
        aria-labelledby="inv-title"
        className="mt-16 w-full max-w-md space-y-4 rounded-lg bg-white p-5 shadow-xl"
      >
        <div className="flex items-start justify-between">
          <h2 id="inv-title" className="text-base font-semibold">
            Invitar usuario
          </h2>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="rounded-md p-1 hover:bg-neutral-100">
            <X className="size-4" />
          </button>
        </div>
        {sent ? (
          <div className="space-y-3">
            <p className="rounded-md bg-emerald-50 p-3 text-sm text-emerald-800">
              Listo: le enviamos un email a <strong>{email}</strong> para que elija su contraseña.
            </p>
            <button type="button" onClick={onClose} className="rounded-md border border-neutral-300 px-3 py-2 text-sm hover:bg-neutral-100">
              Cerrar
            </button>
          </div>
        ) : (
          <>
            <label className="block space-y-1 text-sm">
              <span className="text-neutral-600">Nombre y apellido</span>
              <input value={name} onChange={(e) => setName(e.target.value)} className={input} required />
            </label>
            <label className="block space-y-1 text-sm">
              <span className="text-neutral-600">Email</span>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={input} required />
            </label>
            <div className="space-y-1 text-sm">
              <span className="text-neutral-600">Rol</span>
              <Select aria-label="Rol" value={role} onChange={(v) => setRole(v as Role)} options={roleOptions(false)} />
            </div>
            {role === "medico" && (
              <div className="space-y-1 text-sm">
                <span className="text-neutral-600">Ficha de médico</span>
                <Select
                  aria-label="Ficha de médico"
                  value={doctorId}
                  onChange={setDoctorId}
                  placeholder={doctors.length ? "Elegí la ficha" : "No hay fichas libres"}
                  options={doctors.map((d) => ({ value: d.id, label: d.full_name }))}
                />
              </div>
            )}
            {error && (
              <p role="alert" className="text-sm text-red-600">
                {error}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={onClose} disabled={pending} className="rounded-md border border-neutral-300 px-3 py-2 text-sm hover:bg-neutral-100">
                Cancelar
              </button>
              <button
                type="submit"
                disabled={pending || (role === "medico" && !doctorId)}
                className="inline-flex items-center gap-2 rounded-md bg-neutral-900 px-3 py-2 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-40"
              >
                {pending && <Loader2 className="size-4 animate-spin" />}
                Enviar invitación
              </button>
            </div>
          </>
        )}
      </form>
    </div>
  );
}
