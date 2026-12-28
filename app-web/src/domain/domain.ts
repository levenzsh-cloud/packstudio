// 安全/碰撞/开孔冲突/异形孔领域层（自研纯函数，03 任务包）
// 坐标系：Studio X=宽 Z=深 Y=高；面板局部坐标 u/v（mm，相对面中心）。
import { faceDims, type Cutout, type DesignInput, type DesignOutput } from '../types';

export interface Vec2 { x: number; y: number }
/** 异形孔统一轮廓：3D/DXF/预览/越界判定单源。返回相对孔中心的闭合环。 */
export function cutLoop(c: Pick<Cutout, 'shape' | 'widthMm' | 'heightMm' | 'cornerRadiusMm' | 'points'>): Vec2[] {
  const w = c.widthMm / 2, h = c.heightMm / 2;
  if (c.shape === 'polygon' && c.points?.length) return c.points.map((p) => ({ x: p.xMm, y: p.zMm }));
  if (c.shape === 'circle') return Array.from({ length: 36 }, (_, i) => ({ x: w * Math.cos(i / 36 * Math.PI * 2), y: w * Math.sin(i / 36 * Math.PI * 2) }));
  if (c.shape === 'round-rect') {
    const r = Math.min(c.cornerRadiusMm || 4, w, h), pts: Vec2[] = [];
    for (const [cx, cy, a0] of [[w - r, h - r, 0], [-(w - r), h - r, 90], [-(w - r), -(h - r), 180], [w - r, -(h - r), 270]] as const)
      for (let i = 0; i <= 6; i++) { const a = (a0 + i * 15) * Math.PI / 180; pts.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) }); }
    return pts;
  }
  return [{ x: -w, y: -h }, { x: w, y: -h }, { x: w, y: h }, { x: -w, y: h }];
}
export const loopBounds = (pts: Vec2[]) => ({
  minX: Math.min(...pts.map((p) => p.x)), maxX: Math.max(...pts.map((p) => p.x)),
  minY: Math.min(...pts.map((p) => p.y)), maxY: Math.max(...pts.map((p) => p.y)),
});

export const SAFETY_LIMITS = {
  plateThicknessMm: { warn: 1.2, hard: 1.0, rule: '箱体板厚 ≥1.2mm（硬限 1.0）' },
  wallClearanceMm: { warn: 3, hard: 1.5, rule: '电芯到金属壁净距 ≥3mm（硬限 1.5）' },
  topClearanceMm: { warn: 14, hard: 12, rule: '顶面净空 ≥14mm（采样线抬 12+2）' },
  mainTerminalGapMm: { warn: 30, hard: 20, rule: '总正总负引出点间距 ≥30mm' },
  currentDensity: { copper: 5, nickel: 10, 'nickel-plated-steel': 8, 'copper-nickel': 6, aluminum: 5 } as Record<string, number>,
};

export interface DomainIssue { level: 'bad' | 'warn'; title: string; detail: string; rule: string }
const rectOf = (u: number, v: number, w: number, h: number) => ({ x1: u - w / 2, x2: u + w / 2, y1: v - h / 2, y2: v + h / 2 });
const overlapArea = (a: ReturnType<typeof rectOf>, b: ReturnType<typeof rectOf>) =>
  Math.max(0, Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1)) * Math.max(0, Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1));

/** 孔冲突：孔-孔/孔-件/孔-折弯/孔-边，按面板局部 u/v，面积<0.8mm² 噪声忽略。 */
export function holeIssues(input: DesignInput): DomainIssue[] {
  const enc = input.enclosure, issues: DomainIssue[] = [];
  const cuts = input.cutouts ?? [], comps = input.components ?? [];
  const bend = (enc.bendRadiusMm ?? 2) + (enc.plateThicknessMm ?? 1.5);
  for (const c of cuts) {
    const b = loopBounds(cutLoop(c));
    const r = rectOf(c.uMm, c.vMm, b.maxX - b.minX, b.maxY - b.minY);
    const [fw, fh] = faceDims(c.face, enc);
    if (r.x1 < -fw / 2 || r.x2 > fw / 2 || r.y1 < -fh / 2 || r.y2 > fh / 2)
      issues.push({ level: 'bad', title: '开孔出板边', detail: `${c.face} 面开孔超出面板边框`, rule: '开孔轮廓须完整落在面板内' });
    else if (Math.min(r.x1 + fw / 2, fw / 2 - r.x2, r.y1 + fh / 2, fh / 2 - r.y2) < bend)
      issues.push({ level: 'warn', title: '开孔压折弯区', detail: `${c.face} 面开孔距板边 <${bend.toFixed(1)}mm`, rule: '孔边距折弯圆角 ≥ r+t' });
    for (const comp of comps) {
      if (comp.face !== c.face || comp.id === c.sourceId || 'cut-' + comp.id === c.id) continue;
      const rot = Math.round((comp.rotationDeg ?? 0) / 90) % 2 !== 0;
      const area = overlapArea(r, rectOf(comp.uMm, comp.vMm, rot ? comp.heightMm : comp.widthMm, rot ? comp.widthMm : comp.heightMm));
      if (area >= 0.8) issues.push({ level: 'bad', title: '开孔压元器件', detail: `${c.face} 面开孔压「${comp.label}」${area.toFixed(0)}mm²`, rule: '开孔不得与元器件占地重叠' });
    }
  }
  for (let i = 0; i < cuts.length; i++) for (let j = i + 1; j < cuts.length; j++) {
    const a = cuts[i], b2 = cuts[j]; if (a.face !== b2.face) continue;
    const ba = loopBounds(cutLoop(a)), bb = loopBounds(cutLoop(b2));
    const area = overlapArea(rectOf(a.uMm, a.vMm, ba.maxX - ba.minX, ba.maxY - ba.minY), rectOf(b2.uMm, b2.vMm, bb.maxX - bb.minX, bb.maxY - bb.minY));
    if (area >= 0.8) issues.push({ level: 'bad', title: '开孔互相重叠', detail: `${a.face} 面两孔重叠 ${area.toFixed(0)}mm²`, rule: '同面开孔不得重叠' });
  }
  return issues;
}

