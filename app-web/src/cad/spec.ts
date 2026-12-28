// 参数化 CAD 规格树（单源）：同一份 CSG 规格喂 Manifold（显示实体/STL）与 Replicad（STEP AP242）。
// 坐标系与 PackScene 一致：x 宽、y 高（向上）、z 深，单位 mm，原点在包体中心地面。
import { normInput, type DesignInput, type DesignOutput, type Face } from '../types';

export type Prim =
  | { kind: 'box'; size: [number, number, number]; at: [number, number, number]; rotYDeg?: number }
  | { kind: 'cyl'; r: number; h: number; at: [number, number, number]; axis: 'x' | 'y' | 'z'; seg?: number }
  | { kind: 'rprism'; w: number; d: number; h: number; r: number; at: [number, number, number] }; // 圆角矩形棱柱（y 向）
export interface CadPart { id: string; label: string; add: Prim[]; sub: Prim[] }
export interface CadSpec { key: string; parts: CadPart[]; boundsMm: [number, number, number] }

const box = (sx: number, sy: number, sz: number, x: number, y: number, z: number, rotYDeg = 0): Prim =>
  ({ kind: 'box', size: [sx, sy, sz], at: [x, y, z], rotYDeg });
const cylY = (r: number, h: number, x: number, y: number, z: number, seg = 24): Prim =>
  ({ kind: 'cyl', r, h, at: [x, y, z], axis: 'y', seg });

/** 面上开孔 → 穿透箱壁的切除体（u/v 为面上坐标，口径同 PackScene facePoint） */
function cutoutPrim(face: Face, shape: string, w: number, h: number, u: number, v: number,
  enc: { innerWidthMm: number; innerDepthMm: number; innerHeightMm: number }, t: number): Prim {
  const W = enc.innerWidthMm, D = enc.innerDepthMm, H = enc.innerHeightMm, cy = H / 2 - 8, over = t + 6;
  const circle = shape === 'circle';
  const r = Math.min(w, h) / 2;
  switch (face) {
    case 'front': return circle ? { kind: 'cyl', r, h: over, at: [u, cy + v, D / 2], axis: 'z', seg: 28 } : box(w, h, over, u, cy + v, D / 2);
    case 'back': return circle ? { kind: 'cyl', r, h: over, at: [u, cy + v, -D / 2], axis: 'z', seg: 28 } : box(w, h, over, u, cy + v, -D / 2);
    case 'left': return circle ? { kind: 'cyl', r, h: over, at: [-W / 2, cy + v, u], axis: 'x', seg: 28 } : box(over, h, w, -W / 2, cy + v, u);
    case 'right': return circle ? { kind: 'cyl', r, h: over, at: [W / 2, cy + v, u], axis: 'x', seg: 28 } : box(over, h, w, W / 2, cy + v, u);
    case 'top': return circle ? cylY(r, over, u, H - 8, v, 28) : box(w, over, h, u, H - 8, v);
    case 'bottom': return circle ? cylY(r, over, u, -8, v, 28) : box(w, over, h, u, -8, v);
  }
}

