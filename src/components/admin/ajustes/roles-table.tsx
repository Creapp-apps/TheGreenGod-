"use client";

import { SuccessFlash } from "@/components/admin/ui/success-flash";
import { SuccessModal } from "@/components/admin/ui/success-modal";
import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, MotionConfig } from "motion/react";
import { SlideOverPanel } from "@/components/admin/ui/animated-modal";
import { Copy, Eye, EyeOff, KeyRound, Loader2, Mail, Pencil, RefreshCw, Trash2, UserPlus, X } from "lucide-react";
import {
  createUser,
  deleteUser,
  setUserActive,
  setUserPassword,
  setUserRole,
  updateUserDetails,
  type OrgUser,
} from "@/app/admin/ajustes/roles/actions";
import { HoldToConfirmButton } from "@/components/admin/ui/hold-to-confirm-button";
import { generatePassword, PASSWORD_MIN } from "@/lib/auth/password-rules";
import { Select } from "@/components/admin/ui/select";
import { ROLES, ROLE_LABEL, type Role } from "@/lib/auth/permissions";
import { cn } from "@/lib/utils";
import { roleErrorMessage } from "./role-messages";

const roleOptions = (withPaciente: boolean) =>
  ROLES.filter((r) => withPaciente || r !== "paciente").map((r) => ({ value: r, label: ROLE_LABEL[r] }));

const fmtDate = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeStyle: "short" }).format(new Date(iso)) : "Nunca";

function Row({
  user,
  isMe,
  onError,
  onEdit,
  onDelete,
}: {
  user: OrgUser;
  isMe: boolean;
  onError: (msg: string | null) => void;
  onEdit: (u: OrgUser) => void;
  onDelete: (u: OrgUser) => void;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [role, setRole] = useState<Role>(user.role);
  const dirty = role !== user.role;
  // Estado optimista: el switch responde al instante y vuelve atrás si falla.
  const [active, setActive] = useState(user.active);
  const [seenActive, setSeenActive] = useState(user.active);
  if (seenActive !== user.active) {
    setSeenActive(user.active);
    setActive(user.active);
  }

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>) =>
    start(async () => {
      onError(null);
      const res = await fn();
      if (!res.ok) onError(roleErrorMessage(res.error));
      else router.refresh();
    });

  return (
    <tr className={cn("transition-colors duration-300", active ? "" : "bg-neutral-50 text-neutral-500")}>
      <td className="px-3 py-2">
        <p className="font-medium">
          {user.full_name || "Sin nombre"} {isMe && <span className="text-xs font-normal text-neutral-500">(vos)</span>}
        </p>
        <p className="text-xs text-neutral-500">{user.email ?? "—"}</p>
        {user.invite_pending && (
          <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">
            <Mail className="size-3" aria-hidden="true" /> Invitación pendiente
          </span>
        )}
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
          {dirty && (
            <button
              type="button"
              disabled={pending}
              onClick={() => run(() => setUserRole(user.id, role))}
              className="rounded-md bg-neutral-900 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-neutral-800 disabled:opacity-40"
            >
              {pending ? <Loader2 className="size-3.5 animate-spin" /> : "Guardar"}
            </button>
          )}
        </div>
      </td>
      <td className="px-3 py-2 text-xs">{fmtDate(user.last_sign_in_at)}</td>
      <td className="px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onEdit(user)}
            className="inline-flex items-center gap-1 rounded-md border border-neutral-300 px-2.5 py-1.5 text-xs hover:bg-neutral-100"
          >
            <Pencil className="size-3" aria-hidden="true" /> Editar
          </button>
          <button
            type="button"
            role="switch"
            aria-checked={active}
            aria-label={`${active ? "Desactivar" : "Reactivar"} a ${user.full_name ?? user.email ?? "usuario"}`}
            disabled={isMe || pending}
            onClick={() => {
              const next = !active;
              setActive(next);
              onError(null);
              start(async () => {
                const res = await setUserActive(user.id, next);
                if (!res.ok) {
                  setActive(!next);
                  onError(roleErrorMessage(res.error));
                } else router.refresh();
              });
            }}
            className="group inline-flex items-center gap-2 rounded-full text-xs outline-none focus-visible:ring-3 focus-visible:ring-neutral-900/15 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <span
              aria-hidden="true"
              className={cn(
                "relative h-5 w-9 shrink-0 rounded-full transition-colors duration-300",
                active ? "bg-emerald-600" : "bg-neutral-300",
              )}
            >
              <span
                className={cn(
                  "absolute left-0.5 top-0.5 grid size-4 place-items-center rounded-full bg-white shadow transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]",
                  active && "translate-x-4",
                )}
              >
                {pending && <Loader2 className="size-3 animate-spin text-neutral-500" />}
              </span>
            </span>
            <span className={cn("w-[5.5rem] text-left transition-colors duration-300", active ? "font-medium text-emerald-700" : "text-neutral-500")}>
              {pending ? (active ? "Activando…" : "Desactivando…") : active ? "Activo" : "Inactivo"}
            </span>
          </button>
          <button
            type="button"
            disabled={isMe}
            onClick={() => onDelete(user)}
            aria-label={`Eliminar a ${user.full_name ?? user.email ?? "usuario"}`}
            className="inline-flex items-center gap-1 rounded-md border border-red-200 px-2.5 py-1.5 text-xs text-red-700 hover:bg-red-50 disabled:opacity-40"
          >
            <Trash2 className="size-3" aria-hidden="true" />
          </button>
        </div>
      </td>
    </tr>
  );
}

