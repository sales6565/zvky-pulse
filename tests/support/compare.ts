/** Helpers for comparing outputs of the original (legacy) engine and the TypeScript port. */

/** Deep-clone to plain JSON, dropping random range ids (both engines generate them with Math.random/Date.now). */
export function stripIds<T>(v: T): T {
  return JSON.parse(
    JSON.stringify(v, (k, x) =>
      k === 'id' && typeof x === 'string' && /^a-[0-9a-z]+$/.test(x) ? undefined : x,
    ),
  );
}

/** Matrix → plain comparable object (typed arrays to arrays, refs to id-less JSON). */
export function plainMatrix(M: any): any {
  const rows: any = {};
  for (const id of Object.keys(M.rows)) {
    const r = M.rows[id];
    rows[id] = {
      st: Array.from(r.st),
      multi: Array.from(r.multi),
      ref: stripIds(r.ref),
      extra: stripIds(r.extra),
    };
  }
  return { min: M.min, n: M.n, planEnd: M.planEnd, off: Array.from(M.off), rows };
}

/** Small deterministic PRNG (mulberry32) for generating identical random scenarios for both engines. */
export function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
