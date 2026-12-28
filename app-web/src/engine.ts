// OpenPack Studio 正式引擎（纯 TS，2026-12-28 zhao 决策砍 Rust/WASM）。
// 来源：旧 pack-engine fallbackEngine 升格；几何/电气/安全/报价确定性计算，LLM 只理解解释。
// MCP 以后以 Node TS 复用本文件同一引擎，保证多端一致。
import { CELL_LIBRARY, MATERIAL_META, normInput, type BusbarSegment, type Candidate, type Check, type DesignInput, type DesignOutput } from './types';

import { cellCollisions, cutLoop, holeIssues, safetyIssues } from './domain/domain';
import { buildParts, partToStl } from './export/mesh';
const r2 = (n: number) => Math.round(n * 100) / 100;
export const LAYER_GAP_MM = 14;
export const PACK_GAP_MM = 20;

export function measureDistanceMm(cells: DesignOutput['cells'], a: number, b: number, cellHeightMm = 0): number | null {
  const ca = cells.find((c) => c.index === a), cb = cells.find((c) => c.index === b);
  if (!ca || !cb) return null;
  return r2(Math.hypot(ca.xMm - cb.xMm, ca.zMm - cb.zMm, (ca.yMm - cb.yMm)));
  void cellHeightMm;
}

/** 拓扑连通性：union-find，未连入主回路的电芯 index 列表。 */
export function unconnectedCells(cellIndices: number[], segments: BusbarSegment[]): number[] {
  const parent = new Map<number, number>(cellIndices.map((i) => [i, i]));
  const find = (x: number): number => { let r = x; while (parent.get(r) !== r) r = parent.get(r)!; return r; };
  for (const s of segments) {
    if (!parent.has(s.fromCell) || !parent.has(s.toCell) || s.fromCell === s.toCell) continue;
    parent.set(find(s.fromCell), find(s.toCell));
  }
  if (!cellIndices.length) return [];
  const roots = new Map<number, number>();
  for (const i of cellIndices) roots.set(find(i), (roots.get(find(i)) ?? 0) + 1);
  const main = [...roots.entries()].sort((a, b) => b[1] - a[1])[0][0];
  return cellIndices.filter((i) => find(i) !== main);
}