export function RolesTable({ users, currentUserId }: { users: OrgUser[]; currentUserId: string }) {
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<OrgUser | null>(null);
  const [deleting, setDeleting] = useState<OrgUser | null>(null);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-sm text-neutral-600">
          Creá las cuentas del equipo y asigná el rol de cada persona. Por defecto le mandamos una invitación por email para que elija su contraseña (si no la ve en su bandeja de entrada, que revise SPAM o PROMOCIONES). Los cambios rigen desde su próximo movimiento en el sistema.
        </p>
        <button
          type="button"
          onClick={() => setCreating(true)}
          className="inline-flex items-center gap-2 rounded-md bg-neutral-900 px-3 py-2 text-sm font-medium text-white hover:bg-neutral-800"
        >
          <UserPlus className="size-4" /> Crear usuario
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
              <th className="px-3 py-2 font-medium">Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100">
            {users.map((u) => (
              <Row
                key={u.id}
                user={u}
                isMe={u.id === currentUserId}
                onError={setError}
                onEdit={setEditing}
                onDelete={setDeleting}
              />
            ))}
          </tbody>
        </table>
      </div>
      <MotionConfig reducedMotion="user">
        <AnimatePresence>{creating && <CreateUserDialog key="create" onClose={() => setCreating(false)} />}</AnimatePresence>
        <AnimatePresence>{editing && <EditUserDialog key={`edit-${editing.id}`} user={editing} onClose={() => setEditing(null)} />}</AnimatePresence>
        <AnimatePresence>{deleting && <DeleteUserDialog key={`del-${deleting.id}`} user={deleting} onClose={() => setDeleting(null)} />}</AnimatePresence>
      </MotionConfig>
    </div>
  );
}

const inputCls = "w-full rounded-md border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-neutral-900";

/** Modal central flotante (criterio global). Se monta dentro de AnimatePresence para animar también la salida. */
function Modal({ title, titleId, onClose, busy, children }: { title: string; titleId: string; onClose: () => void; busy?: boolean; children: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, busy]);

  return (
    <SlideOverPanel labelledBy={titleId} busy={busy} onBackdrop={onClose}>
      <div className="space-y-4 p-5">
        <div className="flex items-start justify-between">
          <h2 id={titleId} className="text-base font-semibold">
            {title}
          </h2>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="rounded-md p-1 hover:bg-neutral-100">
            <X className="size-4" />
          </button>
        </div>
        {children}
      </div>
    </SlideOverPanel>
  );
}

