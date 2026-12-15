import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/** false en el servidor y en la primera pintura del cliente, true después: evita diferencias de hidratación. */
export function useMounted(): boolean {
  return useSyncExternalStore(subscribe, () => true, () => false);
}
