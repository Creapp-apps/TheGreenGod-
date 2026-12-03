import type { Role } from "./permissions";

export type RuleUser = { id: string; role: Role; active: boolean };

export type RoleChangeError = "propio_rol" | "ultimo_presidente" | "no_encontrado";

/** Reglas que protegen al Presidente: no toca su propia cuenta y nunca se queda sin uno activo. */
export function validateRoleChange(input: {
  actorId: string;
  targetId: string;
  newRole?: Role;
  newActive?: boolean;
  users: RuleUser[];
}): { ok: true } | { ok: false; error: RoleChangeError } {
  const target = input.users.find((u) => u.id === input.targetId);
  if (!target) return { ok: false, error: "no_encontrado" };

  const changesRole = input.newRole !== undefined && input.newRole !== target.role;
  const deactivates = input.newActive === false && target.active;
  if (input.actorId === input.targetId && (changesRole || deactivates)) return { ok: false, error: "propio_rol" };

  const losesPresidency = target.role === "presidente" && target.active && (changesRole || deactivates);
  if (losesPresidency) {
    const others = input.users.filter((u) => u.id !== target.id && u.role === "presidente" && u.active);
    if (others.length === 0) return { ok: false, error: "ultimo_presidente" };
  }
  return { ok: true };
}