/** Campo de contraseña con mostrar/ocultar, generar y copiar. */
function PasswordField({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  const [show, setShow] = useState(false);
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-1 text-sm">
      <label className="text-neutral-600" htmlFor="pw-field">
        {label}
      </label>
      <div className="flex gap-2">
        <input
          id="pw-field"
          type={show ? "text" : "password"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete="new-password"
          minLength={PASSWORD_MIN}
          className={inputCls}
        />
        <button type="button" onClick={() => setShow((v) => !v)} aria-label={show ? "Ocultar contraseña" : "Mostrar contraseña"} className="rounded-md border border-neutral-300 px-2.5 hover:bg-neutral-100">
          {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
        <button
          type="button"
          onClick={() => {
            onChange(generatePassword());
            setShow(true);
          }}
          aria-label="Generar contraseña"
          title="Generar contraseña"
          className="rounded-md border border-neutral-300 px-2.5 hover:bg-neutral-100"
        >
          <RefreshCw className="size-4" />
        </button>
        <button
          type="button"
          disabled={!value}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(value);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            } catch {
              /* sin permiso de portapapeles */
            }
          }}
          aria-label="Copiar contraseña"
          title={copied ? "Copiada" : "Copiar"}
          className="rounded-md border border-neutral-300 px-2.5 hover:bg-neutral-100 disabled:opacity-40"
        >
          <Copy className="size-4" />
        </button>
      </div>
      <p className="text-xs text-neutral-500">Al menos {PASSWORD_MIN} caracteres. Después se la comunicás a la persona.</p>
    </div>
  );
}

/** Botón para copiar un texto al portapapeles. */
function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch {
          /* sin permiso de portapapeles: el texto igual se puede seleccionar */
        }
      }}
      className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-neutral-300 px-2.5 py-1.5 text-xs hover:bg-neutral-100"
    >
      <Copy className="size-3.5" aria-hidden="true" /> {copied ? "Copiado" : label}
    </button>
  );
}

type Created =
  | { kind: "password"; email: string; password: string }
  | { kind: "invited"; email: string }
  | { kind: "link"; email: string; link: string };

