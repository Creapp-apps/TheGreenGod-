// Sonido de «cisterna» sintetizado con Web Audio (sin archivos): ruido filtrado que baja de agudo a grave, más un gorgoteo grave.
// El navegador solo deja sonar audio después de un gesto: llamá a `unlockAudio()` dentro del clic y a `playFlush()` después.

let ctx: AudioContext | null = null;

export function unlockAudio(): void {
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx ??= new AC();
    void ctx.resume();
  } catch {
    /* sin audio */
  }
}

export function playFlush(durationS = 1.3): void {
  try {
    unlockAudio();
    const c = ctx;
    if (!c) return;
    const t0 = c.currentTime;
    const noise = c.createBuffer(1, Math.ceil(c.sampleRate * durationS), c.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const src = c.createBufferSource();
    src.buffer = noise;
    const band = c.createBiquadFilter();
    band.type = "bandpass";
    band.Q.value = 0.9;
    band.frequency.setValueAtTime(2200, t0);
    band.frequency.exponentialRampToValueAtTime(260, t0 + durationS);
    const gain = c.createGain();
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(0.5, t0 + 0.12);
    gain.gain.setValueAtTime(0.5, t0 + durationS * 0.55);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + durationS);
    src.connect(band).connect(gain).connect(c.destination);
    src.start(t0);
    src.stop(t0 + durationS);

    const osc = c.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(110, t0 + 0.2);
    osc.frequency.exponentialRampToValueAtTime(45, t0 + durationS);
    const og = c.createGain();
    og.gain.setValueAtTime(0.0001, t0 + 0.2);
    og.gain.exponentialRampToValueAtTime(0.18, t0 + 0.5);
    og.gain.exponentialRampToValueAtTime(0.0001, t0 + durationS);
    osc.connect(og).connect(c.destination);
    osc.start(t0 + 0.2);
    osc.stop(t0 + durationS);
  } catch {
    /* sin audio */
  }
}
