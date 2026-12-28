// 拖拽手势的屏幕空间换算（纯函数，可单测）。
// 旧实现按世界坐标 delta / 节距取整：方壳电芯节距可达 ~177mm，
// 屏幕上拖很远 count 仍为 0，松手等于取消。改为：鼠标位移沿箭头
// 屏幕方向的分量，每 PX_PER_STEP 像素增减一列/排/层，与节距无关。
export const PX_PER_STEP = 32;

export interface Vec2 { x: number; y: number }

/** 单位化屏幕方向；退化（箭头正对相机）时回退到水平向右。 */
export function normalizeScreenDir(dir: Vec2): Vec2 {
  const len = Math.hypot(dir.x, dir.y);
  if (len < 1e-6) return { x: 1, y: 0 };
  return { x: dir.x / len, y: dir.y / len };
}

/** 鼠标位移 → 增减步数（可为负）。dir 为箭头在屏幕上的单位方向。 */
export function screenStepCount(dxPx: number, dyPx: number, dir: Vec2, pxPerStep = PX_PER_STEP): number {
  const d = normalizeScreenDir(dir);
  const along = dxPx * d.x + dyPx * d.y;
  return Math.round(along / pxPerStep);
}

/** 把增减量夹到 [min,max] 目标范围内，返回实际可应用的增减量。 */
export function clampDelta(current: number, delta: number, min: number, max: number): number {
  const target = Math.max(min, Math.min(max, current + delta));
  return target - current;
}

/** 箱体拖面：屏幕位移 → mm 增量（mmPerPx 由相机距离/画布高算出）。 */
export function screenDeltaMm(dxPx: number, dyPx: number, dir: Vec2, mmPerPx: number): number {
  const d = normalizeScreenDir(dir);
  return (dxPx * d.x + dyPx * d.y) * mmPerPx;
}

export function snapMm(value: number, snap = 5, min = 60): number {
  return Math.max(min, Math.round(value / snap) * snap);
}

/** 板面拖动吸附：中线（0）与贴边（±edge）6mm 内吸附，返回吸附后值与是否吸附。 */
export function snapFaceCoord(value: number, edge: number, threshold = 6): { value: number; snapped: boolean } {
  if (Math.abs(value) <= threshold) return { value: 0, snapped: true };
  if (edge > 0 && Math.abs(Math.abs(value) - edge) <= threshold) return { value: Math.sign(value) * edge, snapped: true };
  return { value: Math.round(value), snapped: false };
}
