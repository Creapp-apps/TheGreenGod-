import { useEffect } from "react";
import type * as THREE from "three";

/** Capa de los objetos que proyecta la luz puntual del interior (la luz solo ve estos). */
export const INTERIOR_LAYER = 2;

/** Suma capas a un objeto sin sacarlo de la capa 0 (la que ve la cámara). */
export function useExtraLayers(ref: { current: THREE.Object3D | null }, layers?: readonly number[]) {
  useEffect(() => {
    const o = ref.current;
    if (o && layers) layers.forEach((l) => o.layers.enable(l));
  }, [ref, layers]);
}

/** Suma una capa a todos los objetos de un grupo (útil para conjuntos de mallas). */
export function useGroupLayer(ref: { current: THREE.Object3D | null }, layer: number) {
  useEffect(() => {
    ref.current?.traverse((o) => o.layers.enable(layer));
  }, [ref, layer]);
}
