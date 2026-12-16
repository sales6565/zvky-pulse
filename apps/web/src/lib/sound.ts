/**
 * Soft interface sounds (prototype Snd), OFF by default and switched on per user in the profile menu
 * (saved with the user's preferences on the server). Web Audio only; nothing is downloaded.
 */
type Kind = 'save' | 'warn' | 'note';
let enabled = false;
let ctx: AudioContext | null = null;
let last = 0;
export const setSoundEnabled = (on: boolean) => {
  enabled = on;
};
export function playSound(kind: Kind) {
  if (!enabled || typeof window === 'undefined') return;
  const now = performance.now();
  if (now - last < 250) return;
  last = now;
  try {
    const AC =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx = ctx ?? new AC();
    const seq: [number, number][] = {
      save: [
        [660, 0],
        [880, 0.07],
      ],
      warn: [
        [330, 0],
        [262, 0.12],
      ],
      note: [[740, 0]],
    }[kind] as [number, number][];
    const t0 = ctx.currentTime;
    for (const [f, dt] of seq) {
      const o = ctx.createOscillator(),
        g = ctx.createGain();
      o.type = 'sine';
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t0 + dt);
      g.gain.exponentialRampToValueAtTime(0.06, t0 + dt + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dt + 0.22);
      o.connect(g).connect(ctx.destination);
      o.start(t0 + dt);
      o.stop(t0 + dt + 0.25);
    }
  } catch {
    /* sound is optional */
  }
}