/** 电芯碰撞：圆柱按圆、方壳按 AABB，空间哈希。 */
export function cellCollisions(input: DesignInput, cells: DesignOutput['cells']): { a: number; b: number; overlapMm: number }[] {
  const cell = input.cell, cyl = cell.form === 'cylindrical';
  const w = cyl ? (cell.diameterMm ?? 32) : (cell.widthMm ?? 160);
  const d = cyl ? w : (cell.depthMm ?? 50);
  const grid = new Map<string, typeof cells>();
  const out: { a: number; b: number; overlapMm: number }[] = [];
  for (const c of cells) {
    const gx = Math.floor(c.xMm / w), gz = Math.floor(c.zMm / Math.max(d, 1));
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      for (const o of grid.get(`${gx + i},${gz + j},${c.layerIndex ?? 0}`) ?? []) {
        const dx = Math.abs(c.xMm - o.xMm), dz = Math.abs(c.zMm - o.zMm);
        const overlap = cyl ? w - Math.hypot(dx, dz) : Math.min(w - dx, d - dz);
        if (overlap > 0.05 && (cyl || (dx < w && dz < d))) out.push({ a: o.index, b: c.index, overlapMm: Math.round(overlap * 100) / 100 });
      }
    }
    const key = `${gx},${gz},${c.layerIndex ?? 0}`;
    grid.set(key, [...(grid.get(key) ?? []), c]);
  }
  return out;
}

/** 安全校核组（03）：壁厚/净距/顶空/载流密度/引出间距/采样芯数。 */
export function safetyIssues(input: DesignInput, out: Pick<DesignOutput, 'marginsMm' | 'busbarSegments' | 'cells'>): DomainIssue[] {
  const L = SAFETY_LIMITS, issues: DomainIssue[] = [];
  const t = input.enclosure.plateThicknessMm ?? 1.5;
  if (t < L.plateThicknessMm.hard) issues.push({ level: 'bad', title: '箱体板厚不足', detail: `板厚 ${t}mm`, rule: L.plateThicknessMm.rule });
  else if (t < L.plateThicknessMm.warn) issues.push({ level: 'warn', title: '箱体板厚偏薄', detail: `板厚 ${t}mm`, rule: L.plateThicknessMm.rule });
  const clr = Math.min(out.marginsMm.left, out.marginsMm.right, out.marginsMm.front, out.marginsMm.back);
  if (clr < L.wallClearanceMm.hard) issues.push({ level: 'bad', title: '电芯到壁净距不足', detail: `最小净距 ${clr}mm`, rule: L.wallClearanceMm.rule });
  else if (clr < L.wallClearanceMm.warn) issues.push({ level: 'warn', title: '电芯到壁净距偏小', detail: `最小净距 ${clr}mm`, rule: L.wallClearanceMm.rule });
  if (out.marginsMm.top < L.topClearanceMm.hard) issues.push({ level: 'bad', title: '顶面净空不足', detail: `顶空 ${out.marginsMm.top}mm，采样线/BMS 盖不上`, rule: L.topClearanceMm.rule });
  else if (out.marginsMm.top < L.topClearanceMm.warn) issues.push({ level: 'warn', title: '顶面净空偏小', detail: `顶空 ${out.marginsMm.top}mm`, rule: L.topClearanceMm.rule });
  const densLimit = L.currentDensity[input.busbar.material] ?? 5;
  const area = input.busbar.widthMm * input.busbar.thicknessMm;
  const dens = input.loadCurrentA / Math.max(area, 0.01);
  if (dens > densLimit) issues.push({ level: 'bad', title: '汇流排电流密度超限', detail: `${dens.toFixed(1)}A/mm²（${input.loadCurrentA}A / ${area}mm²）`, rule: `该材质电流密度 ≤${densLimit}A/mm²` });
  const pos = out.cells.find((c) => c.index === (input.wiring?.mainPositiveCell ?? -1));
  const neg = out.cells.find((c) => c.index === (input.wiring?.mainNegativeCell ?? -1));
  if (pos && neg) {
    const gap = Math.hypot(pos.xMm - neg.xMm, pos.zMm - neg.zMm);
    if (gap < L.mainTerminalGapMm.hard) issues.push({ level: 'bad', title: '总正总负间距过近', detail: `引出点距 ${gap.toFixed(0)}mm`, rule: L.mainTerminalGapMm.rule });
    else if (gap < L.mainTerminalGapMm.warn) issues.push({ level: 'warn', title: '总正总负间距偏小', detail: `引出点距 ${gap.toFixed(0)}mm`, rule: L.mainTerminalGapMm.rule });
  }
  return issues;
}