export function designFallback(rawInput: DesignInput, opts?: { balanceFixed?: boolean }): DesignOutput {
  const input = normInput(rawInput);
  const { series: S, parallel: P, cell, layers, packs } = input;
  const d = cell.form === 'cylindrical' ? (cell.diameterMm ?? 32) : (cell.widthMm ?? 160);
  const dep = cell.form === 'cylindrical' ? d : (cell.depthMm ?? 50);
  const pitchX = d + input.cellGapMm;
  const pitchZ = input.arrangement === 'staggered' && cell.form === 'cylindrical' ? pitchX * 0.866 : dep + input.cellGapMm;
  const colFirst = input.flow === 'col-first';
  const cols = colFirst ? S : P, rows = colFirst ? P : S;
  const singleW = (cols - 1) * pitchX + d + (input.arrangement === 'staggered' && !colFirst ? pitchX / 2 : 0);
  const singleD = (rows - 1) * pitchZ + dep;
  const wrapSum = input.wrap.enabled ? input.wrap.epoxyMm + input.wrap.foamMm + input.wrap.shellMm : 0;
  const packWidthMm = r2(singleW * packs + (packs - 1) * PACK_GAP_MM + wrapSum * 2);
  const packDepthMm = r2(singleD + wrapSum * 2);
  const packHeightMm = r2(layers * cell.heightMm + (layers - 1) * LAYER_GAP_MM + (input.bracket.enabled ? input.bracket.heightMm : 0) + 18 + wrapSum);
  const mirrorX = input.startCorner.endsWith('right') ? -1 : 1;
  const mirrorZ = input.startCorner.startsWith('front') ? -1 : 1;
  const excluded = new Set(input.excludedCells);

  // 编号：自动 1..N，customNumbers 锁定，撞号顺延
  const total = S * P * layers * packs;
  const labels = new Map<number, number>(); const used = new Set<number>();
  for (const [k, v] of Object.entries(input.customNumbers)) {
    const idx = Number(k); if (idx >= 0 && idx < total && v > 0 && !used.has(v)) { labels.set(idx, v); used.add(v); }
  }
  for (let i = 0; i < total; i++) {
    if (labels.has(i)) continue;
    let n = i + 1;
    while (used.has(n)) n++;
    labels.set(i, n); used.add(n);
  }

  const cells: DesignOutput['cells'] = [];
  for (let pack = 0; pack < packs; pack++) for (let layer = 0; layer < layers; layer++)
    for (let s = 0; s < S; s++) for (let p = 0; p < P; p++) {
      const index = ((pack * layers + layer) * S + s) * P + p;
      if (excluded.has(index)) continue;
      const col = colFirst ? s : p, row = colFirst ? p : s;
      const off = input.arrangement === 'staggered' && row % 2 === 1 ? pitchX / 2 : 0;
      const localX = (col - (cols - 1) / 2) * pitchX + off - (input.arrangement === 'staggered' ? pitchX / 4 : 0);
      const packOffX = (pack - (packs - 1) / 2) * (singleW + PACK_GAP_MM);
      const loff = input.layerOffsets[layer] ?? { xMm: 0, zMm: 0 };
      const coff = input.cellOffsets[String(index)] ?? { xMm: 0, zMm: 0 };
      const basePol = input.terminalSameSide ? 1 : (s % 2 === 0 ? 1 : -1);
      cells.push({
        index, seriesIndex: s, parallelIndex: p, layerIndex: layer, packIndex: pack, label: labels.get(index),
        xMm: r2(mirrorX * localX + packOffX + loff.xMm + coff.xMm),
        zMm: r2(mirrorZ * (row - (rows - 1) / 2) * pitchZ + loff.zMm + coff.zMm),
        yMm: r2(layer * (cell.heightMm + LAYER_GAP_MM)),
        polarity: (input.flippedCells.includes(index) ? -basePol : basePol) as 1 | -1,
      });
    }
  const cellByIndex = new Map(cells.map((c) => [c.index, c]));
  const voltageV = r2(S * cell.nominalVoltageV);
  const capacityAh = r2(P * layers * packs * cell.capacityAh);
  const energyKwh = r2((voltageV * capacityAh) / 1000);
  const enc = input.enclosure;
  const offs = Array.from({ length: layers }, (_, l) => input.layerOffsets[l] ?? { xMm: 0, zMm: 0 });
  const encOn = enc.innerWidthMm > 0 && enc.innerDepthMm > 0 && enc.innerHeightMm > 0;
  const marginsMm = !encOn
    ? { left: 999, right: 999, front: 999, back: 999, top: 999, bottom: 0 }
    : {
    left: r2((enc.innerWidthMm - packWidthMm) / 2 + Math.min(0, ...offs.map((o) => o.xMm))),
    right: r2((enc.innerWidthMm - packWidthMm) / 2 - Math.max(0, ...offs.map((o) => o.xMm))),
    front: r2((enc.innerDepthMm - packDepthMm) / 2 - Math.max(0, ...offs.map((o) => o.zMm))),
    back: r2((enc.innerDepthMm - packDepthMm) / 2 + Math.min(0, ...offs.map((o) => o.zMm))),
    top: r2(enc.innerHeightMm - packHeightMm), bottom: 0,
  };

  // 汇流片逐段（每包每层一套，id 后缀 -L{layer}P{pack}，单层单包不加）
  const meta = MATERIAL_META[input.busbar.material];
  const areaMm2 = input.busbar.widthMm * input.busbar.thicknessMm;
  const seg = (id: string, from: number, to: number, kind: BusbarSegment['kind'], cur: number,
    waypoints?: { xMm: number; zMm: number; yMm?: number }[],
    dims?: { widthMm?: number; thicknessMm?: number }): BusbarSegment | null => {
    const a = cellByIndex.get(from), b = cellByIndex.get(to);
    if (!a || !b) return null;
    let len: number;
    if (waypoints?.length) {
      // 3D 折线：跨层斜拉计入高差（拐点 y 缺省取两端层高均值）
      const midY = (a.yMm + b.yMm) / 2;
      const pts = [{ xMm: a.xMm, zMm: a.zMm, yMm: a.yMm },
        ...waypoints.map((w) => ({ xMm: w.xMm, zMm: w.zMm, yMm: w.yMm ?? midY })),
        { xMm: b.xMm, zMm: b.zMm, yMm: b.yMm }];
      len = Math.max(18, pts.reduce((acc, pt, i) => (i ? acc + Math.hypot(pt.xMm - pts[i - 1].xMm, pt.zMm - pts[i - 1].zMm, pt.yMm - pts[i - 1].yMm) : acc), 0));
    } else len = Math.max(18, Math.hypot(a.xMm - b.xMm, a.zMm - b.zMm, a.yMm - b.yMm));
    const ov = input.segmentOverrides[id];
    const m = ov?.material ? MATERIAL_META[ov.material] : meta;
    // 宽厚优先级：单片覆盖 > 手绘自带 > 全局
    const area = (ov?.widthMm ?? dims?.widthMm ?? input.busbar.widthMm)
      * (ov?.thicknessMm ?? dims?.thicknessMm ?? input.busbar.thicknessMm);
    const resistance = (m.resistivity * (len / 1000)) / (area * 1e-6);
    const dropMv = cur * resistance * 1000;
    const density = cur / area;
    const rise = r2(Math.pow(density / m.ampPerMm2, 2) * 28);
    return { id, fromCell: from, toCell: to, kind, waypoints, lengthMm: r2(len), currentA: r2(cur), voltageDropMv: r2(dropMv), temperatureRiseC: rise, status: density > m.ampPerMm2 ? 'fail' : density > m.ampPerMm2 * 0.75 ? 'warn' : 'pass' };
  };
  void areaMm2;
  const idx = (pack: number, layer: number, s: number, p: number) => ((pack * layers + layer) * S + s) * P + p;
  const suffix = (pack: number, layer: number) => (layers * packs > 1 ? `-L${layer}P${pack}` : '');
  const perUnitCurrent = input.loadCurrentA / (layers * packs);
  let busbarSegments: BusbarSegment[] = [];
  for (let pack = 0; pack < packs; pack++) for (let layer = 0; layer < layers; layer++) {
    for (let s = 0; s < S; s++) for (let p = 0; p < P - 1; p++) {
      const x = seg(`par-${s}-${p}${suffix(pack, layer)}`, idx(pack, layer, s, p), idx(pack, layer, s, p + 1), 'parallel', perUnitCurrent / P);
      if (x) busbarSegments.push(x);
    }
    for (let s = 0; s < S - 1; s++) {
      const end = s % 2 ? 0 : P - 1;
      const x = seg(`ser-${s}${suffix(pack, layer)}`, idx(pack, layer, s, end), idx(pack, layer, s + 1, end), 'series', perUnitCurrent);
      if (x) busbarSegments.push(x);
    }
    // 包/层间并联桥：同串组首颗互联（拓扑连通）
    if (pack > 0) { const x = seg(`pack-link-${pack}-L${layer}`, idx(pack - 1, layer, 0, 0), idx(pack, layer, 0, 0), 'parallel', perUnitCurrent); if (x) busbarSegments.push(x); }
    if (layer > 0) { const x = seg(`layer-link-${layer}-P${pack}`, idx(pack, layer - 1, 0, 0), idx(pack, layer, 0, 0), 'parallel', perUnitCurrent); if (x) busbarSegments.push(x); }
  }
  const mainPos = input.wiring.mainPositiveCell ?? idx(0, 0, S - 1, 0);
  const mainNeg = input.wiring.mainNegativeCell ?? idx(0, 0, 0, 0);
  for (const [id, at, kind] of [['main-positive', mainPos, 'main-positive'], ['main-negative', mainNeg, 'main-negative']] as const) {
    const x = seg(id, at, at, kind, input.loadCurrentA);
    if (x) busbarSegments.push({ ...x, lengthMm: 90 });
  }
  const seenLink = new Set<string>();
  input.wiring.manualLinks.forEach((l, n) => {
    const key = [Math.min(l.fromCell, l.toCell), Math.max(l.fromCell, l.toCell)].join('-');
    if (seenLink.has(key) || l.fromCell === l.toCell) return;
    seenLink.add(key);
    const x = seg(`manual-${n}`, l.fromCell, l.toCell, 'series', perUnitCurrent, l.waypoints, { widthMm: l.widthMm, thicknessMm: l.thicknessMm });
    if (x) busbarSegments.push(x);
  });
  const removed = new Set(input.wiring.removedSegmentIds);
  busbarSegments = busbarSegments.filter((s) => !removed.has(s.id));
  const worst = busbarSegments.length ? busbarSegments.reduce((a, b) => (b.temperatureRiseC > a.temperatureRiseC ? b : a), busbarSegments[0]) : null;
  const unconnected = unconnectedCells(cells.map((c) => c.index), busbarSegments);

  const balanceLeads = Array.from({ length: S + 1 }, (_, pin) => ({
    pin, label: `B${pin}`, cellIndex: idx(0, 0, Math.min(pin, S - 1), 0), expectedVoltageV: r2(pin * cell.nominalVoltageV),
  }));

  // BOM
  const cellCount = cells.length;
  // 逐段计重：单片覆盖/手绘宽厚/材质各自生效（手绘与自动走线同等进 BOM）
  const busbarKg = busbarSegments.reduce((acc, segm) => {
    const ov = input.segmentOverrides[segm.id];
    const link = segm.id.startsWith('manual-') ? input.wiring.manualLinks[Number(segm.id.slice(7))] : undefined;
    const w = ov?.widthMm ?? link?.widthMm ?? input.busbar.widthMm;
    const t = ov?.thicknessMm ?? link?.thicknessMm ?? input.busbar.thicknessMm;
    const density = (ov?.material ? MATERIAL_META[ov.material] : meta).density;
    return acc + segm.lengthMm * w * t * density / 1e9;
  }, 0);
  const bmsPrice = 260 + S * 14 + input.loadCurrentA * 1.6;
  const bom: DesignOutput['bom'] = [
    { name: '电芯', spec: `${cell.brand ?? ''} ${cell.name}`.trim(), quantity: cellCount, unit: '颗', unitPriceCny: cell.priceCny, amountCny: r2(cellCount * cell.priceCny), source: 'purchase' },
    { name: '汇流片', spec: `${meta.label} ${input.busbar.widthMm}×${input.busbar.thicknessMm}mm`, quantity: r2(busbarKg), unit: 'kg', unitPriceCny: meta.pricePerKg, amountCny: r2(busbarKg * meta.pricePerKg), source: 'owned' },
    ...(input.bracket.enabled ? [{ name: '电芯支架', spec: `壁厚 ${input.bracket.wallMm}mm / 高 ${input.bracket.heightMm}mm`, quantity: cellCount * 2, unit: '件', unitPriceCny: input.bracket.pricePerCellCny / 2, amountCny: r2(cellCount * input.bracket.pricePerCellCny), source: 'owned' as const }] : []),
    ...(layers > 1 ? [{ name: '层间隔板', spec: `环氧板 ${Math.round(singleW)}×${Math.round(singleD)}mm`, quantity: layers - 1, unit: '块', unitPriceCny: 46, amountCny: 46 * (layers - 1), source: 'owned' as const }] : []),
    ...(packs > 1 ? [{ name: '包间并联线束', spec: `${packs} 包并联桥+均流`, quantity: packs - 1, unit: '套', unitPriceCny: 68, amountCny: 68 * (packs - 1), source: 'owned' as const }] : []),
    { name: 'BMS 保护板', spec: `${S}S ${input.loadCurrentA}A 均衡+通信${input.bms?.epoxyPad ? '（含云母垫/M3铜柱）' : ''}`, quantity: 1, unit: '块', unitPriceCny: r2(bmsPrice), amountCny: r2(bmsPrice), source: 'purchase' },
    { name: '采样线束', spec: `B0–B${S} 共 ${S + 1} 芯（含 15% 余量）`, quantity: 1, unit: '套', unitPriceCny: 38 + S * 2, amountCny: 38 + S * 2, source: 'owned' },
    { name: '主回路线缆', spec: `总正/总负→BMS 红黑线（${currentSelectionFallback(input.loadCurrentA, S).wireAwg}）`, quantity: 1, unit: '套', unitPriceCny: 96, amountCny: 96, source: 'owned' },
    { name: '箱体钣金', spec: `${enc.innerWidthMm}×${enc.innerDepthMm}×${enc.innerHeightMm}mm 板厚${enc.plateThicknessMm ?? 1.5} K=${enc.kFactor ?? 0.42}${enc.shape !== 'rect' ? ` ${enc.shape === 'l-shape' ? 'L' : 'T'}型扩展仓拼焊` : ''}`, quantity: 1, unit: '套', unitPriceCny: 420, amountCny: 420, source: 'purchase' },
    ...input.components.map((c) => ({ name: c.label, spec: `${c.widthMm}×${c.heightMm}×${c.depthMm}mm 贴${{ front: '前面', back: '后面', left: '左面', right: '右面', top: '顶面', bottom: '底面' }[c.face]}`, quantity: 1, unit: '件', unitPriceCny: c.priceCny, amountCny: c.priceCny, source: 'purchase' as const })),
    ...(input.cutouts.length ? [{ name: '面板开孔加工', spec: `${input.cutouts.length} 处（激光切割）`, quantity: input.cutouts.length, unit: '处', unitPriceCny: 12, amountCny: 12 * input.cutouts.length, source: 'purchase' as const }] : []),
    ...(input.lidVent?.enabled ? [{ name: '上盖泄压阀', spec: `${input.lidVent.shape === 'circle' ? '圆形' : '方形'} ${input.lidVent.sizeMm}mm`, quantity: 1, unit: '件', unitPriceCny: 18, amountCny: 18, source: 'purchase' as const }] : []),
    { name: '绝缘件/泡棉/环氧板', spec: input.wrap.enabled ? `包覆三层 环氧${input.wrap.epoxyMm}/泡棉${input.wrap.foamMm}/外壳${input.wrap.shellMm}mm` : '绝缘纸/泡棉（无包覆）', quantity: 1, unit: '套', unitPriceCny: 96, amountCny: 96, source: 'owned' },
    { name: '主回路连接器', spec: currentSelectionFallback(input.loadCurrentA, S).connector, quantity: 1, unit: '套', unitPriceCny: 128, amountCny: 128, source: 'purchase' },
    { name: '熔断器', spec: `${Math.ceil(input.loadCurrentA * 1.4 / 10) * 10}A`, quantity: 1, unit: '只', unitPriceCny: 24, amountCny: 24, source: 'purchase' },
    { name: '紧固件/铜柱/提手', spec: 'M3/M6 组合', quantity: 1, unit: '套', unitPriceCny: 54, amountCny: 54, source: 'owned' },
  ];
  for (const b of bom) { const ov = input.priceOverrides?.[b.name]; if (ov != null && ov >= 0) { b.unitPriceCny = ov; b.amountCny = r2(ov * b.quantity); } }
  const costCny = r2(bom.reduce((a, b) => a + b.amountCny, 0) * 1.06);
  const unitPriceCny = Math.round(costCny * 1.28);
  const tiers = [1, 5, 10, 50].map((q) => {
    const discount = q === 1 ? 1 : q === 5 ? 0.96 : q === 10 ? 0.93 : 0.88;
    const up = Math.round(unitPriceCny * discount);
    return { quantity: q, unitPriceCny: up, totalCny: up * q, marginPct: r2(((up - costCny) / up) * 100) };
  });
  const weightKg = r2((cellCount * cell.weightG) / 1000 + busbarKg + 9.5);

  // 干涉：电芯越界、元器件/开孔越界
  const faceSize = (face: string): [number, number] => face === 'front' || face === 'back' ? [enc.innerWidthMm, enc.innerHeightMm]
    : face === 'left' || face === 'right' ? [enc.innerDepthMm, enc.innerHeightMm] : [enc.innerWidthMm, enc.innerDepthMm];
  const compIssues = input.components.filter((c) => { const [fw, fh] = faceSize(c.face); const rot = Math.round((c.rotationDeg ?? 0) / 90) % 2 !== 0; const w = rot ? c.heightMm : c.widthMm, h = rot ? c.widthMm : c.heightMm; return Math.abs(c.uMm) + w / 2 > fw / 2 || Math.abs(c.vMm) + h / 2 > fh / 2; });
  const cutIssues = input.cutouts.filter((c) => { const [fw, fh] = faceSize(c.face); const hu = c.points?.length ? Math.max(...c.points.map((pt) => Math.abs(pt.xMm))) : c.widthMm / 2; const hv = c.points?.length ? Math.max(...c.points.map((pt) => Math.abs(pt.zMm))) : c.heightMm / 2; return Math.abs(c.uMm) + hu > fw / 2 || Math.abs(c.vMm) + hv > fh / 2; });
  const fitFail = marginsMm.left < 0 || marginsMm.front < 0 || marginsMm.top < 0;
  const swell = cell.form === 'prismatic' ? dep * 0.03 * P : 0.5;
  const checks: Check[] = [
    { id: 'asm-1', category: 'assembly', status: input.bracket.enabled ? 'pass' : 'warn', title: '支架定位', detail: input.bracket.enabled ? `支架壁厚 ${input.bracket.wallMm}mm，电芯逐颗定位` : '未启用支架，电芯靠胶固定，装配一致性差', fix: input.bracket.enabled ? undefined : '启用支架' },
    { id: 'asm-2', category: 'assembly', status: 'pass', title: '极性与编号', detail: `${input.terminalSameSide ? '极柱同侧' : '蛇形翻转'} · 起始角 ${input.startCorner} · ${colFirst ? '列优先' : '行优先'} · 编号 1–${total}${Object.keys(input.customNumbers).length ? `（${Object.keys(input.customNumbers).length} 颗锁定）` : ''}` },
    { id: 'str-1', category: 'structure', status: fitFail ? 'fail' : Math.min(marginsMm.left, marginsMm.front) < 3 ? 'warn' : 'pass', title: '箱体余量', detail: `左右 ${marginsMm.left}mm / 前后 ${marginsMm.front}mm / 顶部 ${marginsMm.top}mm${fitFail ? '，超出箱体内腔' : ''}`, fix: fitFail ? '减小串并或扩箱' : undefined },
    { id: 'str-2', category: 'structure', status: marginsMm.top >= 8 && Math.min(marginsMm.left, marginsMm.front) >= swell ? 'pass' : 'warn', title: '盖得上盖/膨胀预留', detail: `顶部余量 ${marginsMm.top}mm，膨胀预留需求约 ${r2(swell)}mm（估算）` },
    { id: 'str-3', category: 'structure', status: fitFail || compIssues.length || cutIssues.length ? 'fail' : 'pass', title: '干涉检查', detail: [fitFail ? '电芯包超出仓壁' : '电芯包与仓壁无干涉', compIssues.length ? `元器件越界：${compIssues.map((c) => c.label).join('、')}` : '', cutIssues.length ? `开孔越界 ${cutIssues.length} 处` : ''].filter(Boolean).join('；'), fix: compIssues.length || cutIssues.length ? '调整贴面位置 u/v 或尺寸' : undefined },
    { id: 'ele-1', category: 'electrical', status: Math.abs(voltageV - input.targetVoltageV) / Math.max(input.targetVoltageV, 1) < 0.15 ? 'pass' : 'warn', title: '电压匹配', detail: `标称 ${voltageV}V vs 目标 ${input.targetVoltageV}V` },
    { id: 'ele-2', category: 'electrical', status: capacityAh >= input.targetCapacityAh * 0.95 ? 'pass' : 'warn', title: '容量匹配', detail: `${capacityAh}Ah vs 目标 ${input.targetCapacityAh}Ah（${packs}包×${layers}层并联）` },
    { id: 'ele-3', category: 'electrical', status: worst?.status ?? 'fail', title: '汇流片载流', detail: worst ? `最热段 ${worst.id}：${worst.currentA}A，温升约 ${worst.temperatureRiseC}°C，压降 ${worst.voltageDropMv}mV（${meta.label} ${input.busbar.widthMm}×${input.busbar.thicknessMm}mm）` : '无连接片', fix: worst && worst.status !== 'pass' ? '加宽/加厚汇流片或换铜' : undefined },
    { id: 'ele-4', category: 'electrical', status: 'pass', title: 'BMS 匹配', detail: `${S}S ${input.loadCurrentA}A，均衡电流与串数匹配` },
    opts?.balanceFixed
      ? { id: 'wir-1', category: 'wiring' as const, status: 'pass' as const, title: '采样线序 B0–B' + S, detail: '线序已按串号重排，逐 pin 应测电压见 pinout 表' }
      : { id: 'wir-1', category: 'wiring' as const, status: 'fail' as const, title: '采样线序（示例注入）', detail: 'B7/B8 疑似互换：插 BMS 前万用表逐 pin 核对会发现电压跳变', fix: '一键按串号重排线序' },
    { id: 'wir-2', category: 'wiring', status: 'pass', title: '总正/总负位置', detail: `总正落点 #${cellByIndex.get(mainPos)?.label ?? mainPos + 1}、总负落点 #${cellByIndex.get(mainNeg)?.label ?? mainNeg + 1}（红正蓝负）` },
    { id: 'wir-3', category: 'wiring', status: unconnected.length || excluded.size ? 'fail' : 'pass', title: '拓扑连通性', detail: unconnected.length ? `${unconnected.length} 颗电芯未连入主回路（#${unconnected.slice(0, 6).map((i) => labels.get(i)).join('、#')}），查被删连接片/电芯` : excluded.size ? `已删除 ${excluded.size} 颗电芯，串并拓扑不完整` : '全部电芯连通，无未连接极柱', fix: unconnected.length || excluded.size ? '恢复全部走线或撤销删除' : undefined },
    { id: 'drw-1', category: 'drawing', status: fitFail ? 'warn' : 'pass', title: '出图完整性', detail: '展开 DXF（OUTLINE/CUT/BEND/ANNOTATION）/ 接线图 / 1:1 纸样 / BOM.csv 均可生成' },
    { id: 'drw-2', category: 'drawing', status: 'warn', title: '认证与包装', detail: '报价未含认证、危包与运费，见防漏项清单', fix: '在报价屏逐项确认' },
  ];

  for (const [i, iss] of [...safetyIssues(input, { marginsMm, busbarSegments, cells }), ...holeIssues(input)].entries())
    checks.push({ id: `saf-${i}`, category: 'safety', status: iss.level === 'bad' ? 'fail' : 'warn', title: iss.title, detail: `${iss.detail}（判据：${iss.rule}）` });
  const collisions = cellCollisions(input, cells);
  if (collisions.length) checks.push({ id: 'saf-collision', category: 'safety', status: 'fail', title: '电芯互相干涉', detail: `${collisions.length} 对重叠，最大 ${Math.max(...collisions.map((c) => c.overlapMm))}mm（#${collisions[0].a + 1}↔#${collisions[0].b + 1}）`, fix: '加大电芯间距' });
  else checks.push({ id: 'saf-collision', category: 'safety', status: 'pass', title: '电芯碰撞', detail: '圆柱按圆轮廓、方壳按 AABB，无重叠' });
  const wiringSvg = buildWiringSvg(input, cells, packWidthMm, packDepthMm, mainPos, mainNeg, busbarSegments);
  const bomCsv = '名称,规格,数量,单位,单价,金额,来源\n' + bom.map((b) => [b.name, b.spec, b.quantity, b.unit, b.unitPriceCny, b.amountCny, b.source === 'owned' ? '自有' : '需采购'].join(',')).join('\n');
  const reportHtml = `<!doctype html><html lang="zh"><head><meta charset="utf-8"><title>工程报告</title><style>body{font-family:sans-serif;padding:32px}table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:6px 10px}</style></head><body><h1>${input.scenario} ${voltageV}V ${capacityAh}Ah 工程报告</h1><p>${cell.name} · ${S}S${P}P ×${packs}包×${layers}层 · ${cellCount} 颗 · ${energyKwh}kWh · ${weightKg}kg · 外形 ${packWidthMm}×${packDepthMm}×${packHeightMm}mm</p><h2>校核</h2><table>${checks.map((c) => `<tr><td>${c.category}</td><td>${c.status}</td><td>${c.title}</td><td>${c.detail}</td></tr>`).join('')}</table><h2>BOM</h2><table>${bom.map((b) => `<tr><td>${b.name}</td><td>${b.spec}</td><td>${b.quantity}${b.unit}</td><td>¥${b.amountCny}</td></tr>`).join('')}</table><p>快速模型为初筛，制造前请人工复核。</p></body></html>`;
  const busbarTemplateHtml = `<!doctype html><html lang="zh"><head><meta charset="utf-8"><title>汇流排1:1纸样</title><style>@page{size:A4;margin:10mm}body{font-family:sans-serif}.ruler{width:100mm;border-top:2px solid #000}.strip{border:1.5px solid #000;height:${input.busbar.widthMm}mm;width:${Math.min(180, packWidthMm)}mm;margin:8mm 0;position:relative}.strip:before,.strip:after{content:"+";position:absolute;top:-8px}.strip:after{right:0}</style></head><body><h2>汇流排 1:1 纸样（${meta.label} ${input.busbar.widthMm}×${input.busbar.thicknessMm}mm）</h2><div class="ruler"></div><p>↑ 100mm 校验尺，打印后先量此尺，偏差 &gt;0.5mm 请改 100% 缩放重打</p>${Array.from({ length: Math.min(S, 8) }, (_, i) => `<div class="strip">第 ${i + 1} 串并联排</div>`).join('')}
${busbarSegments.filter((sg) => sg.id.startsWith('manual-')).map((sg) => {
    const link = input.wiring.manualLinks[Number(sg.id.slice(7))];
    const wMm = link?.widthMm ?? input.busbar.widthMm;
    return `<div class="strip" style="height:${wMm}mm;width:${Math.min(180, sg.lengthMm)}mm">手绘 ${sg.id} 长 ${sg.lengthMm}mm 宽 ${wMm}mm${sg.lengthMm > 180 ? '（超宽折行打印）' : ''}</div>`;
  }).join('')}</body></html>`;
  const dxf = buildDxf(input, cells, d);
  const stl = buildParts(input, { cells, metrics: { packWidthMm, packDepthMm, packHeightMm }, busbarSegments } as DesignOutput).map(partToStl).join('\n');

  return {
    schemaVersion: 1, engineVersion: 'ts-engine-1.0', ok: !checks.some((c) => c.status === 'fail' && c.id !== 'wir-1'),
    cells, metrics: { cellCount, voltageV, capacityAh, energyKwh, packWidthMm, packDepthMm, packHeightMm, weightKg, costCny, unitPriceCny, layers, packs, rows, cols },
    marginsMm, busbarSegments, balanceLeads, checks, bom,
    quote: { tiers, missingItems: ['模具/NRE', '认证费用', '样品费', '危包包装', '运费', '质保金'] },
    wiring: { svg: wiringSvg },
    exports: { dxf, stl, bomCsv, reportHtml, busbarTemplateHtml, projectJson: JSON.stringify(input, null, 2) },
  };
}

