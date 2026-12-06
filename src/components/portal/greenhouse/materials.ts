import { useEffect, useMemo } from "react";
import * as THREE from "three";
import * as T from "./textures";

/** Materiales con textura del invernadero. Todo se crea una vez y se libera junto. */
export class GhMaterials {
  private disposables: { dispose(): void }[] = [];
  private cache = new Map<string, THREE.Material>();

  private track<X extends { dispose(): void }>(x: X): X {
    this.disposables.push(x);
    return x;
  }

  readonly brickMap = this.track(T.color(512, 3, T.brickColor));
  readonly brickBump = this.track(T.data(512, 4, T.brickBump));
  readonly paverMap = this.track(T.color(512, 5, T.paverColor));
  readonly paverBump = this.track(T.data(512, 6, T.paverBump));
  readonly woodMap = this.track(T.color(512, 7, T.woodColor));
  readonly soilMap = this.track(T.color(256, 8, T.soilColor, [3, 3]));
  readonly terraMap = this.track(T.color(256, 9, T.terracottaColor));
  readonly steel = this.track(T.data(256, 10, T.steelNoise, [3, 3]));
  readonly dirt = this.track(T.data(512, 11, T.glassDirt));
  readonly moonMap = this.track(T.color(256, 12, T.moonColor));
  readonly glow = this.track(T.color(128, 13, T.softGlow));
  readonly shaft = this.track(T.color(256, 14, T.lightShaft));

  readonly frame = this.mat(
    new THREE.MeshStandardMaterial({ color: "#1d2c24", metalness: 0.7, roughness: 0.5, roughnessMap: this.steel, bumpMap: this.steel, bumpScale: 0.8 }),
  );
  readonly bars = this.mat(
    new THREE.MeshStandardMaterial({ color: "#566a60", metalness: 0.85, roughness: 0.38, roughnessMap: this.steel, bumpMap: this.steel, bumpScale: 0.5 }),
  );
  readonly brass = this.mat(new THREE.MeshStandardMaterial({ color: "#b8934d", metalness: 1, roughness: 0.32 }));
  readonly dark = this.mat(new THREE.MeshStandardMaterial({ color: "#0f1612", metalness: 0.6, roughness: 0.55 }));
  readonly wood = this.mat(new THREE.MeshStandardMaterial({ map: this.woodMap, roughness: 0.75, metalness: 0 }));
  readonly soil = this.mat(new THREE.MeshStandardMaterial({ map: this.soilMap, roughness: 1 }));
  readonly terracotta = this.mat(new THREE.MeshStandardMaterial({ map: this.terraMap, roughness: 0.85, metalness: 0 }));
  readonly stone = this.mat(new THREE.MeshStandardMaterial({ map: this.paverMap, bumpMap: this.paverBump, bumpScale: 1.5, roughness: 0.8 }));

  /** Piso de adoquines con juntas, `w`×`d` metros (un adoquín de 2 m). */
  floor(w: number, d: number): THREE.Material {
    return this.memo(`floor${w}x${d}`, () => {
      const map = this.track(T.withRepeat(this.paverMap, w / 3.2, d / 3.2));
      const bump = this.track(T.withRepeat(this.paverBump, w / 3.2, d / 3.2));
      return new THREE.MeshStandardMaterial({ map, color: "#b3c3c6", bumpMap: bump, bumpScale: 0.9, roughness: 0.4, metalness: 0.05, envMapIntensity: 1.3 });
    });
  }

  /** Tierra de cantero de `w`×`d` metros. */
  soilTop(w: number, d: number): THREE.Material {
    return this.memo(`soil${w}x${d}`, () => new THREE.MeshStandardMaterial({ map: this.track(T.withRepeat(this.soilMap, w * 1.5, d * 1.5)), roughness: 1 }));
  }

  /** Tabla de madera de `len`×`h` metros. */
  board(len: number, h: number): THREE.Material {
    return this.memo(`board${len}x${h}`, () => new THREE.MeshStandardMaterial({ map: this.track(T.withRepeat(this.woodMap, len / 1.4, Math.max(0.5, h / 0.9))), roughness: 0.78 }));
  }

  /** Muro de ladrillo de `w`×`h` metros (un módulo de 1,2 m). */
  brick(w: number, h: number): THREE.Material {
    return this.memo(`brick${w}x${h}`, () => {
      const map = this.track(T.withRepeat(this.brickMap, w / 1.2, h / 1.2));
      const bump = this.track(T.withRepeat(this.brickBump, w / 1.2, h / 1.2));
      return new THREE.MeshStandardMaterial({ map, bumpMap: bump, bumpScale: 2, roughness: 0.92 });
    });
  }

  /** Vidrio sucio de `w`×`h` metros: la mugre aporta opacidad y rugosidad. */
  glass(w: number, h: number, tint = "#b6dcc8"): THREE.Material {
    return this.memo(`glass${w}x${h}${tint}`, () => {
      const alpha = this.track(T.withRepeat(this.dirt, Math.max(1, w / 3), Math.max(1, h / 3)));
      const rough = this.track(T.withRepeat(this.dirt, Math.max(1, w / 3), Math.max(1, h / 3)));
      return new THREE.MeshPhysicalMaterial({
        color: tint,
        transparent: true,
        opacity: 0.55,
        alphaMap: alpha,
        roughness: 0.04,
        roughnessMap: rough,
        metalness: 0,
        envMapIntensity: 2.6,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
    });
  }

  private mat<M extends THREE.Material>(m: M): M {
    return this.track(m);
  }
  private memo(key: string, make: () => THREE.Material): THREE.Material {
    let m = this.cache.get(key);
    if (!m) {
      m = this.track(make());
      this.cache.set(key, m);
    }
    return m;
  }
  dispose() {
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
    this.cache.clear();
  }
}

export function useGhMaterials(): GhMaterials {
  const mats = useMemo(() => new GhMaterials(), []);
  useEffect(() => () => mats.dispose(), [mats]);
  return mats;
}
