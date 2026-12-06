/** Contrato común de las escenas del portal: A (three.js) y B (CSS 3D + GSAP). */
export type SceneProps = {
  capacity: number;
  /** Números de cupo ya gastados (1..capacity). */
  taken: readonly number[];
  /** Cupo gastado por este visitante, o null. */
  claimedSeq: number | null;
  /** true mientras la cámara avanza hacia la puerta. */
  crossing: boolean;
  reducedMotion: boolean;
  /** true cuando la apertura (logo) terminó de ceder: la cámara empieza su entrada. */
  revealed?: boolean;
  /** Se llama una sola vez al terminar el avance (o el fade, con reduced-motion). */
  onCrossed: () => void;
};
