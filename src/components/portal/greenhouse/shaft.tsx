"use client";

import { useEffect, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { GH } from "@/lib/portal/greenhouse-layout";
import type { GhMaterials } from "./materials";

const LAYERS = [
  { y: 0.45, w: 5.5, o: 0.2 },
  { y: 1.0, w: 4.6, o: 0.16 },
  { y: 2.0, w: 3.6, o: 0.1 },
];

/** Haz de luz que sale de la puerta sobre el sendero: capas horizontales con degradé; crece al abrirse. */
export function DoorShaft({ mats, openRef }: { mats: GhMaterials; openRef: React.RefObject<number> }) {
  const materials = useMemo(
    () => LAYERS.map((l) => new THREE.MeshBasicMaterial({ map: mats.shaft, color: new THREE.Color("#ffc980").multiplyScalar(1.6), transparent: true, opacity: l.o, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide })),
    [mats],
  );
  useEffect(() => () => materials.forEach((m) => m.dispose()), [materials]);
  useFrame(() => {
    const open = openRef.current ?? 0;
    materials.forEach((m, i) => (m.opacity = LAYERS[i].o * (0.7 + open * 1.1)));
  });
  return (
    <group>
      {LAYERS.map((l, i) => (
        <mesh key={i} material={materials[i]} rotation={[-Math.PI / 2, 0, 0]} position={[0, l.y, GH.frontZ + 6.2]}>
          <planeGeometry args={[l.w, 12.4]} />
        </mesh>
      ))}
    </group>
  );
}
