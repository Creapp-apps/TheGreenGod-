"use client";

import { useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { GH } from "@/lib/portal/greenhouse-layout";
import { Beam, beamTransform, panelQuaternion } from "./geometry";
import type { GhMaterials } from "./materials";

const BACK_Z = GH.frontZ - GH.length;
const BASE_H = 0.8;
const DOOR_W = 1.2; // ancho de cada hoja; el vano mide 2 × DOOR_W
const DOOR_H = 2.5;
const RIB_STEP = 2.5;
const BAR_STEP = RIB_STEP / 3;
const MID_Z = GH.frontZ - GH.length / 2;

type Seg = { from: [number, number, number]; to: [number, number, number]; size: number };

/** Muchas varillas finas en una sola draw call. */
function Bars({ segs, material }: { segs: Seg[]; material: THREE.Material }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const m = mesh.current;
    if (!m) return;
    const d = new THREE.Object3D();
    segs.forEach((s, i) => {
      const t = beamTransform(s.from, s.to);
      d.position.copy(t.position);
      d.quaternion.copy(t.quaternion);
      d.scale.set(s.size, t.length, s.size);
      d.updateMatrix();
      m.setMatrixAt(i, d.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
  }, [segs]);
  return (
    <instancedMesh ref={mesh} args={[undefined, material, segs.length]} frustumCulled={false} castShadow receiveShadow>
      <boxGeometry args={[1, 1, 1]} />
    </instancedMesh>
  );
}

function Glass({ mats, center, u, v, size }: { mats: GhMaterials; center: [number, number, number]; u: THREE.Vector3; v: THREE.Vector3; size: [number, number] }) {
  const q = useMemo(() => panelQuaternion(u, v), [u, v]);
  return (
    <mesh position={center} quaternion={q} material={mats.glass(size[0], size[1])}>
      <planeGeometry args={size} />
    </mesh>
  );
}

function GlassTri({ mats, z }: { mats: GhMaterials; z: number }) {
  const shape = useMemo(() => {
    const s = new THREE.Shape();
    s.moveTo(-GH.halfW, GH.eaveH);
    s.lineTo(GH.halfW, GH.eaveH);
    s.lineTo(0, GH.ridgeH);
    s.closePath();
    return s;
  }, []);
  return (
    <mesh position={[0, 0, z]} material={mats.glass(GH.halfW * 2, GH.ridgeH - GH.eaveH)}>
      <shapeGeometry args={[shape]} />
    </mesh>
  );
}

/** Hoja de la puerta doble. `side` -1 = izquierda, 1 = derecha; se abre hacia adentro (−z). */
function DoorLeaf({ mats, side, openRef }: { mats: GhMaterials; side: -1 | 1; openRef: React.RefObject<number> }) {
  const pivot = useRef<THREE.Group>(null);
  useFrame(() => {
    if (pivot.current) pivot.current.rotation.y = side * (openRef.current ?? 0) * 1.75;
  });
  const cx = -side * (DOOR_W / 2); // la hoja se extiende desde el pivote hacia el centro
  const bars: [number, number, number, number][] = [
    [cx, 0.05, DOOR_W, 0.14], // zócalo
    [cx, DOOR_H - 0.03, DOOR_W, 0.07],
    [cx, DOOR_H * 0.55, DOOR_W, 0.05],
    [cx, DOOR_H * 0.8, DOOR_W, 0.04],
  ];
  return (
    <group ref={pivot} position={[side * DOOR_W, 0, GH.frontZ]}>
      <mesh position={[cx, DOOR_H / 2, 0]} material={mats.glass(DOOR_W, DOOR_H, "#cfe9d6")}>
        <planeGeometry args={[DOOR_W - 0.08, DOOR_H - 0.08]} />
      </mesh>
      {bars.map(([x, y, w, h], i) => (
        <mesh castShadow receiveShadow key={i} position={[x, y, 0]} material={mats.frame}>
          <boxGeometry args={[w, h, 0.07]} />
        </mesh>
      ))}
      {[0, -side * DOOR_W, cx].map((dx, i) => (
        <mesh castShadow receiveShadow key={`s${i}`} position={[dx, DOOR_H / 2, 0]} material={mats.frame}>
          <boxGeometry args={[i === 2 ? 0.035 : 0.08, DOOR_H, 0.07]} />
        </mesh>
      ))}
      {/* manija de bronce en el borde que cierra */}
      <mesh castShadow receiveShadow position={[-side * (DOOR_W - 0.1), 1.1, 0.07]} material={mats.brass}>
        <cylinderGeometry args={[0.018, 0.018, 0.34, 10]} />
      </mesh>
      <mesh castShadow receiveShadow position={[-side * (DOOR_W - 0.1), 1.1, 0.045]} rotation={[Math.PI / 2, 0, 0]} material={mats.brass}>
        <cylinderGeometry args={[0.03, 0.03, 0.03, 12]} />
      </mesh>
    </group>
  );
}

/** Estructura del invernadero: hierro y aluminio, vidrio sucio, base de ladrillo, canaleta, ventilación, puertas y umbral. */
export function Greenhouse({ openRef, mats }: { openRef: React.RefObject<number>; mats: GhMaterials }) {
  const ribs = useMemo(() => Array.from({ length: Math.floor(GH.length / RIB_STEP) + 1 }, (_, k) => GH.frontZ - k * RIB_STEP), []);
  const slope = useMemo(() => {
    const a = GH.halfW;
    const b = GH.ridgeH - GH.eaveH;
    return { len: Math.hypot(a, b), l: new THREE.Vector3(a, b, 0).normalize(), r: new THREE.Vector3(-a, b, 0).normalize() };
  }, []);
  const U_Z = useMemo(() => new THREE.Vector3(0, 0, -1), []);
  const U_X = useMemo(() => new THREE.Vector3(1, 0, 0), []);
  const V_UP = useMemo(() => new THREE.Vector3(0, 1, 0), []);
  const wallH = GH.eaveH - BASE_H;
  const sideW = GH.halfW - DOOR_W; // ancho de cada tramo de fachada junto a la puerta

  // varillas de vidriado: entre cuadros, paralelas a los cabios y verticales en los muros
  const segs = useMemo(() => {
    const out: Seg[] = [];
    const n = Math.round(GH.length / BAR_STEP);
    for (let k = 0; k <= n; k++) {
      if (k % 3 === 0) continue;
      const z = GH.frontZ - k * BAR_STEP;
      for (const s of [-1, 1]) {
        out.push({ from: [s * GH.halfW, GH.eaveH, z], to: [0, GH.ridgeH, z], size: 0.035 });
        out.push({ from: [s * GH.halfW, BASE_H, z], to: [s * GH.halfW, GH.eaveH, z], size: 0.035 });
      }
    }
    for (const s of [-1, 1]) {
      for (const f of [0.25, 0.5, 0.75]) {
        const y = GH.eaveH + (GH.ridgeH - GH.eaveH) * f;
        const x = s * GH.halfW * (1 - f);
        out.push({ from: [x, y, GH.frontZ], to: [x, y, BACK_Z], size: 0.03 });
      }
      out.push({ from: [s * GH.halfW, 2.2, GH.frontZ], to: [s * GH.halfW, 2.2, BACK_Z], size: 0.03 });
    }
    for (let x = -GH.halfW + 0.9; x < GH.halfW - 0.1; x += 0.9) out.push({ from: [x, BASE_H, BACK_Z], to: [x, GH.eaveH, BACK_Z], size: 0.035 });
    return out;
  }, []);

  return (
    <group>
      {/* piso interior y umbral */}
      <mesh castShadow receiveShadow rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, MID_Z]} material={mats.floor(GH.halfW * 2, GH.length)}>
        <planeGeometry args={[GH.halfW * 2, GH.length]} />
      </mesh>
      <mesh castShadow receiveShadow position={[0, 0.05, GH.frontZ + 0.35]} material={mats.stone}>
        <boxGeometry args={[DOOR_W * 2 + 0.6, 0.1, 0.9]} />
      </mesh>
      <mesh castShadow receiveShadow position={[0, 0.02, GH.frontZ + 1.0]} material={mats.stone}>
        <boxGeometry args={[DOOR_W * 2 + 1.2, 0.05, 0.5]} />
      </mesh>

      {/* base de ladrillo */}
      {([-1, 1] as const).map((s) => (
        <mesh castShadow receiveShadow key={s} position={[s * GH.halfW, BASE_H / 2, MID_Z]} material={mats.brick(GH.length, BASE_H)}>
          <boxGeometry args={[0.22, BASE_H, GH.length]} />
        </mesh>
      ))}
      <mesh castShadow receiveShadow position={[0, BASE_H / 2, BACK_Z]} material={mats.brick(GH.halfW * 2, BASE_H)}>
        <boxGeometry args={[GH.halfW * 2, BASE_H, 0.22]} />
      </mesh>
      {([-1, 1] as const).map((s) => (
        <mesh castShadow receiveShadow key={`f${s}`} position={[s * ((GH.halfW + DOOR_W) / 2), BASE_H / 2, GH.frontZ]} material={mats.brick(sideW, BASE_H)}>
          <boxGeometry args={[sideW, BASE_H, 0.22]} />
        </mesh>
      ))}
      {/* albardilla de piedra sobre el ladrillo */}
      {([-1, 1] as const).map((s) => (
        <mesh castShadow receiveShadow key={`c${s}`} position={[s * GH.halfW, BASE_H + 0.03, MID_Z]} material={mats.stone}>
          <boxGeometry args={[0.3, 0.06, GH.length + 0.1]} />
        </mesh>
      ))}

      {/* cuadros de hierro */}
      {ribs.map((z) => (
        <group key={z}>
          {([-1, 1] as const).map((s) => (
            <group key={s}>
              <Beam from={[s * GH.halfW, 0, z]} to={[s * GH.halfW, GH.eaveH, z]} material={mats.frame} size={0.1} />
              <Beam from={[s * GH.halfW, GH.eaveH, z]} to={[0, GH.ridgeH, z]} material={mats.frame} size={0.08} />
              <Beam from={[s * GH.halfW, GH.eaveH - 0.02, z]} to={[s * GH.halfW * 0.5, GH.eaveH - 0.5, z]} material={mats.frame} size={0.05} />
            </group>
          ))}
          <Beam from={[-GH.halfW, GH.eaveH, z]} to={[GH.halfW, GH.eaveH, z]} material={mats.bars} size={0.025} />
        </group>
      ))}
      <Beam from={[0, GH.ridgeH, GH.frontZ]} to={[0, GH.ridgeH, BACK_Z]} material={mats.frame} size={0.12} />
      {([-1, 1] as const).map((s) => (
        <group key={s}>
          <Beam from={[s * GH.halfW, GH.eaveH, GH.frontZ]} to={[s * GH.halfW, GH.eaveH, BACK_Z]} material={mats.frame} size={0.09} />
          <Beam from={[s * GH.halfW, 1.6, GH.frontZ]} to={[s * GH.halfW, 1.6, BACK_Z]} material={mats.bars} size={0.05} />
        </group>
      ))}
      <Bars segs={segs} material={mats.bars} />

      {/* cumbrera, ventilaciones, canaleta y bajadas */}
      <mesh castShadow receiveShadow position={[0, GH.ridgeH + 0.07, MID_Z]} material={mats.frame}>
        <boxGeometry args={[0.34, 0.07, GH.length + 0.3]} />
      </mesh>
      {[-6, -14].map((dz) => (
        <mesh castShadow receiveShadow key={dz} position={[0.55, GH.ridgeH + 0.2, GH.frontZ + dz]} rotation={[0, 0, -0.35]} material={mats.bars}>
          <boxGeometry args={[1.0, 0.04, 2.0]} />
        </mesh>
      ))}
      {[GH.frontZ, BACK_Z].map((z) => (
        <mesh castShadow receiveShadow key={`fi${z}`} position={[0, GH.ridgeH + 0.28, z]} material={mats.brass}>
          <coneGeometry args={[0.05, 0.28, 8]} />
        </mesh>
      ))}
      {([-1, 1] as const).map((s) => (
        <group key={`g${s}`}>
          <mesh castShadow receiveShadow position={[s * (GH.halfW + 0.1), GH.eaveH - 0.08, MID_Z]} rotation={[Math.PI / 2, 0, 0]} material={mats.frame}>
            <cylinderGeometry args={[0.07, 0.07, GH.length + 0.1, 10, 1, true, Math.PI * 0.5, Math.PI]} />
          </mesh>
          {[GH.frontZ - 0.1, BACK_Z + 0.1].map((z) => (
            <mesh castShadow receiveShadow key={z} position={[s * (GH.halfW + 0.16), GH.eaveH / 2 - 0.05, z]} material={mats.frame}>
              <cylinderGeometry args={[0.035, 0.035, GH.eaveH - 0.1, 8]} />
            </mesh>
          ))}
        </group>
      ))}

      {/* vidrio */}
      <Glass mats={mats} center={[-GH.halfW / 2, (GH.eaveH + GH.ridgeH) / 2, MID_Z]} u={U_Z} v={slope.l} size={[GH.length, slope.len]} />
      <Glass mats={mats} center={[GH.halfW / 2, (GH.eaveH + GH.ridgeH) / 2, MID_Z]} u={U_Z} v={slope.r} size={[GH.length, slope.len]} />
      {([-1, 1] as const).map((s) => (
        <Glass key={s} mats={mats} center={[s * GH.halfW, BASE_H + wallH / 2, MID_Z]} u={U_Z} v={V_UP} size={[GH.length, wallH]} />
      ))}
      <Glass mats={mats} center={[0, BASE_H + wallH / 2, BACK_Z]} u={U_X} v={V_UP} size={[GH.halfW * 2, wallH]} />
      <GlassTri mats={mats} z={BACK_Z} />
      <GlassTri mats={mats} z={GH.frontZ} />
      {([-1, 1] as const).map((s) => (
        <Glass key={`fg${s}`} mats={mats} center={[s * ((GH.halfW + DOOR_W) / 2), BASE_H + wallH / 2, GH.frontZ]} u={U_X} v={V_UP} size={[sideW, wallH]} />
      ))}
      <Glass mats={mats} center={[0, (DOOR_H + GH.eaveH) / 2, GH.frontZ]} u={U_X} v={V_UP} size={[DOOR_W * 2, GH.eaveH - DOOR_H]} />
      <Beam from={[-DOOR_W, DOOR_H, GH.frontZ]} to={[DOOR_W, DOOR_H, GH.frontZ]} material={mats.frame} size={0.09} />
      {([-1, 1] as const).map((s) => (
        <Beam key={`dj${s}`} from={[s * DOOR_W, 0, GH.frontZ]} to={[s * DOOR_W, GH.eaveH, GH.frontZ]} material={mats.frame} size={0.11} />
      ))}

      {/* puertas */}
      <DoorLeaf mats={mats} side={-1} openRef={openRef} />
      <DoorLeaf mats={mats} side={1} openRef={openRef} />
    </group>
  );
}
