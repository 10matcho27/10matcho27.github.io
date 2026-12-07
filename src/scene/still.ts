import { project, type View } from './shapes';

/** Static line drawing of a packed segment buffer (spin = 0, sway = 0), as an SVG string. */
export function stillSvg(points: Float32Array, view: View, size: { w: number; h: number }, stroke: string): string {
  const { w, h } = size;
  const px = Math.min(w, h) * 0.44 * view.scale;
  const cx = w / 2 + view.ox * w;
  const cy = h / 2 + view.oy * h;
  const parts: string[] = [];
  for (let k = 0; k < points.length; k += 6) {
    const [ax, ay] = project(points[k], points[k + 1], points[k + 2], view, 0, view.yaw);
    const [bx, by] = project(points[k + 3], points[k + 4], points[k + 5], view, 0, view.yaw);
    const f = (n: number) => n.toFixed(1);
    parts.push(`M${f(cx + ax * px)} ${f(cy - ay * px)}L${f(cx + bx * px)} ${f(cy - by * px)}`);
  }
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" aria-hidden="true">` +
    `<path d="${parts.join('')}" fill="none" stroke="${stroke}" stroke-width="1" stroke-opacity="${view.alpha}"/></svg>`
  );
}