function CreateUserDialog({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [invite, setInvite] = useState(true);
  const [role, setRole] = useState<Role>("administracion");
  const [matricula, setMatricula] = useState("");
  const [refeps, setRefeps] = useState("");
  const [especialidad, setEspecialidad] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<Created | null>(null);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    start(async () => {
      const res = await createUser({
        email,
        full_name: name,
        role,
        invite,
        password: invite ? undefined : password,
        doctor: role === "medico" ? { matricula, refeps, especialidad } : undefined,
      });
      if (!res.ok) return setError(roleErrorMessage(res.error));
      const shown = email.trim().toLowerCase();
      if (!invite) setCreated({ kind: "password", email: shown, password });
      else if (res.inviteLink) setCreated({ kind: "link", email: shown, link: res.inviteLink });
      else setCreated({ kind: "invited", email: shown });
      router.refresh();
    });
  }

  // Invitación enviada: el formulario se retira y entra el toast central de éxito. Al cerrarlo se espera su salida antes de desmontar.
  const invited = created?.kind === "invited" ? created : null;
  const [toastOpen, setToastOpen] = useState(true);
  const closeToast = () => {
    setToastOpen(false);
    window.setTimeout(onClose, 300);
  };

  return (
    <>
    {invited && (
      <SuccessModal
        open={toastOpen}
        onClose={closeToast}
        title="¡Enviamos la invitación!"
        message={`Le mandamos la invitación a ${invited.email}. Tiene 24 horas para elegir su contraseña desde el enlace. Si no la ve en su bandeja de entrada, que revise las carpetas SPAM o PROMOCIONES.`}
        duration={0}
      />
    )}
    <AnimatePresence>
    {!invited && (
    <Modal key="form" title="Crear usuario" titleId="cu-title" onClose={onClose} busy={pending}>
      {created ? (
        <div className="space-y-3">
          {created.kind === "password" && (
            <>
              <p className="rounded-md bg-emerald-50 p-3 text-sm text-emerald-800">Listo: la cuenta ya puede ingresar al sistema.</p>
              <dl className="space-y-1 rounded-md border border-neutral-200 p-3 text-sm">
                <div className="flex justify-between gap-3"><dt className="text-neutral-500">Email</dt><dd className="select-all font-medium">{created.email}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-neutral-500">Contraseña</dt><dd className="select-all font-mono font-medium">{created.password}</dd></div>
              </dl>
              <p className="text-xs text-neutral-500">Anotala ahora: por seguridad no se vuelve a mostrar. Si hace falta, podés definir una nueva desde “Editar”.</p>
            </>
          )}
          {created.kind === "link" && (
            <div className="space-y-2">
              <p role="alert" className="rounded-md bg-amber-50 p-3 text-sm text-amber-900">
                La cuenta quedó creada. No pudimos enviar el mail: copiá este enlace y mandáselo a la persona.
              </p>
              <div className="flex items-center gap-2 rounded-md border border-neutral-200 p-2">
                <code className="min-w-0 flex-1 select-all break-all text-xs">{created.link}</code>
                <CopyButton value={created.link} label="Copiar enlace" />
              </div>
              <p className="text-xs text-neutral-500">El enlace es para {created.email}, sirve una sola vez y vence en 24 horas. No se vuelve a mostrar.</p>
            </div>
          )}
          <button type="button" onClick={onClose} className="rounded-md border border-neutral-300 px-3 py-2 text-sm hover:bg-neutral-100">
            Cerrar
          </button>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <label className="block space-y-1 text-sm">
            <span className="text-neutral-600">Nombre y apellido</span>
            <input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} required />
          </label>
          <label className="block space-y-1 text-sm">
            <span className="text-neutral-600">Email de ingreso</span>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} required autoComplete="off" />
          </label>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" checked={invite} onChange={(e) => setInvite(e.target.checked)} className="mt-0.5 size-4 accent-neutral-900" />
            <span>
              <span className="font-medium">Enviar invitación por email</span>
              <span className="block text-xs text-neutral-500">
                {invite
                  ? "La persona recibe un enlace para elegir su contraseña (vence en 24 horas)."
                  : "Definís vos la contraseña inicial y se la comunicás a la persona."}
              </span>
            </span>
          </label>
          {!invite && <PasswordField value={password} onChange={setPassword} label="Contraseña" />}
          <div className="space-y-1 text-sm">
            <span className="text-neutral-600">Rol</span>
            <Select aria-label="Rol" value={role} onChange={(v) => setRole(v as Role)} options={roleOptions(false)} />
          </div>
          {role === "medico" && (
            <fieldset className="space-y-3 rounded-md border border-neutral-200 p-3">
              <legend className="px-1 text-xs font-medium text-neutral-600">Datos profesionales (se pueden completar después)</legend>
              <p className="text-xs text-neutral-500">
                Al crear la cuenta se crea también su ficha de médico: el nombre de arriba es el que se muestra en la agenda.
              </p>
              <label className="block space-y-1 text-sm">
                <span className="text-neutral-600">Matrícula</span>
                <input value={matricula} onChange={(e) => setMatricula(e.target.value)} className={inputCls} />
              </label>
              <label className="block space-y-1 text-sm">
                <span className="text-neutral-600">REFEPS</span>
                <input value={refeps} onChange={(e) => setRefeps(e.target.value)} className={inputCls} />
              </label>
              <label className="block space-y-1 text-sm">
                <span className="text-neutral-600">Especialidad</span>
                <input value={especialidad} onChange={(e) => setEspecialidad(e.target.value)} className={inputCls} />
              </label>
            </fieldset>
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
              disabled={pending}
              className="inline-flex items-center gap-2 rounded-md bg-neutral-900 px-3 py-2 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-40"
            >
              {pending && <Loader2 className="size-4 animate-spin" />}
              Crear usuario
            </button>
          </div>
        </form>
      )}
    </Modal>
    )}
    </AnimatePresence>
    </>
  );
}