export function buildCadSpec(raw: DesignInput, output: DesignOutput): CadSpec {
  const input = normInput(raw);
  const enc = input.enclosure;
  const W = enc.innerWidthMm, D = enc.innerDepthMm, H = enc.innerHeightMm;
  const t = Math.max(0.8, enc.plateThicknessMm ?? 1.5);
  const bendR = Math.max(2, enc.bendRadiusMm ?? 4);
  const cellD = input.cell.diameterMm ?? input.cell.widthMm ?? 32;
  const cellDep = input.cell.form === 'prismatic' ? (input.cell.depthMm ?? 50) : cellD;
  const cellH = input.cell.heightMm;
  const topY = (input.layers - 1) * (cellH + 14) + cellH;
  const parts: CadPart[] = [];

  // ── 箱体：外圆角棱柱 − 内腔 + 四角螺丝柱 − 组件开孔 ──
  const shellAdd: Prim[] = [{ kind: 'rprism', w: W + 2 * t, d: D + 2 * t, h: H, r: bendR + t, at: [0, H / 2 - 8, 0] }];
  const bossR = 7;
  for (const sx of [-1, 1]) for (const sz of [-1, 1])
    shellAdd.push(cylY(bossR, H - 6, sx * (W / 2 - bossR - 1), H / 2 - 8, sz * (D / 2 - bossR - 1), 20));
  const shellSub: Prim[] = [{ kind: 'rprism', w: W, d: D, h: H - t + 4, r: bendR, at: [0, (H - t + 4) / 2 - 8 + t, 0] }];
  for (const sx of [-1, 1]) for (const sz of [-1, 1])
    shellSub.push(cylY(2.6, H, sx * (W / 2 - bossR - 1), H / 2 - 8, sz * (D / 2 - bossR - 1), 14));
  for (const c of input.cutouts)
    if (c.face !== 'top') shellSub.push(cutoutPrim(c.face, c.shape, c.widthMm, c.heightMm, c.uMm, c.vMm, enc, t));
  parts.push({ id: 'enclosure', label: '箱体', add: shellAdd, sub: shellSub });

  // ── 盖板：圆角板 + 翻边裙 + 螺丝孔 + 顶面开孔 ──
  const LW = W + 14, LD = D + 14, lidY = H + 4, lidT = Math.max(2, t + 1);
  const lidAdd: Prim[] = [{ kind: 'rprism', w: LW, d: LD, h: lidT + 6, r: 8, at: [0, lidY, 0] }];
  for (const [w, d, x, z] of [[LW, 5, 0, -LD / 2 + 2.5], [LW, 5, 0, LD / 2 - 2.5],
    [5, LD, -LW / 2 + 2.5, 0], [5, LD, LW / 2 - 2.5, 0]] as const)
    lidAdd.push(box(w, 26, d, x, lidY - 16, z));
  const lidSub: Prim[] = [];
  const nx = Math.max(2, Math.round(LW / 150)), nz = Math.max(2, Math.round(LD / 150));
  const screwPts: [number, number][] = [];
  for (let i = 0; i <= nx; i++) { screwPts.push([-LW / 2 + 22 + (LW - 44) * i / nx, -LD / 2 + 20]); screwPts.push([-LW / 2 + 22 + (LW - 44) * i / nx, LD / 2 - 20]); }
  for (let i = 1; i < nz; i++) { screwPts.push([-LW / 2 + 20, -LD / 2 + 22 + (LD - 44) * i / nz]); screwPts.push([LW / 2 - 20, -LD / 2 + 22 + (LD - 44) * i / nz]); }
  for (const [x, z] of screwPts) lidSub.push(cylY(3, lidT + 16, x, lidY, z, 14));
  for (const c of input.cutouts)
    if (c.face === 'top') lidSub.push(cutoutPrim('top', c.shape, c.widthMm, c.heightMm, c.uMm, c.vMm, enc, lidT + 8));
  if (input.lidVent?.enabled)
    lidSub.push(input.lidVent.shape === 'circle'
      ? cylY(input.lidVent.sizeMm / 2, lidT + 16, 0, lidY, 0, 28)
      : box(input.lidVent.sizeMm, lidT + 16, input.lidVent.sizeMm, 0, lidY, 0));
  parts.push({ id: 'lid', label: '盖板', add: lidAdd, sub: lidSub });

  // ── 支架：顶/底孔板（真实孔阵列）──
  if (input.bracket.enabled && output.cells.length) {
    const bh = Math.max(4, input.bracket.heightMm);
    const topCells = output.cells.filter((c) => (c.layerIndex ?? 0) === input.layers - 1);
    const botCells = output.cells.filter((c) => (c.layerIndex ?? 0) === 0);
    const xs = output.cells.map((c) => c.xMm), zs = output.cells.map((c) => c.zMm);
    const pw = Math.max(...xs) - Math.min(...xs) + cellD + 14;
    const pd = Math.max(...zs) - Math.min(...zs) + cellDep + 14;
    const hole = (c: { xMm: number; zMm: number }, y: number): Prim => input.cell.form === 'cylindrical'
      ? cylY(cellD / 2 + 0.4, bh + 4, c.xMm, y, c.zMm, 20)
      : box(cellD + 0.8, bh + 4, cellDep + 0.8, c.xMm, y, c.zMm);
    const topPlateY = topY - bh / 2 - 2;
    parts.push({
      id: 'bracket-top', label: '支架上盖',
      add: [{ kind: 'rprism', w: pw, d: pd, h: bh, r: 6, at: [0, topPlateY, 0] }],
      sub: topCells.map((c) => hole(c, topPlateY)),
    });
    parts.push({
      id: 'bracket-bottom', label: '支架底板',
      add: [{ kind: 'rprism', w: pw, d: pd, h: bh, r: 6, at: [0, bh / 2 - 6, 0] }],
      sub: botCells.map((c) => hole(c, bh / 2 - 6)),
    });
  }

  // ── 汇流片：自动段条带+端盘 union（真实厚度），手绘段同口径 ──
  const cellMap = new Map(output.cells.map((c) => [c.index, c]));
  const bbAdd: Prim[] = [];
  const bw = input.busbar.widthMm, bt = Math.max(0.6, input.busbar.thicknessMm);
  for (const seg of output.busbarSegments) {
    if (seg.kind === 'main-positive' || seg.kind === 'main-negative') continue;
    const a = cellMap.get(seg.fromCell), b = cellMap.get(seg.toCell);
    if (!a || !b) continue;
    const ov = input.segmentOverrides[seg.id];
    const w = ov?.widthMm ?? bw, th = Math.max(0.6, ov?.thicknessMm ?? bt);
    const y = Math.max(a.yMm, b.yMm) + cellH + 4 + th / 2;
    const pts = [{ x: a.xMm, z: a.zMm }, ...(seg.waypoints ?? []).map((p) => ({ x: p.xMm, z: p.zMm })), { x: b.xMm, z: b.zMm }];
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i], p1 = pts[i + 1];
      const len = Math.hypot(p1.x - p0.x, p1.z - p0.z);
      if (len < 1) continue;
      bbAdd.push(box(len + w * 0.4, th, w, (p0.x + p1.x) / 2, y, (p0.z + p1.z) / 2,
        -Math.atan2(p1.z - p0.z, p1.x - p0.x) * 180 / Math.PI));
    }
    for (const p of pts) bbAdd.push(cylY(w / 2, th, p.x, y, p.z, 20));
  }
  if (bbAdd.length) parts.push({ id: 'busbar', label: '汇流片', add: bbAdd, sub: [] });

  const key = JSON.stringify([W, D, H, t, bendR, input.cutouts, input.bracket, input.busbar,
    input.series, input.parallel, input.layers, input.cell.id, input.arrangement, input.cellGapMm,
    output.busbarSegments.map((s) => s.id + (s.waypoints?.length ?? 0)), input.lidVent]);
  return { key, parts, boundsMm: [LW, H + 12, LD] };
}
