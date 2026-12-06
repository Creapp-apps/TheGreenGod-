"use client";

import { useMemo } from "react";
import * as THREE from "three";

/** Cuaterniones y transformaciones para colocar vigas y paños entre puntos. */
const UP = new THREE.Vector3(0, 1, 0);

export function beamTransform(from: [number, number, number], to: [number, number, number]) {
  const a = new THREE.Vector3(...from);
  const b = new THREE.Vector3(...to);
  const dir = b.clone().sub(a);
  return {
    length: dir.length(),
    position: a.clone().add(b).multiplyScalar(0.5),
    quaternion: new THREE.Quaternion().setFromUnitVectors(UP, dir.normalize()),
  };
}

/** Paño plano cuyo eje x local es `u` y cuyo eje y local es `v` (ambos unitarios). */
export function panelQuaternion(u: THREE.Vector3, v: THREE.Vector3) {
  const n = new THREE.Vector3().crossVectors(u, v).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(u, v, n));
}

export function Beam({ from, to, size = 0.07, material }: { from: [number, number, number]; to: [number, number, number]; size?: number; material: THREE.Material }) {
  const t = useMemo(() => beamTransform(from, to), [from, to]);
  return (
    <mesh position={t.position} quaternion={t.quaternion} material={material} castShadow receiveShadow>
      <boxGeometry args={[size, t.length, size]} />
    </mesh>
  );
}
