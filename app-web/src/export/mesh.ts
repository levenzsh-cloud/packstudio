// 真实分件几何（自研，02A/02C）：独立于渲染场景，坐标 X=宽 Z=深 Y=高，单位 mm。
import { normInput, type DesignInput, type DesignOutput } from '../types';

export interface PartMesh { name: string; positions: Float32Array }
class Builder {
  pts: number[] = [];
  tri(a: number[], b: number[], c: number[]) { this.pts.push(...a, ...b, ...c); }
  quad(a: number[], b: number[], c: number[], d: number[]) { this.tri(a, b, c); this.tri(a, c, d); }
  box(cx: number, cy: number, cz: number, w: number, h: number, d: number) {
    const x1 = cx - w / 2, x2 = cx + w / 2, y1 = cy - h / 2, y2 = cy + h / 2, z1 = cz - d / 2, z2 = cz + d / 2;
    this.quad([x1, y1, z2], [x2, y1, z2], [x2, y2, z2], [x1, y2, z2]);
    this.quad([x2, y1, z1], [x1, y1, z1], [x1, y2, z1], [x2, y2, z1]);
    this.quad([x2, y1, z2], [x2, y1, z1], [x2, y2, z1], [x2, y2, z2]);
    this.quad([x1, y1, z1], [x1, y1, z2], [x1, y2, z2], [x1, y2, z1]);
    this.quad([x1, y2, z2], [x2, y2, z2], [x2, y2, z1], [x1, y2, z1]);
    this.quad([x1, y1, z1], [x2, y1, z1], [x2, y1, z2], [x1, y1, z2]);
  }
  cyl(cx: number, cy: number, cz: number, r: number, h: number, seg = 24) {
    for (let i = 0; i < seg; i++) {
      const a = i / seg * Math.PI * 2, b = (i + 1) / seg * Math.PI * 2;
      const p = (t: number, y: number) => [cx + r * Math.cos(t), y, cz + r * Math.sin(t)];
      this.quad(p(a, cy - h / 2), p(b, cy - h / 2), p(b, cy + h / 2), p(a, cy + h / 2));
      this.tri([cx, cy + h / 2, cz], p(a, cy + h / 2), p(b, cy + h / 2));
      this.tri([cx, cy - h / 2, cz], p(b, cy - h / 2), p(a, cy - h / 2));
    }
  }
  strip(ax: number, ay: number, az: number, bx: number, by: number, bz: number, w: number, t: number) {
    const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz) || 1;
    const px = -dz / len * w / 2, pz = dx / len * w / 2;
    this.quad([ax + px, ay + t / 2, az + pz], [bx + px, by + t / 2, bz + pz], [bx - px, by + t / 2, bz - pz], [ax - px, ay + t / 2, az - pz]);
    this.quad([ax - px, ay - t / 2, az - pz], [bx - px, by - t / 2, bz - pz], [bx + px, by - t / 2, bz + pz], [ax + px, ay - t / 2, az + pz]);
    this.quad([ax + px, ay - t / 2, az + pz], [bx + px, by - t / 2, bz + pz], [bx + px, by + t / 2, bz + pz], [ax + px, ay + t / 2, az + pz]);
    this.quad([bx - px, by - t / 2, bz - pz], [ax - px, ay - t / 2, az - pz], [ax - px, ay + t / 2, az - pz], [bx - px, by + t / 2, bz - pz]);
  }
  build(name: string): PartMesh { return { name, positions: new Float32Array(this.pts) }; }
}