function EditUserDialog({ user, onClose }: { user: OrgUser; onClose: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [name, setName] = useState(user.full_name ?? "");
  const [email, setEmail] = useState(user.email ?? "");
  const [password, setPassword] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [inviteLink, setInviteLink] = useState<string | null>(null);

  const run = (
    fn: () => Promise<{ ok: boolean; error?: string; reinvited?: boolean; inviteLink?: string }>,
    okText: string,
    after?: () => void,
  ) =>
    start(async () => {
      setMsg(null);
      setInviteLink(null);
      const res = await fn();
      if (res.ok) {
        if (res.inviteLink) {
          setInviteLink(res.inviteLink);
          setMsg({ ok: true, text: "Datos guardados. Le generamos una invitación nueva para el email nuevo." });
        } else if (res.reinvited) setMsg({ ok: true, text: "Datos guardados. Le mandamos una invitación nueva al email nuevo. Si no la ve en su bandeja de entrada, que revise SPAM o PROMOCIONES." });
        else setMsg({ ok: true, text: okText });
        after?.();
        router.refresh();
      } else setMsg({ ok: false, text: roleErrorMessage(res.error) });
    });

  return (
    <Modal title={`Editar a ${user.full_name ?? user.email ?? "usuario"}`} titleId="eu-title" onClose={onClose} busy={pending}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          run(() => updateUserDetails(user.id, { full_name: name, email }), "Datos guardados.");
        }}
        className="space-y-3"
      >
        <label className="block space-y-1 text-sm">
          <span className="text-neutral-600">Nombre y apellido</span>
          <input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} />
        </label>
        <label className="block space-y-1 text-sm">
          <span className="text-neutral-600">Email de ingreso</span>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} required />
        </label>
        <button type="submit" disabled={pending} className="rounded-md bg-neutral-900 px-3 py-2 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-40">
          Guardar datos
        </button>
      </form>
      {user.role === "medico" && user.doctor_id && (
        <p className="text-sm text-neutral-600">
          Matrícula, REFEPS, foto, honorarios y horarios se editan en su{" "}
          <Link href={`/admin/medicos/${user.doctor_id}`} className="underline">
            ficha profesional
          </Link>
          .
        </p>
      )}
      {user.invite_pending ? (
        <p className="border-t border-neutral-200 pt-4 text-sm text-neutral-600">
          Tiene la invitación pendiente: la contraseña la elige la persona desde el enlace que le mandamos.
        </p>
      ) : (
        <div className="space-y-2 border-t border-neutral-200 pt-4">
          <PasswordField value={password} onChange={setPassword} label="Contraseña nueva" />
          <button
            type="button"
            disabled={pending || password.length < PASSWORD_MIN}
            onClick={() => run(() => setUserPassword(user.id, password), "Contraseña cambiada. Comunicásela a la persona.", () => setPassword(""))}
            className="inline-flex items-center gap-2 rounded-md border border-neutral-300 px-3 py-2 text-sm hover:bg-neutral-100 disabled:opacity-40"
          >
            <KeyRound className="size-4" aria-hidden="true" /> Cambiar contraseña
          </button>
        </div>
      )}
      {msg && !msg.ok && (
        <p role="alert" className="text-sm text-red-600">
          {msg.text}
        </p>
      )}
      <SuccessFlash msg={msg} />
      {inviteLink && (
        <div className="space-y-2">
          <p role="alert" className="rounded-md bg-amber-50 p-3 text-sm text-amber-900">
            No pudimos enviar el mail: copiá este enlace y mandáselo a la persona.
          </p>
          <div className="flex items-center gap-2 rounded-md border border-neutral-200 p-2">
            <code className="min-w-0 flex-1 select-all break-all text-xs">{inviteLink}</code>
            <CopyButton value={inviteLink} label="Copiar enlace" />
          </div>
        </div>
      )}
    </Modal>
  );
}

function DeleteUserDialog({ user, onClose }: { user: OrgUser; onClose: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <Modal title={`Eliminar a ${user.full_name ?? user.email ?? "usuario"}`} titleId="du-title" onClose={onClose} busy={pending}>
      <p className="text-sm text-neutral-600">
        Se elimina la cuenta y deja de poder ingresar. Para confirmar, mantené apretado el botón durante 3 segundos. Si la persona tiene actividad en el sistema, no se
        podrá borrar: en ese caso desactivala.
      </p>
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose} disabled={pending} className="rounded-md border border-neutral-300 px-3 py-2 text-sm hover:bg-neutral-100">
          Cancelar
        </button>
        <HoldToConfirmButton
          label="Eliminar usuario"
          pending={pending}
          onConfirm={() =>
            start(async () => {
              setError(null);
              const res = await deleteUser(user.id);
              if (res.ok) {
                onClose();
                router.refresh();
              } else setError(roleErrorMessage(res.error));
            })
          }
        />
      </div>
    </Modal>
  );
}