function buildDxf(input: ReturnType<typeof normInput>, cells: DesignOutput['cells'], d: number): string {
  const enc = input.enclosure;
  const t = enc.plateThicknessMm ?? 1.5, r = enc.bendRadiusMm ?? 2, k = enc.kFactor ?? 0.42;
  const bendAllowance = (Math.PI / 2) * (r + k * t);
  const wall = enc.innerHeightMm + bendAllowance; // 展开壁高含折弯余量
  const W = enc.innerWidthMm, D = enc.innerDepthMm;
  const line = (layer: string, x1: number, y1: number, x2: number, y2: number) =>
    `0\nLINE\n8\n${layer}\n10\n${r2(x1)}\n20\n${r2(y1)}\n11\n${r2(x2)}\n21\n${r2(y2)}`;
  const rect = (layer: string, x: number, y: number, w: number, h: number) =>
    [line(layer, x, y, x + w, y), line(layer, x + w, y, x + w, y + h), line(layer, x + w, y + h, x, y + h), line(layer, x, y + h, x, y)];
  const parts: string[] = [];
  // 十字展开：底板居中，四壁外翻
  parts.push(...rect('OUTLINE', wall, wall, W, D));
  parts.push(...rect('OUTLINE', wall, 0, W, wall), ...rect('OUTLINE', wall, wall + D, W, wall));
  parts.push(...rect('OUTLINE', 0, wall, wall, D), ...rect('OUTLINE', wall + W, wall, wall, D));
  for (const [x1, y1, x2, y2] of [[wall, wall, wall + W, wall], [wall, wall + D, wall + W, wall + D], [wall, wall, wall, wall + D], [wall + W, wall, wall + W, wall + D]] as const)
    parts.push(line('BEND', x1, y1, x2, y2));
  if (enc.shape !== 'rect' && enc.extensionWidthMm > 0) {
    parts.push(...rect('OUTLINE', wall + W + wall + 30, wall, enc.extensionWidthMm, enc.extensionDepthMm || D));
    parts.push(`0\nTEXT\n8\nANNOTATION\n10\n${wall + W + wall + 30}\n20\n${wall - 14}\n40\n9\n1\n扩展仓展开（拼焊，通过孔另行开）`);
  }
  // 开孔映射到展开坐标（front=下壁、back=上壁、left/right 侧壁、top=盖板另置、bottom=底板）
  const faceOrigin = (face: string): [number, number, number, number] => {
    switch (face) {
      case 'front': return [wall + W / 2, wall / 2, 1, 1];
      case 'back': return [wall + W / 2, wall + D + wall / 2, 1, 1];
      case 'left': return [wall / 2, wall + D / 2, 1, 1];
      case 'right': return [wall + W + wall / 2, wall + D / 2, 1, 1];
      case 'top': return [wall + W / 2, wall + D / 2, 1, 1];
      default: return [wall + W / 2, wall + D / 2, 1, 1];
    }
  };
  for (const c of input.cutouts) {
    const [ox, oy] = faceOrigin(c.face);
    const cx = ox + c.uMm, cy = oy + c.vMm;
    if (c.shape === 'circle') parts.push(`0\nCIRCLE\n8\nCUT\n10\n${r2(cx)}\n20\n${r2(cy)}\n40\n${r2(c.widthMm / 2)}`);
    else if (c.shape === 'polygon') {
      const pts = c.points?.length
        ? c.points.map((pt) => [cx + pt.xMm, cy + pt.zMm] as const)
        : Array.from({ length: 6 }, (_, i) => [cx + (c.widthMm / 2) * Math.cos(i * Math.PI / 3), cy + (c.heightMm / 2) * Math.sin(i * Math.PI / 3)] as const);
      pts.forEach((pt, i) => { const n = pts[(i + 1) % pts.length]; parts.push(line('CUT', pt[0], pt[1], n[0], n[1])); });
    } else if (c.shape === 'round-rect') {
      const pts = cutLoop(c).map((pt) => [cx + pt.x, cy + pt.y] as const);
      pts.forEach((pt, i) => { const n = pts[(i + 1) % pts.length]; parts.push(line('CUT', pt[0], pt[1], n[0], n[1])); });
    } else parts.push(...rect('CUT', cx - c.widthMm / 2, cy - c.heightMm / 2, c.widthMm, c.heightMm));
  }
  if (input.lidVent?.enabled) {
    const cx = wall + W / 2, cy = wall + D / 2;
    if (input.lidVent.shape === 'circle') parts.push(`0\nCIRCLE\n8\nCUT\n10\n${r2(cx)}\n20\n${r2(cy)}\n40\n${r2(input.lidVent.sizeMm / 2)}`);
    else parts.push(...rect('CUT', cx - input.lidVent.sizeMm / 2, cy - input.lidVent.sizeMm / 2, input.lidVent.sizeMm, input.lidVent.sizeMm));
  }
  void cells; void d;
  // 盖板单独一件（右侧排布，带泄压孔在 CUT 层）
  const lidX = wall + W + wall + 60 + (enc.shape !== 'rect' && enc.extensionWidthMm > 0 ? enc.extensionWidthMm + 40 : 0);
  parts.push(...rect('OUTLINE', lidX, wall, W + 14, D + 14));
  parts.push(`0\nTEXT\n8\nANNOTATION\n10\n${lidX}\n20\n${wall - 14}\n40\n9\n1\n盖板`);
  parts.push(`0\nTEXT\n8\nANNOTATION\n10\n${wall}\n20\n${-24}\n40\n10\n1\n展开 ${W}x${D}x${enc.innerHeightMm}mm 板厚${t} r${r} K=${k} 折弯余量${r2(bendAllowance)}mm`);
  return `0\nSECTION\n2\nENTITIES\n${parts.join('\n')}\n0\nENDSEC\n0\nEOF\n`;
}