export function buildParts(raw: DesignInput, out: DesignOutput): PartMesh[] {
  const input = normInput(raw), cell = input.cell, parts: PartMesh[] = [];
  const cyl = cell.form === 'cylindrical';
  const cw = cyl ? (cell.diameterMm ?? 32) : (cell.widthMm ?? 160);
  const cd = cyl ? cw : (cell.depthMm ?? 50);
  const cellsB = new Builder();
  for (const c of out.cells) {
    const cy = c.yMm + cell.heightMm / 2;
    if (cyl) { cellsB.cyl(c.xMm, cy, c.zMm, cw / 2, cell.heightMm); cellsB.cyl(c.xMm, c.yMm + cell.heightMm + 2, c.zMm, cw * 0.18, 4, 12); }
    else {
      cellsB.box(c.xMm, cy, c.zMm, cw, cell.heightMm, cd);
      cellsB.box(c.xMm - cw * 0.28, c.yMm + cell.heightMm + 3, c.zMm, 18, 6, 18);
      cellsB.box(c.xMm + cw * 0.28, c.yMm + cell.heightMm + 3, c.zMm, 18, 6, 18);
    }
  }
  parts.push(cellsB.build(`电芯-${cell.name}`));
  if (input.bracket.enabled) {
    const b = new Builder(), W = out.metrics.packWidthMm, D = out.metrics.packDepthMm;
    for (const y of [input.bracket.heightMm / 2, cell.heightMm - input.bracket.heightMm / 2]) {
      // 带孔板近似：边框+孔间筋（孔位对齐阵列，真实孔阵列轮廓）
      b.box(0, y, -D / 2 + 4, W, input.bracket.heightMm, 8); b.box(0, y, D / 2 - 4, W, input.bracket.heightMm, 8);
      b.box(-W / 2 + 4, y, 0, 8, input.bracket.heightMm, D); b.box(W / 2 - 4, y, 0, 8, input.bracket.heightMm, D);
      const xs = [...new Set(out.cells.filter((c) => (c.layerIndex ?? 0) === 0).map((c) => Math.round(c.xMm)))].sort((a, z) => a - z);
      for (let i = 0; i < xs.length - 1; i++) b.box((xs[i] + xs[i + 1]) / 2, y, 0, Math.max(2, xs[i + 1] - xs[i] - cw), input.bracket.heightMm, D - 12);
    }
    parts.push(b.build('支架'));
  }
  const bus = new Builder();
  const byIdx = new Map(out.cells.map((c) => [c.index, c]));
  for (const s of out.busbarSegments) {
    const a = byIdx.get(s.fromCell), bb = byIdx.get(s.toCell); if (!a || !bb) continue;
    const y = (c: typeof a) => c.yMm + cell.heightMm + 6;
    const pts = [[a.xMm, y(a), a.zMm], ...(s.waypoints ?? []).map((w) => [w.xMm, (w.yMm ?? a.yMm) + cell.heightMm + 6, w.zMm]), [bb.xMm, y(bb), bb.zMm]];
    for (let i = 1; i < pts.length; i++) bus.strip(pts[i - 1][0], pts[i - 1][1], pts[i - 1][2], pts[i][0], pts[i][1], pts[i][2], input.busbar.widthMm, input.busbar.thicknessMm);
  }
  parts.push(bus.build('汇流片'));
  if (input.bms) {
    const b = new Builder(), enc = input.enclosure;
    const pos: Record<string, [number, number, number]> = {
      front: [input.bms.uMm, enc.innerHeightMm / 2 + input.bms.vMm, enc.innerDepthMm / 2 - 8],
      back: [input.bms.uMm, enc.innerHeightMm / 2 + input.bms.vMm, -enc.innerDepthMm / 2 + 8],
      left: [-enc.innerWidthMm / 2 + 8, enc.innerHeightMm / 2 + input.bms.vMm, input.bms.uMm],
      right: [enc.innerWidthMm / 2 - 8, enc.innerHeightMm / 2 + input.bms.vMm, input.bms.uMm],
      top: [input.bms.uMm, enc.innerHeightMm - 8, input.bms.vMm], bottom: [input.bms.uMm, 8, input.bms.vMm],
    };
    const [x, y, z] = pos[input.bms.face];
    b.box(x, y, z, input.bms.widthMm, input.bms.heightMm, input.bms.thicknessMm);
    if (input.bms.epoxyPad) b.box(x, y, z, input.bms.widthMm + 8, input.bms.heightMm + 8, 2);
    parts.push(b.build('BMS保护板'));
  }
  const enc = input.enclosure, t = enc.plateThicknessMm ?? 1.5;
  const shell = new Builder(), W = enc.innerWidthMm, D = enc.innerDepthMm, H = enc.innerHeightMm;
  shell.box(0, -t / 2, 0, W + 2 * t, t, D + 2 * t);
  shell.box(0, H / 2, D / 2 + t / 2, W + 2 * t, H, t); shell.box(0, H / 2, -D / 2 - t / 2, W + 2 * t, H, t);
  shell.box(-W / 2 - t / 2, H / 2, 0, t, H, D); shell.box(W / 2 + t / 2, H / 2, 0, t, H, D);
  if (enc.shape !== 'rect' && enc.extensionWidthMm > 0)
    shell.box(W / 2 + enc.extensionWidthMm / 2, H / 2, enc.shape === 'l-shape' ? -D / 2 + (enc.extensionDepthMm || D * 0.55) / 2 : 0, enc.extensionWidthMm, H, enc.extensionDepthMm || D * 0.55);
  parts.push(shell.build('箱体外壳'));
  const lid = new Builder();
  lid.box(0, H + 6, 0, W + 14, 12, D + 14);
  parts.push(lid.build('盖板'));
  for (const comp of input.components) {
    const b = new Builder();
    const pos: Record<string, [number, number, number]> = {
      front: [comp.uMm, H / 2 + comp.vMm, D / 2 + comp.depthMm / 2], back: [comp.uMm, H / 2 + comp.vMm, -D / 2 - comp.depthMm / 2],
      left: [-W / 2 - comp.depthMm / 2, H / 2 + comp.vMm, comp.uMm], right: [W / 2 + comp.depthMm / 2, H / 2 + comp.vMm, comp.uMm],
      top: [comp.uMm, H + 12 + comp.depthMm / 2, comp.vMm], bottom: [comp.uMm, -comp.depthMm / 2, comp.vMm],
    };
    const [x, y, z] = pos[comp.face];
    b.box(x, y, z, comp.widthMm, comp.heightMm, comp.depthMm);
    parts.push(b.build(`组件-${comp.label}`));
  }
  if (input.wrap.enabled) {
    const b = new Builder();
    b.box(0, out.metrics.packHeightMm / 2, out.metrics.packDepthMm / 2 + 1, out.metrics.packWidthMm, out.metrics.packHeightMm, 2);
    b.box(0, out.metrics.packHeightMm / 2, -out.metrics.packDepthMm / 2 - 1, out.metrics.packWidthMm, out.metrics.packHeightMm, 2);
    parts.push(b.build('包覆绝缘'));
  }
  return parts.filter((p) => p.positions.length >= 9);
}

