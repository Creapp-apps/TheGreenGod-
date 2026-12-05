"use client";

import { useCallback, useState } from "react";
import type { UploadedFile } from "@/components/ui/file-upload-card";

/** Id único para un archivo en vuelo. */
export const nextUploadId = (prefix = "up") => `${prefix}-${globalThis.crypto.randomUUID()}`;

/** Cola de archivos en vuelo para el FileUploadCard: quien sube informa el avance real con `patch`. */
export function useUploadItems() {
  const [items, setItems] = useState<UploadedFile[]>([]);
  const add = useCallback((file: File, init?: Partial<Omit<UploadedFile, "id" | "file">>) => {
    const id = nextUploadId();
    setItems((l) => [...l, { id, file, progress: 0, status: "uploading", ...init }]);
    return id;
  }, []);
  const patch = useCallback((id: string, p: Partial<Omit<UploadedFile, "id" | "file">>) => setItems((l) => l.map((i) => (i.id === id ? { ...i, ...p } : i))), []);
  const remove = useCallback((id: string) => setItems((l) => l.filter((i) => i.id !== id)), []);
  const clear = useCallback(() => setItems([]), []);
  return { items, add, patch, remove, clear };
}
