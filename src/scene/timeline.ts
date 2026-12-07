// Scroll position to scene-blend progress. Pure maths.

export interface SceneState {
  from: number;
  to: number;
  t: number; // 0..1, before easing
}

function clamp(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

export function sceneState(scrollY: number, tops: number[], hold: number): SceneState {
  if (tops.length === 0) return { from: 0, to: 0, t: 0 };
  let from = 0;
  for (let i = 0; i < tops.length; i++) if (scrollY >= tops[i]) from = i;
  const to = Math.min(from + 1, tops.length - 1);
  const span = tops[to] - tops[from] || 1;
  const frac = clamp((scrollY - tops[from]) / span);
  const t = from === to ? 0 : clamp((frac - hold) / (1 - hold));
  return { from, to, t };
}

export function ease(t: number): number {
  return t * t * t * (t * (6 * t - 15) + 10);
}

/** d = (scrollY - top) / viewportHeight */
export function textOpacity(d: number, isLast: boolean): number {
  if (d < 0) return clamp(1 + (d + 0.12) / 0.45);
  return isLast ? 1 : clamp(1 - (d - 0.22) / 0.26);
}
