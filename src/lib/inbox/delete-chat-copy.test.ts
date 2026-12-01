import { describe, expect, test } from "vitest";
import { DELETE_CHAT_LINES, PENDING_SIGNING_WARNING, deleteChatWarning } from "./delete-chat-copy";

describe("copy del diálogo Eliminar chat", () => {
  test("mantiene el texto de alcance", () => {
    expect(DELETE_CHAT_LINES).toEqual([
      "Se eliminan la conversación y todos sus mensajes.",
      "El lead, el contacto y el socio (si existen) no se eliminan.",
      "Si la persona vuelve a escribir, arranca una conversación nueva desde cero.",
    ]);
  });

  test("con link de firma vigente agrega el aviso (voseo)", () => {
    expect(deleteChatWarning(true)).toBe(
      "Esta persona tiene un link de firma vigente: si eliminás el chat, el link deja de funcionar y se pierden los datos que ya cargó.",
    );
    expect(deleteChatWarning(true)).toBe(PENDING_SIGNING_WARNING);
  });

  test("sin link, cargando o con error: sin aviso", () => {
    expect(deleteChatWarning(false)).toBeNull();
    expect(deleteChatWarning(null)).toBeNull();
  });
});
