"use client";

import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { GH } from "@/lib/portal/greenhouse-layout";
import type { GhMaterials } from "./materials";

const SPOTS: [number, number][] = [
  [-2.1, 3.5],
  [2.1, 3.5],
  [-2.1, -3],
  [2.1, -3],
  [-2.1, GH.frontZ + 3.4],
  [2.1, GH.frontZ + 3.4],
];

/** Farola de hierro: base, fuste torneado, linterna con vidrio, techo y remate. Con luz real salvo en celulares. */
export function PathLamps({ mats, realLights }: { mats: GhMaterials; realLights: boolean }) {
  const pole = useMemo(
    () => new THREE.LatheGeometry([[0.12, 0], [0.12, 0.1], [0.08, 0.16], [0.05, 0.28], [0.04, 0.4], [0.04, 1.6], [0.062, 1.66], [0.045, 1.72], [0.07, 1.75]].map(([x, y]) => new THREE.Vector2(x, y)), 12),
    [],
  );
  const bulb = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color("#ffc980").multiplyScalar(4), toneMapped: false, fog: false }), []);
  const glass = useMemo(() => new THREE.MeshPhysicalMaterial({ color: "#fff3d6", transparent: true, opacity: 0.2, roughness: 0.05, envMapIntensity: 2, depthWrite: false }), []);
  useEffect(
    () => () => {
      pole.dispose();
      bulb.dispose();
      glass.dispose();
    },
    [pole, bulb, glass],
  );
  return (
    <group>
      {SPOTS.map(([x, z]) => (
        <group key={`${x}${z}`} position={[x, 0, z]}>
          <mesh geometry={pole} material={mats.dark} castShadow />
          <group position={[0, 1.78, 0]}>
            <mesh position={[0, 0.015, 0]} material={mats.dark}>
              <boxGeometry args={[0.26, 0.03, 0.26]} />
            </mesh>
            {([[-1, -1], [1, -1], [-1, 1], [1, 1]] as const).map(([cx, cz]) => (
              <mesh key={`${cx}${cz}`} position={[cx * 0.115, 0.17, cz * 0.115]} material={mats.dark}>
                <boxGeometry args={[0.018, 0.3, 0.018]} />
              </mesh>
            ))}
            <mesh position={[0, 0.17, 0]} material={glass}>
              <boxGeometry args={[0.22, 0.28, 0.22]} />
            </mesh>
            <mesh position={[0, 0.15, 0]} material={bulb}>
              <sphereGeometry args={[0.055, 14, 14]} />
            </mesh>
            <mesh position={[0, 0.37, 0]} rotation={[0, Math.PI / 4, 0]} material={mats.dark}>
              <coneGeometry args={[0.2, 0.15, 4]} />
            </mesh>
            <mesh position={[0, 0.47, 0]} material={mats.brass}>
              <sphereGeometry args={[0.025, 8, 8]} />
            </mesh>
            {realLights && <pointLight position={[0, 0.15, 0]} color="#ffc980" intensity={9} distance={8} decay={1.8} />}
          </group>
        </group>
      ))}
    </group>
  );
}
