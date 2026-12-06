"use client";

import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { mulberry32, type PlantSpot } from "@/lib/portal/greenhouse-layout";
import { leafTexture, type LeafKind } from "./foliage-textures";
import { useExtraLayers } from "./shadows";

export type FoliageSpot = PlantSpot & { y?: number };

/** Reloj de viento compartido por todo el follaje. */
const WIND = { uTime: { value: 0 } };
export function WindClock() {
  useFrame(({ clock }) => {
    WIND.uTime.value = clock.elapsedTime;
  });
  return null;
}

const SHAPE: Record<LeafKind, { width: number; len: number; bend: number }> = {
  0: { width: 1.0, len: 1.5, bend: 0.4 },
  1: { width: 1.1, len: 1.7, bend: 0.5 },
  2: { width: 0.7, len: 1.0, bend: 0.3 },
  3: { width: 0.7, len: 0.7, bend: 0.12 },
  4: { width: 1.0, len: 1.0, bend: 0.22 },
};

/** Lámina con la base en el origen y la punta hacia +y; curvada hacia +z. */
function blade(kind: LeafKind): THREE.BufferGeometry {
  const { width, len, bend } = SHAPE[kind];
  const g = new THREE.PlaneGeometry(1, 1, 2, 7);
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const t = pos.getY(i) + 0.5;
    pos.setXYZ(i, pos.getX(i) * width, t * len, bend * t * t * len);
  }
  g.computeVertexNormals();
  return g;
}

function leafGeometry(kind: LeafKind): THREE.BufferGeometry {
  if (kind !== 3) return blade(kind);
  // pasto: dos láminas cruzadas para que se vea de cualquier lado
  const a = blade(3);
  const b = blade(3);
  b.rotateY(Math.PI / 2);
  const merged = mergeGeometries([a, b])!;
  a.dispose();
  b.dispose();
  return merged;
}

const WIND_VERTEX = /* glsl */ `
#ifdef USE_INSTANCING
  mat3 wInst = mat3(instanceMatrix);
  vec3 wp = instanceMatrix[3].xyz;
  float wH = uv.y * uv.y;
  float gust = 0.5 + 0.5 * sin(uTime * 1.1 + wp.x * 0.22 + wp.z * 0.17);
  float sway = sin(uTime * 1.7 + wp.x * 0.5 + wp.z * 0.4);
  float flutter = sin(uTime * 5.3 + wp.x * 3.1 + uv.y * 5.0 + position.x * 6.0);
  vec3 dispW = vec3(1.0, 0.0, 0.35) * (sway * 0.14 + gust * 0.26) * uAmp + vec3(0.3, 0.0, 1.0) * flutter * 0.035 * uAmp;
  vec3 dispL = (transpose(wInst) * dispW) / dot(wInst[0], wInst[0]);
  transformed += dispL * wH;
  transformed.y -= length(dispL) * wH * 0.35;
#endif
`;

/** Inyecta el viento en un material (color, profundidad y distancia usan el mismo movimiento para que las sombras se muevan igual). */
function addWind(m: THREE.Material, amp: number) {
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = WIND.uTime;
    shader.uniforms.uAmp = { value: amp };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uTime;\nuniform float uAmp;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>\n${WIND_VERTEX}`);
  };
}

function makeMaterial(map: THREE.Texture, amp: number, msaa: boolean): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    map,
    alphaTest: 0.45,
    side: THREE.DoubleSide,
    roughness: 0.62,
    metalness: 0,
    emissive: new THREE.Color("#2f6b36"),
    emissiveMap: map,
    emissiveIntensity: 0.5,
  });
  m.alphaToCoverage = msaa;
  addWind(m, amp);
  return m;
}

/** Materiales de sombra con recorte por textura y el mismo viento (luz direccional/foco y luz puntual). */
function makeShadowMaterials(map: THREE.Texture, amp: number) {
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest: 0.45, side: THREE.DoubleSide });
  const dist = new THREE.MeshDistanceMaterial({ map, alphaTest: 0.45, side: THREE.DoubleSide });
  addWind(depth, amp);
  addWind(dist, amp);
  return { depth, dist };
}

type Props = {
  spots: FoliageSpot[];
  kind: LeafKind;
  /** Hojas por planta (para el pasto: láminas cruzadas por mata). */
  leaves: number;
  /** Intensidad del viento: 1 = jardín; menos adentro del invernadero. */
  amp?: number;
  msaa?: boolean;
  /** Proyecta sombra (el pasto no: es denso y solo la recibe). */
  cast?: boolean;
  /** Altura (m, a escala 1) sobre la que se reparten las hojas: tallo de planta alta, como el cannabis. */
  stem?: number;
  /** Capas extra (p. ej. la que ve la luz puntual del interior). */
  shadowLayers?: readonly number[];
};

/** Plantas como racimos de hojas instanciadas con textura (una sola draw call por tipo) y viento en el vertex shader. */
export function Foliage({ spots, kind, leaves, amp = 1.5, msaa = false, cast = true, shadowLayers, stem = 0 }: Props) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const geom = useMemo(() => leafGeometry(kind), [kind]);
  const tex = useMemo(() => leafTexture(kind), [kind]);
  const mat = useMemo(() => makeMaterial(tex, amp, msaa), [tex, amp, msaa]);
  const shadow = useMemo(() => makeShadowMaterials(tex, amp), [tex, amp]);
  useEffect(
    () => () => {
      geom.dispose();
      tex.dispose();
      mat.dispose();
      shadow.depth.dispose();
      shadow.dist.dispose();
    },
    [geom, tex, mat, shadow],
  );
  const count = spots.length * leaves;
  useExtraLayers(mesh, shadowLayers);

  useLayoutEffect(() => {
    const m = mesh.current;
    if (!m) return;
    const rnd = mulberry32(100 + kind);
    const d = new THREE.Object3D();
    const col = new THREE.Color();
    let n = 0;
    for (const s of spots) {
      for (let i = 0; i < leaves; i++) {
        const f = i / leaves;
        d.position.set(s.x, (s.y ?? 0) + stem * f * s.scale, s.z);
        const tilt = kind === 3 ? rnd() * 0.25 : kind === 4 ? 1.3 - f * 0.95 + rnd() * 0.2 : 0.18 + f * 0.8 + rnd() * 0.25;
        d.rotation.set(tilt, s.rot + i * 2.39996 + rnd() * 0.3, 0, "YXZ");
        d.scale.setScalar(s.scale * (0.7 + rnd() * 0.6));
        d.updateMatrix();
        m.setMatrixAt(n, d.matrix);
        m.setColorAt(n, col.setRGB(0.8 + rnd() * 0.4, 0.85 + rnd() * 0.3, 0.65 + rnd() * 0.35));
        n++;
      }
    }
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }, [spots, leaves, kind, stem]);

  if (count === 0) return null;
  return (
    <instancedMesh ref={mesh} args={[geom, mat, count]} frustumCulled={false} castShadow={cast} receiveShadow customDepthMaterial={shadow.depth} customDistanceMaterial={shadow.dist} />
  );
}