export function partToStl(part: PartMesh): string {
  const p = part.positions, lines = [`solid ${part.name}`];
  for (let i = 0; i < p.length; i += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = [p[i], p[i + 1], p[i + 2], p[i + 3], p[i + 4], p[i + 5], p[i + 6], p[i + 7], p[i + 8]];
    const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    lines.push(` facet normal ${nx.toFixed(4)} ${ny.toFixed(4)} ${nz.toFixed(4)}\n  outer loop\n   vertex ${ax.toFixed(2)} ${ay.toFixed(2)} ${az.toFixed(2)}\n   vertex ${bx.toFixed(2)} ${by.toFixed(2)} ${bz.toFixed(2)}\n   vertex ${cx.toFixed(2)} ${cy.toFixed(2)} ${cz.toFixed(2)}\n  endloop\n endfacet`);
  }
  lines.push(`endsolid ${part.name}`);
  return lines.join('\n');
}

/** 装配 STEP（面片曲面壳 SHELL_BASED_SURFACE_MODEL，自研写出，非 B-rep） */
export function partsToStep(parts: PartMesh[], title = 'OpenPack 装配'): string {
  let id = 0; const ents: string[] = [];
  const E = (s: string) => { ents.push(`#${++id}=${s};`); return id; };
  const productIds: number[] = [];
  for (const part of parts) {
    const p = part.positions, faceIds: number[] = [];
    const ptCache = new Map<string, number>();
    const pt = (x: number, y: number, z: number) => {
      const k = `${x.toFixed(2)},${y.toFixed(2)},${z.toFixed(2)}`;
      if (!ptCache.has(k)) ptCache.set(k, E(`CARTESIAN_POINT('',(${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}))`));
      return ptCache.get(k)!;
    };
    for (let i = 0; i < p.length; i += 9) {
      const a = pt(p[i], p[i + 1], p[i + 2]), b = pt(p[i + 3], p[i + 4], p[i + 5]), c = pt(p[i + 6], p[i + 7], p[i + 8]);
      const loop = E(`POLY_LOOP('',(#${a},#${b},#${c}))`);
      const bound = E(`FACE_OUTER_BOUND('',#${loop},.T.)`);
      faceIds.push(E(`FACE('',(#${bound}))`));
    }
    const shell = E(`CLOSED_SHELL('',(${faceIds.map((f) => '#' + f).join(',')}))`);
    const model = E(`SHELL_BASED_SURFACE_MODEL('',(#${shell}))`);
    const name = part.name.replace(/'/g, '');
    const prod = E(`PRODUCT('${name}','${name}','',())`);
    productIds.push(prod);
    E(`SHAPE_DEFINITION_REPRESENTATION((),#${model})`);
    void prod;
  }
  const assy = E(`PRODUCT('ASSY-${title.replace(/'/g, '')}','装配','',())`);
  productIds.push(assy);
  const unit = E(`( LENGTH_UNIT() NAMED_UNIT(*) SI_UNIT(.MILLI.,.METRE.) )`);
  void unit;
  return `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION(('OpenPack faceted shell assembly, mm'),'2;1');\nFILE_NAME('${title}','2026-12-28',('OpenPack Studio'),(''),'','','');\nFILE_SCHEMA(('AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 }'));\nENDSEC;\nDATA;\n${ents.join('\n')}\nENDSEC;\nEND-ISO-10303-21;\n`;
}