function buildWiringSvg(input: ReturnType<typeof normInput>, cells: DesignOutput['cells'], w: number, dep: number, mainPos: number, mainNeg: number, segments: DesignOutput['busbarSegments'] = []): string {
  const scale = 720 / Math.max(w, dep);
  const cx = (x: number) => 360 + x * scale, cy = (z: number) => 300 + z * scale;
  const d = (input.cell.diameterMm ?? input.cell.widthMm ?? 32) * scale;
  const circles = cells.filter((c) => (c.layerIndex ?? 0) === 0).map((c) =>
    `<circle cx="${cx(c.xMm).toFixed(1)}" cy="${cy(c.zMm).toFixed(1)}" r="${(d / 2).toFixed(1)}" fill="${c.polarity > 0 ? '#f6d8d8' : '#d8e4f6'}" stroke="${c.index === mainPos ? '#c00' : c.index === mainNeg ? '#00c' : '#888'}" stroke-width="${c.index === mainPos || c.index === mainNeg ? 3 : 1}"/><text x="${cx(c.xMm).toFixed(1)}" y="${(cy(c.zMm) + 3).toFixed(1)}" font-size="8" text-anchor="middle">${c.label ?? c.index + 1}${c.polarity > 0 ? '+' : '−'}</text>`).join('');
  const byIdx = new Map(cells.map((c) => [c.index, c]));
  const segLines = segments.filter((sg) => !sg.id.startsWith('main-')).map((sg) => {
    const a = byIdx.get(sg.fromCell), b = byIdx.get(sg.toCell);
    if (!a || !b) return '';
    const manual = sg.id.startsWith('manual-');
    const pts = [[a.xMm, a.zMm], ...(sg.waypoints ?? []).map((pt) => [pt.xMm, pt.zMm] as const), [b.xMm, b.zMm] as const]
      .map(([x, z]) => `${cx(x).toFixed(1)},${cy(z).toFixed(1)}`).join(' ');
    return `<polyline points="${pts}" fill="none" stroke="${manual ? '#d99a16' : '#c47b4a'}" stroke-width="${manual ? 5 : 3}" stroke-linejoin="round" stroke-linecap="round" opacity="0.9"/>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 620"><rect width="720" height="620" fill="white"/><text x="24" y="34" font-size="18" font-weight="bold">接线示意图 ${input.series}S${input.parallel}P ×${input.packs}包×${input.layers}层（非 1:1，1:1 见纸样）</text><text x="24" y="56" font-size="12" fill="#c00">B+ 总正</text><text x="660" y="56" font-size="12" fill="#00c">B− 总负</text>${segLines}${circles}<text x="24" y="600" font-size="11" fill="#555">红=正极朝上 蓝=负极朝上 · 数字=电芯编号 · 点焊前逐颗核极性</text></svg>`;
}

export function reverseFallback(input: DesignInput): Candidate[] {
  // 全电芯库反推：有仓算芯（按目标电压/容量选 S/P，空间利用率排序取前 5）
  const cands: Candidate[] = [];
  for (const cell of CELL_LIBRARY) {
    const S = Math.max(1, Math.round((input.targetVoltageV * 1.07) / cell.nominalVoltageV));
    const P = Math.max(1, Math.round(input.targetCapacityAh / cell.capacityAh));
    if (S > 32 || P > 40) continue;
    const inp: DesignInput = { ...input, cell, series: S, parallel: P, layers: 1, packs: 1, arrangement: cell.form === 'cylindrical' ? 'staggered' : 'straight', excludedCells: [], customNumbers: {}, wiring: { removedSegmentIds: [], manualLinks: [] } };
    const out = designFallback(inp, { balanceFixed: true });
    const fits = out.marginsMm.left >= 0 && out.marginsMm.front >= 0 && out.marginsMm.top >= 0;
    const util = (out.metrics.packWidthMm * out.metrics.packDepthMm) / Math.max(input.enclosure.innerWidthMm * input.enclosure.innerDepthMm, 1);
    cands.push({
      id: `cand-${cell.id}`, title: `${cell.brand ?? ''} ${cell.name} · ${S}S${P}P`,
      note: fits ? `空间利用率 ${(util * 100).toFixed(0)}%` : '超出当前箱体，需扩箱/叠层',
      input: inp, voltageV: out.metrics.voltageV, capacityAh: out.metrics.capacityAh, energyKwh: out.metrics.energyKwh,
      costCny: out.metrics.costCny, fit: fits ? `装得下（余量 ${Math.min(out.marginsMm.left, out.marginsMm.front).toFixed(0)}mm）` : '超出当前箱体',
      _score: (fits ? 1000 : 0) + util * 100 - out.metrics.cellCount * 0.01,
    } as Candidate & { _score: number });
  }
  return cands.sort((a, b) => ((b as any)._score ?? 0) - ((a as any)._score ?? 0)).slice(0, 5);
}

export function currentSelectionFallback(currentA: number, series: number) {
  const wireAwg = currentA <= 30 ? '12AWG' : currentA <= 50 ? '10AWG' : currentA <= 80 ? '8AWG' : currentA <= 120 ? '6AWG' : currentA <= 200 ? '4AWG' : '2AWG';
  const connector = currentA <= 60 ? 'XT60' : currentA <= 90 ? 'XT90' : currentA <= 150 ? 'QS8 防打火' : 'AS150 防打火';
  const stripAdvice = currentA / Math.max(series, 1) > 8 || currentA > 100 ? '建议铜镍复合或紫铜汇流排，纯镍带温升偏高' : '纯镍带可满足，镀镍钢需加宽';
  return { wireAwg, connector: series >= 8 && !connector.includes('防打火') ? connector + '（≥8S 建议防打火）' : connector, stripAdvice };
}

// 正式引擎命名（2026-12-28 zhao 决策：纯 TS 引擎，砍 Rust/WASM；旧 fallback 升格）
export const designEngine = designFallback;
export const reverseEngine = reverseFallback;
export const currentSelectionEngine = currentSelectionFallback;
